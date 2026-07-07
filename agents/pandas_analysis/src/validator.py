"""
Percorso: agents/pandas_analysis/src/validator.py
Autore: Michele Pio Forlani
Descrizione: Validazione e autocorrezione dei parametri estratti dall'LLM prima dell'esecuzione.
    Il fuzzy matching (difflib) gestisce le allucinazioni sui nomi di colonna.
"""

from typing import Tuple
from difflib import get_close_matches


def _find_closest_column(name: str, columns: set) -> str | None:
    """
    Cerca il nome di colonna più simile a name tra quelle del dataset.
    Prima tenta match esatto dopo normalizzazione (case, strip), poi fuzzy con
    cutoff 0.6 tramite difflib.

    Args:
        name: Nome di colonna prodotto dall'LLM.
        columns: Nomi di colonna reali del dataset.

    Returns:
        Nome corretto o None se la distanza supera la soglia.
    """
    if not name:
        return None

    name_clean = name.strip().lower()
    cols_map = {c.strip().lower(): c for c in columns}

    if name_clean in cols_map:
        return cols_map[name_clean]

    close = get_close_matches(name_clean, list(cols_map.keys()), n=1, cutoff=0.6)
    if close:
        return cols_map[close[0]]

    return None


def _col_error(col_name: str, dataset_columns: set, role: str) -> str:
    """
    Costruisce il messaggio di errore da iniettare nel prompt di correzione.
    Include il suggerimento fuzzy (se disponibile) o le prime 10 colonne valide.

    Args:
        col_name: Nome di colonna non trovato.
        dataset_columns: Colonne reali del dataset.
        role: Ruolo del parametro nel template (es. "temporale", "di raggruppamento").

    Returns:
        Stringa di errore leggibile dall'LLM.
    """
    suggestion = _find_closest_column(col_name, dataset_columns)
    if suggestion:
        return (
            f"La colonna {role} '{col_name}' non esiste nel dataset. "
            f"Forse intendevi: '{suggestion}'? Usa esattamente questo nome."
        )
    else:
        available = sorted(dataset_columns)[:10]
        return (
            f"La colonna {role} '{col_name}' non esiste nel dataset. "
            f"Le colonne disponibili sono: {available}. "
            f"Scegli esattamente uno di questi nomi."
        )


def validate_parameters(params: dict, profile: dict, intent: str) -> Tuple[bool, str]:
    """
    Verifica che i nomi di colonna nei parametri esistano nel dataset.
    Dove possibile, applica autocorrezione fuzzy in-place su params.
    In caso di fallimento, restituisce un messaggio di correzione per il retry.

    Args:
        params: Parametri estratti dall'LLM (modificati in-place se autocorretti).
        profile: Profilo del dataset da profile_dataset().
        intent: Intent classificato (determina quali chiavi validare).

    Returns:
        (True, "Parametri validi") se OK, (False, messaggio_errore) altrimenti.
    """
    dataset_columns = set(profile.get("columns", {}).keys())

    def _try_autocorrect(key: str) -> bool:
        """
        Controlla params[key] contro dataset_columns; se assente tenta
        autocorrezione fuzzy in-place. Restituisce False se la colonna è
        irrecuperabile.
        """
        val = params.get(key)
        if val is None:
            return False
        if val in dataset_columns:
            return True
        fixed = _find_closest_column(val, dataset_columns)
        if fixed:
            params[key] = fixed
            return True
        return False

    if intent == "AGGREGATE":
        grp_col = params.get("group_by_column")
        agg_col = params.get("agg_column")

        if not _try_autocorrect("group_by_column"):
            return False, _col_error(grp_col, dataset_columns, "di raggruppamento")
        if not _try_autocorrect("agg_column"):
            return False, _col_error(agg_col, dataset_columns, "da aggregare")

    elif intent == "FILTER":
        flt_col = params.get("filter_column")
        if not _try_autocorrect("filter_column"):
            return False, _col_error(flt_col, dataset_columns, "da filtrare")

        # Normalize operator: map common LLM aliases to valid tokens before code generation
        _OP_ALIASES = {
            "=": "==", "equals": "==", "equal": "==", "eq": "==", "uguale": "==", "uguale a": "==",
            "ne": "!=", "not equal": "!=", "diverso": "!=", "diverso da": "!=",
            "gt": ">", "greater than": ">", "maggiore": ">", "maggiore di": ">",
            "lt": "<", "less than": "<", "minore": "<", "minore di": "<",
            "gte": ">=", "greater or equal": ">=", "maggiore o uguale": ">=",
            "lte": "<=", "less or equal": "<=", "minore o uguale": "<=",
            "contiene": "contains", "include": "contains", "incluso": "contains",
            "inizia con": "startswith", "starts with": "startswith",
            "finisce con": "endswith", "ends with": "endswith",
        }
        _VALID_OPS = {"==", "!=", ">", "<", ">=", "<=", "contains", "startswith", "endswith"}
        op = str(params.get("operator", "==")).strip()
        if op not in _VALID_OPS:
            mapped = _OP_ALIASES.get(op.lower())
            params["operator"] = mapped if mapped else "=="

    elif intent == "TREND":
        time_col = params.get("time_column")
        val_col = params.get("value_column")

        # Fix B2.3 side-effect: se value_column è una lista, prendi solo il primo
        if isinstance(val_col, list):
            params["value_column"] = val_col[0] if val_col else ""

        if not _try_autocorrect("time_column"):
            return False, _col_error(time_col, dataset_columns, "temporale")
        if not _try_autocorrect("value_column"):
            return False, _col_error(params.get("value_column"), dataset_columns, "dei valori")

    elif intent == "SORT":
        sort_col = params.get("sort_column")
        if not _try_autocorrect("sort_column"):
            return False, _col_error(sort_col, dataset_columns, "di ordinamento")

    elif intent == "DISTRIBUTION":
        dist_col = params.get("column")
        if not _try_autocorrect("column"):
            return False, _col_error(dist_col, dataset_columns, "da analizzare")

    else:
        cols = params.get("columns", [])
        if isinstance(cols, list):
            for i, col in enumerate(cols):
                if col not in dataset_columns:
                    fixed = _find_closest_column(col, dataset_columns)
                    if fixed:
                        cols[i] = fixed                                   # Correzione in-place
                    else:
                        return False, _col_error(col, dataset_columns, "")

    return True, "Parametri validi"
