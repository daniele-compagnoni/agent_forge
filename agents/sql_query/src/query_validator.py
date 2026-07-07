"""
Percorso: agents/sql_query/src/query_validator.py
Autore: Salvatore Iavarone
Descrizione: Validazione di sicurezza per query SQL.
    Blocca DML/DDL prima dell'esecuzione.
"""

import re
from typing import Tuple


FORBIDDEN_SQL_PATTERNS = [
    r'\bINSERT\b', r'\bUPDATE\b', r'\bDELETE\b', r'\bDROP\b',
    r'\bTRUNCATE\b', r'\bALTER\b', r'\bCREATE\b', r'\bREPLACE\b',
    r'\bMERGE\b', r'\bEXEC\b', r'\bEXECUTE\b', r'\bGRANT\b',
    r'\bREVOKE\b', r'\bLOAD\b', r'\bINTO OUTFILE\b', r'\bINTO DUMPFILE\b',
]


def validate_sql_query(sql: str) -> Tuple[bool, str]:
    """
    Verifica che la query sia una SELECT/WITH e non contenga statement da FORBIDDEN_SQL_PATTERNS.

    Args:
        sql: Query SQL generata dall'LLM.

    Returns:
        (True, "") se valida, (False, motivo) altrimenti.
    """
    if not sql or not sql.strip():
        return False, "La query SQL generata è vuota."

    normalized = re.sub(r'--[^\n]*', '', sql)
    normalized = re.sub(r'/\*.*?\*/', '', normalized, flags=re.DOTALL)
    normalized = normalized.strip().upper()

    if not (normalized.startswith("SELECT") or normalized.startswith("WITH")):
        return False, (
            f"Sicurezza: solo query SELECT sono consentite. "
            f"La query generata inizia con: '{sql.strip()[:50]}'"
        )

    for pattern in FORBIDDEN_SQL_PATTERNS:
        if re.search(pattern, normalized, re.IGNORECASE):
            keyword = re.search(pattern, normalized, re.IGNORECASE).group()
            return False, f"Sicurezza: la query contiene l'istruzione non consentita '{keyword}'."

    return True, ""

