"""
Percorso: core/llm/llm_agent.py
Autori: Daniele Compagnoni, Michele Pio Forlani, Salvatore Iavarone
Descrizione: Wrapper LLM generico. Incapsula il client LangChain configurato, rendendo il provider
    intercambiabile senza modifiche al codice dei nodi LangGraph.
"""


from .factory import get_llm_client, get_llm_client_for_role


class LLMAgent:
    """
    Wrapper che astrae il client LangChain configurato, rendendo il provider
    intercambiabile (OpenAI, Anthropic, OpenRouter o endpoint personalizzato)
    senza modifiche al codice dei nodi LangGraph. La configurazione viene letta
    da Redis a ogni istanziazione, quindi i cambiamenti al provider non
    richiedono riavvio dei container.
    """

    def __init__(self, base_url: str = None, model_name: str = None, temperature: float = 0.1, tools: list = [], tool_choice: str = None, role: str = "default", tags: list = None) -> None:
        """
        Istanzia il client LLM tramite la factory centralizzata.

        base_url e model_name sono accettati ma ignorati — mantenuti per
        retrocompatibilità con chiamanti precedenti.

        Args:
            temperature: Valore di sampling; valori bassi riducono la varianza
                delle risposte.
            tools: Tool LangChain da vincolare via bind_tools(). Lista vuota →
                il modello risponde in testo libero.
            tool_choice: Nome del tool da forzare (es. "route_to_agent"). None →
                il modello seleziona autonomamente.
            role: Ruolo per la configurazione per-role ('supervisor', 'coder',
                'pandas', 'default'). 'default' → usa la configurazione globale.
            tags: Lista di tag per etichettare il client. Utile per filtrare i chunk
                nello streaming (es. tags=["final_response"]).
        """
        self.temperature = temperature
        if role != "default":
            self.llm = get_llm_client_for_role(role, temperature=temperature)
        else:
            self.llm = get_llm_client(temperature=temperature)
        if tools:
            bind_kwargs = {"tool_choice": tool_choice} if tool_choice else {}
            self.llm = self.llm.bind_tools(tools, **bind_kwargs)
        if tags:
            self.llm = self.llm.with_config(tags=tags)

