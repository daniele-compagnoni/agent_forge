"""
Percorso: core/orchestrator/supervisor.py
Autori: Daniele Compagnoni, Michele Pio Forlani, Salvatore Iavarone
Descrizione: Nodo Supervisore del grafo multi-agente. Gestisce due modalità operative:
    - ROUTING: analizza la richiesta e chiama il tool route_to_agent per decidere
      a quale agente delegare, usando tool calling nativo LangChain.
    - FINALIZZAZIONE: riceve il summary prodotto da un agente worker e costruisce
      la risposta finale in italiano per l'utente.
    Contiene anche il supervisor_router, funzione di edge condizionale del grafo principale.

MODIFICHE (fix routing):
    - [FIX-1] Rimossa l'euristica "messaggio corto = conferma" nel router SQL:
      causava falsi positivi che dirottavano a sql_query_agent risposte brevi
      non correlate (es. "no", "boh", "cambia").
    - [FIX-2] has_pending_query ora controlla SOLO l'ultimo AIMessage immediatamente
      precedente, non l'intera cronologia a ritroso: evita di riattivare query SQL
      "fantasma" di turni ormai chiusi.
    - [FIX-3] Aggiunto guard esplicito: se il LLM tenta comunque di rioutare verso
      un agente già presente in completed_agents (nonostante l'istruzione nel
      prompt), il supervisore forza FINISH e sintetizza la risposta dagli output
      già disponibili, invece di fidarsi ciecamente del modello.
"""

import re
import json
import logging

from langchain_core.messages import HumanMessage, AIMessage, SystemMessage
from langchain_core.prompts import ChatPromptTemplate, MessagesPlaceholder
from langchain_core.runnables.config import RunnableConfig

from core.orchestrator.state import AgentState
from core.llm.llm_agent import LLMAgent
from core.llm.prompts import supervisor_instruction, finalizer_instruction
from core.llm.tools import route_to_agent

from langgraph.graph import END


CONFIRMATION_WORDS = {
    "esegui", "si", "sì", "ok", "vai", "confermo", "procedi",
    "yes", "conferma", "s", "y", "eseguila", "run",
}


def _strip_sistema_suffix(text: str) -> str:
    """Rimuove l'eventuale appendice [SISTEMA ...] iniettata dal gateway."""
    if "[SISTEMA" in text:
        return text[:text.index("[SISTEMA")].strip()
    return text


