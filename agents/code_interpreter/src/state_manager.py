"""
Percorso: agents/code_interpreter/src/state_manager.py
Autore: Daniele Compagnoni
Descrizione: Modulo di interfaccia a Redis per salvare in memoria le variabili globali degli utenti
    tra un'esecuzione e l'altra della sandbox.
"""

import redis

from .config import REDIS_STATE_DB


redis_client = redis.Redis.from_url(REDIS_STATE_DB, decode_responses=True)


class StateManager:
    """
    Interfaccia Redis per la persistenza dello stato di sessione tra esecuzioni
    disgiunte nella sandbox. I dati sono serializzati come pickle/Base64.
    """

    @staticmethod
    def load_state(session_id: str) -> str:
        """
        Args:
            session_id: Identificativo della sessione.

        Returns:
            Stato pickle/Base64 della sessione, o stringa vuota se assente o scaduto.
        """
        state_b64 = redis_client.get(f"session:{session_id}")
        if state_b64:
            return state_b64
        return ""

    @staticmethod
    def save_state(session_id: str, state_b64: str) -> None:
        """
        Args:
            session_id: Identificativo della sessione.
            state_b64: Stato serializzato pickle/Base64 da persistere.

        Scrive la chiave con TTL 3600 seconds (DB 2, key session:{session_id}).
        """
        redis_client.setex(f"session:{session_id}", 3600, state_b64)
