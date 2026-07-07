"""
Percorso: agents/code_interpreter/src/io_components.py
Autore: Daniele Compagnoni
Descrizione: Modulo per la validazione di input e output. Filtra il codice in entrata, tronca gli output
    per evitare Context Overflow e impacchetta i grafici in Base64 per il modello.
"""

import base64
from typing import Any, List, Optional

from pydantic import BaseModel, Field, field_validator


class AgentOutput(BaseModel):
    """
    Schema Pydantic per la validazione dell'output dell'Execution Layer.
    Impone limiti di lunghezza su stdout/stderr e un cap di 5 figure.

    Attributes:
        status: SUCCESS | ERROR | TIMEOUT | CRITICAL_ERROR.
        stdout: Output standard catturato (max 20000 char).
        stderr: Standard error catturato (max 10000 char).
        figures: Immagini generate, codificate in Base64 (max 5).
        return_value: Valore di ritorno esplicito dello script, se presente.
    """
    status: str = Field(..., description="Stato dell'esecuzione: SUCCESS | ERROR | TIMEOUT | CRITICAL_ERROR")
    stdout: str = Field(..., max_length=20000)
    stderr: str = Field(..., max_length=10000)
    figures: List[str] = Field(default=[], max_length=5)
    return_value: Optional[Any] = None

    @field_validator('status')
    @classmethod
    def validate_status(cls, v: str) -> str:
        """
        Args:
            v: Stato da validare.

        Returns:
            Stato validato, invariato.

        Raises:
            ValueError: Se il valore non appartiene all'enum degli stati ammessi.
        """
        if v not in ["SUCCESS", "ERROR", "TIMEOUT", "CRITICAL_ERROR"]:
            raise ValueError(f"Stato non valido: {v}")
        return v


class InputHandler:
    """Valida e normalizza il payload di codice in ingresso."""

    @staticmethod
    def validate_payload(code: str) -> str:
        """
        Args:
            code: Codice Python grezzo.

        Returns:
            Codice con whitespace di intestazione e coda rimossi.

        Raises:
            ValueError: Se il payload è vuoto o non è una stringa.
        """
        if not code or not isinstance(code, str):
            raise ValueError("Il payload deve contenere una stringa di codice Python valida.")
        return code.strip()


class OutputParser:
    """
    Classe per l'analisi e il troncamento dei flussi di output per l'agente.

    Applica politiche di prevenzione del Context Window Overflow,
    assicurando che stdout e stderr non superino i limiti imposti.
    """

    @staticmethod
    def _middle_cut(text: str, max_len: int) -> str:
        """
        Tronca al centro le stringhe che eccedono max_len, inserendo un marker.
        Preserva inizio e fine del testo, dove si concentrano le informazioni rilevanti.

        Args:
            text: Testo da troncare.
            max_len: Lunghezza massima ammessa.

        Returns:
            Stringa originale se <= max_len, altrimenti versione troncata al centro.
        """
        if not text:
            return ""
        if len(text) <= max_len:
            return text

        omission_marker = "\n\n...[TRUNCATED BY SYSTEM: Context Window Overflow]...\n\n"
        half_len = max(0, (max_len - len(omission_marker)) // 2)
        return text[:half_len] + omission_marker + text[-half_len:]

    @classmethod
    def _compress_repeating_chars(cls, text: str) -> str:
        """
        Sostituisce sequenze di 50+ caratteri identici con un placeholder.
        Previene context overflow da output di loop infiniti di print.

        Args:
            text: Stringa da comprimere.

        Returns:
            Stringa con sequenze ripetute sostituite dal marker REPEATED CHARACTER.
        """
        import re
        return re.sub(r'(.)\1{50,}', r'\1\1\1...[REPEATED CHARACTER]...\1\1\1', text)

    @classmethod
    def _smart_truncate_stderr(cls, stderr: str, max_len: int) -> str:
        """
        Tronca stderr preservando la struttura del traceback: mantiene i primi 5
        frame e gli ultimi 10, comprimendo quelli intermedi con un contatore.
        Fallback a _middle_cut se il parsing del traceback fallisce.

        Args:
            stderr: Standard error catturato.
            max_len: Limite massimo di caratteri.

        Returns:
            Stderr compresso entro max_len, ottimizzato per la lettura del modello.
        """
        if not stderr:
            return ""
            
        compressed = cls._compress_repeating_chars(stderr)
        if len(compressed) <= max_len:
            return compressed
            
        tb_marker = "Traceback (most recent call last):"
        if tb_marker in compressed:
            try:
                parts = compressed.split(tb_marker)
                prefix = parts[0]
                tb_content = tb_marker + parts[-1]
                
                lines = tb_content.strip().split('\n')
                if len(lines) > 15:
                    head_lines = lines[:5]
                    tail_lines = lines[-10:]
                    smart_tb = "\n".join(head_lines) + f"\n\n... [TRUNCATED {len(lines) - 15} FRAMES] ...\n\n" + "\n".join(tail_lines)
                else:
                    smart_tb = tb_content
                    
                # Prefix troncato se la combinazione eccede max_len
                if len(prefix) + len(smart_tb) > max_len:
                    allowed_prefix = max(0, max_len - len(smart_tb) - 50)
                    if allowed_prefix > 0:
                        prefix = cls._middle_cut(prefix, allowed_prefix)
                    else:
                        prefix = "...[PREFIX TRUNCATED]...\n"
                        
                result = prefix + smart_tb
                if len(result) <= max_len:
                    return result
            except Exception:
                pass
                
        # Fallback finale
        return cls._middle_cut(compressed, max_len)

    @classmethod
    def parse_execution_result(cls, raw_result: dict, figures: List[str] = None, return_value: Any = None, truncation_limit: int = 4000) -> dict:
        """
        Normalizza il risultato grezzo della sandbox: applica troncatura a stdout/stderr
        e impone un massimo di 5 figure.

        Args:
            raw_result: Dict con campi stdout, stderr, status, figures dalla sandbox.
            figures: Lista di figure in Base64 (override rispetto a raw_result).
            return_value: Valore di ritorno esplicito dello script.
            truncation_limit: Limite di caratteri per stdout/stderr (default 4000).

        Returns:
            Dict con campi: status, stdout, stderr, figures, return_value.
        """
        # Utilizza il limite dinamico passato dal chiamante (es. dalla runtime_config)
        stdout = cls._middle_cut(raw_result.get("stdout", ""), truncation_limit)
        stderr = cls._smart_truncate_stderr(raw_result.get("stderr", ""), truncation_limit)

        figures = figures or raw_result.get("figures", [])
        figures = figures[:5]  # Impone un limite massimo di 5 immagini per esecuzione

        return {
            "status": raw_result.get("status", "ERROR"),
            "stdout": stdout,
            "stderr": stderr,
            "figures": figures,
            "return_value": return_value
        }