async def supervisor_node(state: AgentState, config: RunnableConfig):
    """
    Nodo supervisore con due modalità operative, discriminate da agent_output.

    ROUTING (agent_output vuoto): seleziona l'agente target tramite tool calling
    nativo (route_to_agent). Il modello non genera JSON testuale.
    FINALIZZAZIONE (agent_output presente): riceve il summary dell'agente worker
    e produce la risposta finale in italiano. Usa un prompt ridotto (senza la
    cronologia completa) per contenere il consumo di token.
    """
    agent_output = state.get("agent_output", "")

    # ── Modalità FINALIZZAZIONE ──────────────────────────────────────────────
    if agent_output:
        agent = LLMAgent(temperature=0.4, role="supervisor", tags=["final_response"])

        user_question = ""
        for msg in state["messages"]:
            if isinstance(msg, HumanMessage):
                user_question = _strip_sistema_suffix(msg.content)

        finalize_messages = [
            SystemMessage(content=finalizer_instruction),
            HumanMessage(
                content=(
                    f"Domanda dell'utente: {user_question}\n\n"
                    f"Risultato dell'agente:\n{agent_output}"
                )
            ),
        ]
        merged_config = {**config, "tags": config.get("tags", []) + ["final_response"]} if config else {"tags": ["final_response"]}
        response = await agent.llm.ainvoke(finalize_messages, config=merged_config)

        token_usage = {}
        if hasattr(response, "usage_metadata") and response.usage_metadata:
            token_usage = dict(response.usage_metadata)

        final_content = response.content or agent_output

        return {
            "messages": [AIMessage(content=final_content, additional_kwargs={"is_final_answer": True})],
            "next_agent": "FINISH",
            "agent_output": "",   # reset per cicli successivi
            "token_usage": token_usage,
        }

    # ── Modalità ROUTING ────────────────────────────────────────────────────
    agent = LLMAgent(temperature=0.4, tools=[route_to_agent], tool_choice="route_to_agent", role="supervisor")

    completed_agents = state.get("completed_agents") or []
    max_agent_calls = state.get("max_agent_calls") or 3

    if completed_agents and len(completed_agents) >= max_agent_calls:
        logging.warning(
            f"[MULTI-STEP] Hard cap raggiunto ({len(completed_agents)}/{max_agent_calls} agenti). "
            "Forzo next_agent = FINISH."
        )
        return {
            "messages": [AIMessage(content=f"Supervisor: limite di {max_agent_calls} agenti raggiunto, concludo.")],
            "next_agent": "FINISH",
            "token_usage": {},
        }

    system_content = supervisor_instruction
    if completed_agents:
        agent_outputs_ctx = state.get("agent_outputs") or []
        agent_outputs_data_ctx = state.get("agent_outputs_data") or []
        context_lines = []
        for i, (name, out, data) in enumerate(
            zip(
                completed_agents,
                agent_outputs_ctx + [""] * max(0, len(completed_agents) - len(agent_outputs_ctx)),
                agent_outputs_data_ctx + [{}] * max(0, len(completed_agents) - len(agent_outputs_data_ctx)),
            ),
            1,
        ):
            out_safe = out.replace("{", "{{").replace("}", "}}")
            block = f"{i}. Step precedente — {name}:\n   Risultato sintetico: {out_safe}"
            if data:
                json_str = json.dumps(data, ensure_ascii=False, indent=2).replace("{", "{{").replace("}", "}}")
                block += (
                    f"\n\n   Dati strutturati disponibili per il prossimo agente:\n"
                    f"   {json_str}"
                    "\n\n   Se il prossimo agente è python_interpreter_agent, DEVE usare"
                    " questi dati strutturati nel codice invece di inventarne altri."
                )
            context_lines.append(block)
        context_block = "\n\n".join(context_lines)
        system_content += (
            f"\n\nAgenti già eseguiti in questo turno: {completed_agents}\n"
            f"I loro output sono disponibili come contesto:\n{context_block}"
            "\n\nCRITICAL: Do NOT route to any agent already in the completed list above. "
            "If the user's request has already been fully handled, call route_to_agent with "
            "next_agent='FINISH' and fill final_answer with a complete, polished Italian "
            "response based on the agent output above. Do not leave final_answer empty."
        )

    prompt = ChatPromptTemplate.from_messages([
        ("system", system_content),
        MessagesPlaceholder(variable_name="messages"),
    ])

    chain = prompt | agent.llm
    response = await chain.ainvoke({"messages": state["messages"]}, config=config)

    token_usage = {}
    if hasattr(response, "usage_metadata") and response.usage_metadata:
        token_usage = dict(response.usage_metadata)

    # ── Lettura tool_calls (percorso primario) ──────────────────────────────
    if response.tool_calls:
        tc_args = response.tool_calls[0]["args"]
        next_agent = tc_args.get("next_agent", "FINISH")
        file_ids = state.get("file_ids") or tc_args.get("file_ids", [])
        final_answer = tc_args.get("final_answer", "")
    else:
        # ── Fallback: parser JSON testuale (modello non ha chiamato il tool) ──
        logging.warning(
            f"[Supervisor] tool_calls vuoto — fallback a parser JSON testuale. "
            f"Response content: {str(response.content)[:300]!r}"
        )
        try:
            content = response.content.strip()
            parsed = None

            match_md = re.search(r'```(?:json)?\s*({.*?})\s*```', content, re.DOTALL)
            if match_md:
                parsed = json.loads(match_md.group(1))

            if parsed is None:
                try:
                    parsed = json.loads(content)
                except json.JSONDecodeError:
                    pass

            if parsed is None:
                brace_start = content.find('{')
                if brace_start > 0:
                    try:
                        parsed = json.loads(content[brace_start:])
                    except json.JSONDecodeError:
                        pass

            if parsed is None:
                match_obj = re.search(r'\{.+\}', content, re.DOTALL)
                if match_obj:
                    try:
                        parsed = json.loads(match_obj.group(0))
                    except json.JSONDecodeError:
                        pass

            if parsed is not None:
                if "next_agent" in parsed:
                    next_agent = parsed.get("next_agent", "FINISH")
                    file_ids = state.get("file_ids") or parsed.get("file_ids", [])
                    final_answer = parsed.get("final_answer", "")

                elif "name" in parsed:
                    name_val = parsed.get("name", "FINISH")
                    args = (
                        parsed.get("arguments") or
                        parsed.get("parameters") or
                        parsed.get("input") or
                        {}
                    )
                    if not args or "next_agent" not in args:
                        for val in parsed.values():
                            if isinstance(val, dict) and "next_agent" in val:
                                args = val
                                break
                    if name_val == "route_to_agent" and "next_agent" in args:
                        next_agent = args.get("next_agent", "FINISH")
                    else:
                        next_agent = name_val
                    file_ids = state.get("file_ids") or args.get("file_ids", [])
                    final_answer = args.get("final_answer", "")

                elif "function" in parsed:
                    func = parsed.get("function", {})
                    name_val = func.get("name", "FINISH")
                    args = (
                        func.get("arguments") or
                        func.get("parameters") or
                        func.get("input") or
                        {}
                    )
                    if name_val == "route_to_agent" and "next_agent" in args:
                        next_agent = args.get("next_agent", "FINISH")
                    else:
                        next_agent = name_val
                    file_ids = state.get("file_ids") or args.get("file_ids", [])
                    final_answer = args.get("final_answer", "")

                else:
                    next_agent = "FINISH"
                    file_ids = state.get("file_ids", [])
                    final_answer = ""
            else:
                logging.warning("[Supervisor] Impossibile estrarre JSON dalla risposta testuale.")
                next_agent = "FINISH"
                file_ids = state.get("file_ids", [])
                final_answer = ""

        except Exception as e:
            logging.warning(f"[Supervisor] Errore imprevisto nel parser testuale: {e}")
            next_agent = "FINISH"
            file_ids = state.get("file_ids", [])
            final_answer = ""

    # ── [FIX-3] Guard anti-misrouting: agente già eseguito in questo turno ───
    # Anche se il prompt istruisce il modello a non farlo, un modello poco
    # affidabile può comunque tentare di richiamare un agente già presente in
    # completed_agents (rischio loop o risposta costruita sull'agente sbagliato).
    # Qui lo intercettiamo a livello di codice, non solo di prompt.
    if next_agent in completed_agents and next_agent != "FINISH":
        logging.warning(
            f"[Supervisor] Il LLM ha tentato di rioutare verso l'agente già "
            f"eseguito '{next_agent}' (completed_agents={completed_agents}). "
            "Forzo next_agent = FINISH."
        )
        next_agent = "FINISH"
        final_answer = ""  # forziamo la sintesi tramite finalizer qui sotto

    # ── Sintesi finale di fallback ──────────────────────────────────────────
    if next_agent == "FINISH" and not final_answer:
        agent_outputs_list = state.get("agent_outputs") or []

        if agent_outputs_list:
            user_question = ""
            for msg in state["messages"]:
                if isinstance(msg, HumanMessage):
                    user_question = _strip_sistema_suffix(msg.content)
            fin_agent = LLMAgent(temperature=0.4, tags=["final_response"])
            fin_messages = [
                SystemMessage(content=finalizer_instruction),
                HumanMessage(
                    content=(
                        f"Domanda dell'utente: {user_question}\n\n"
                        f"Risultato dell'agente:\n{agent_outputs_list[-1]}"
                    )
                ),
            ]
            fin_merged_config = {**config, "tags": config.get("tags", []) + ["final_response"]} if config else {"tags": ["final_response"]}
            fin_response = await fin_agent.llm.ainvoke(fin_messages, config=fin_merged_config)
            final_answer = fin_response.content or ""
            if hasattr(fin_response, "usage_metadata") and fin_response.usage_metadata:
                token_usage = dict(fin_response.usage_metadata)
            if not final_answer:
                logging.warning("[Supervisor] Finalizer ha restituito stringa vuota — uso il summary grezzo.")
                final_answer = agent_outputs_list[-1]

        else:
            logging.warning(
                "[Supervisor] FINISH senza final_answer e senza agent_outputs — "
                "richiesta risposta diretta al LLM."
            )
            user_question = ""
            conv_messages = []
            for msg in state["messages"]:
                if isinstance(msg, HumanMessage):
                    content_q = _strip_sistema_suffix(msg.content)
                    user_question = content_q
                    conv_messages.append(HumanMessage(content=content_q))
                elif isinstance(msg, AIMessage) and msg.additional_kwargs.get("is_final_answer"):
                    conv_messages.append(msg)

            direct_agent = LLMAgent(temperature=0.7, role="supervisor", tags=["final_response"])
            direct_messages = [
                SystemMessage(
                    content=(
                        "Sei AgentForge, un assistente AI avanzato. Sei in grado di scrivere ed eseguire codice Python, analizzare file CSV ed Excel con Pandas, ed interrogare database tramite SQL in modo autonomo e sicuro. "
                        "Il tuo scopo principale è rispondere alle richieste dell'utente relative ai dati, ma se ti viene fatta una domanda di carattere generale, conversazionale o teorica (ad esempio su arte, storia, geografia, scienza), devi rispondere in modo utile, dettagliato e pertinente a quella domanda, come un normale e completo assistente AI.\n\n"
                        "Rispondi in italiano in modo cordiale. NON dire mai che non hai informazioni se non hai usato i tool; piuttosto rispondi alla domanda usando la tua conoscenza interna come un LLM standard.\n"
                        "ATTENZIONE AI PRONOMI: tu sei l'AI, l'interlocutore è l'utente umano. Se l'utente fa domande su di sé (es. 'come mi chiamo?'), usa SEMPRE la seconda persona singolare (es. 'Ti chiami...'). Non confondere la tua identità con quella dell'utente."
                    )
                ),
            ] + conv_messages

            direct_merged_config = {**config, "tags": config.get("tags", []) + ["final_response"]} if config else {"tags": ["final_response"]}
            direct_response = await direct_agent.llm.ainvoke(direct_messages, config=direct_merged_config)
            final_answer = direct_response.content or ""
            if hasattr(direct_response, "usage_metadata") and direct_response.usage_metadata:
                token_usage = dict(direct_response.usage_metadata)
            if not final_answer:
                logging.warning("[Supervisor] Risposta diretta vuota dal LLM — fallback al testo grezzo.")
                final_answer = user_question  # ultimo resort

    # Safety: il nome del tool non è un agente valido — normalizza a FINISH
    if next_agent == "route_to_agent":
        next_agent = "FINISH"

    messages_to_return = [AIMessage(content=f"Supervisor ha deciso: {next_agent}")]
    if next_agent == "FINISH" and final_answer:
        messages_to_return.append(AIMessage(content=final_answer, additional_kwargs={"is_final_answer": True}))

    return {
        "messages": messages_to_return,
        "next_agent": next_agent,
        "file_ids": file_ids,
        "token_usage": token_usage,
    }


def supervisor_router(state: AgentState):
    next_agent = state.get("next_agent", "FINISH")

    # ── Override deterministico per sql_query_agent ──────────────────────────
    # Scatta SOLO quando db_config è attivo, il Supervisor ha risposto FINISH,
    # ed esiste una query SQL in sospeso NELL'ULTIMO turno (non in uno
    # qualsiasi dei turni precedenti — [FIX-2]) confermata esplicitamente
    # dall'utente ([FIX-1]: niente più euristica "messaggio corto").
    db_config = state.get("db_config", {})
    if db_config and db_config.get("db_type") and next_agent == "FINISH":
        msgs = state.get("messages", [])
        last_human = next((m for m in reversed(msgs) if isinstance(m, HumanMessage)), None)
        if last_human:
            content_clean = _strip_sistema_suffix(last_human.content).lower()

            cleaned_words = re.sub(r'[^\w\s]', '', content_clean).split()
            # [FIX-1] La conferma deve basarsi SOLO su una parola di conferma
            # esplicita. Prima un qualsiasi messaggio < 15 caratteri veniva
            # trattato come conferma, dirottando erroneamente a sql_query_agent
            # risposte brevi non correlate (es. "no", "boh", "cambia").
            is_confirmation = any(w in cleaned_words for w in CONFIRMATION_WORDS)

            # [FIX-2] Controlla SOLO l'ultimo AIMessage immediatamente precedente
            # al messaggio corrente, non l'intera cronologia a ritroso: evita di
            # riattivare query SQL "fantasma" appartenenti a turni ormai chiusi.
            last_ai = next((m for m in reversed(msgs[:-1]) if isinstance(m, AIMessage)), None)
            has_pending_query = bool(
                last_ai and re.search(r'```(?:sql|json)\r?\n(.*?)\r?\n```', last_ai.content, re.DOTALL)
            )

            if has_pending_query and is_confirmation:
                completed = state.get("completed_agents") or []
                if "sql_query_agent" not in completed:
                    return "sql_query_agent"

    if next_agent == "python_interpreter_agent":
        return "python_interpreter_agent"
    elif next_agent == "pandas_analysis_agent":
        return "pandas_analysis_agent"
    elif next_agent == "sql_query_agent":
        return "sql_query_agent"
    else:
        return END