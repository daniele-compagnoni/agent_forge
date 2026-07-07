"""
Percorso: agents/pandas_analysis/src/data_handler.py
Autore: Michele Pio Forlani
Descrizione: Caricamento dataset (CSV, Excel, JSON, TSV) e profilazione statistica
    compatta per il contesto LLM dell'agente Pandas.
"""

import json as _json
import logging
import os
import re
import pandas as pd

logger = logging.getLogger(__name__)

MAX_PROFILE_COLUMNS = int(os.environ.get("PANDAS_MAX_PROFILE_COLUMNS", 50))


# Colonne numeriche che devono essere trattate semanticamente come identificatori
_IDENTIFIER_HINTS = {
    'zip', 'code', 'postal', 'id', 'cap', 'sku',
    'isbn', 'ean', 'phone', 'tel', 'codice', 'fax',
    'nif', 'vat', 'cf', 'piva', 'matricola', 'serial'
}

# Pattern per colonne fantasma: CSV con padding di virgole/tab
_UNNAMED_PATTERN = re.compile(r'^Unnamed: \d+$', re.IGNORECASE)


def _sanitize_dataframe(df: pd.DataFrame) -> pd.DataFrame:
    """
    Rimuove righe e colonne completamente nulle e colonne fantasma (Unnamed: N)
    prodotte dal padding di CSV malformati.

    Args:
        df: DataFrame grezzo.

    Returns:
        DataFrame pulito con indice reinizializzato.
    """
    df = df.dropna(how='all', axis=0).dropna(how='all', axis=1)

    ghost_cols = [c for c in df.columns if _UNNAMED_PATTERN.match(str(c))]
    if ghost_cols:
        df = df.drop(columns=ghost_cols)

    return df.reset_index(drop=True)


def _load_json_smart(file_path: str) -> pd.DataFrame:
    """
    Carica un file JSON con strategia a cascata robusta.

    Strategia:
    1. json.load() → se lista → pd.json_normalize() (gestisce array di record e dizionari annidati)
    2. Se dizionario → cerca la chiave wrapper con la lista più lunga (pattern API comune)
    3. Se dizionario di scalari → normalizza come singolo record
    4. Fallback JSON Lines (NDJSON): una riga per oggetto JSON

    pd.json_normalize() appiattisce automaticamente i dizionari annidati in colonne
    col.subkey, evitando colonne con valori dict che rompono i template successivi.
    """
    try:
        with open(file_path, 'r', encoding='utf-8') as f:
            raw = _json.load(f)
    except (_json.JSONDecodeError, UnicodeDecodeError):
        # Fallback: JSON Lines / NDJSON (un oggetto JSON per riga)
        try:
            with open(file_path, 'r', encoding='utf-8') as f:
                records = [_json.loads(line) for line in f if line.strip()]
            return pd.json_normalize(records) if records else pd.DataFrame()
        except Exception as exc:
            raise ValueError(f"Impossibile decodificare il file JSON: {exc}") from exc

    if isinstance(raw, list):
        return pd.json_normalize(raw) if raw else pd.DataFrame()

    if isinstance(raw, dict):
        # Cerca chiave wrapper con lista di record (es. {"data": [...], "total": 100})
        list_keys = [(k, v) for k, v in raw.items() if isinstance(v, list) and v]
        if list_keys:
            best_key, best_val = max(list_keys, key=lambda kv: len(kv[1]))
            logger.debug("_load_json_smart: chiave wrapper '%s' rilevata (%d record)", best_key, len(best_val))
            return pd.json_normalize(best_val)
        # Dizionario di scalari → singolo record tabellare
        return pd.json_normalize([raw])

    raise ValueError(
        f"Formato JSON non tabularizzabile: il contenuto è di tipo {type(raw).__name__}. "
        "Il file deve contenere un array di oggetti o un dizionario con lista di record."
    )


def _flatten_list_columns(df: pd.DataFrame) -> pd.DataFrame:
    """
    Converte le colonne con valori list in stringhe JSON compatte.

    Dopo _load_json_smart() i dizionari annidati sono già appiattiti da json_normalize
    in colonne col.subkey. Questa funzione gestisce le sole colonne con valori list
    residue (es. tags, categories) che romperebbero sort, histogram e correlation.
    """
    cols_to_fix = [
        col for col in df.columns
        if not df[col].dropna().empty and isinstance(df[col].dropna().iloc[0], list)
    ]
    if not cols_to_fix:
        return df

    df = df.copy()
    for col in cols_to_fix:
        df[col] = df[col].apply(
            lambda x: _json.dumps(x, ensure_ascii=False) if isinstance(x, list) else x
        )
    return df


def load_dataset(file_path: str) -> pd.DataFrame:
    """
    Tenta il parser corrispondente all'estensione dichiarata; in caso di errore,
    prova in cascata tutti i parser disponibili.

    Per i file JSON usa _load_json_smart() che gestisce: array di record,
    JSON con chiave wrapper, JSON Lines e dizionari annidati.
    Dopo il caricamento applica _flatten_list_columns() per rendere il DataFrame
    compatibile con tutti i template (sort, histogram, correlation).

    Args:
        file_path: Path assoluto del file da caricare.

    Returns:
        DataFrame caricato, sanificato e con colonne list appiattite.

    Raises:
        ValueError: Se nessun parser riesce a leggere il file.
    """
    ext = os.path.splitext(file_path)[1].lower()

    # Argomenti specifici per formato (engine xlrd/openpyxl sono obbligatori)
    loaders = {
        '.csv':  lambda p: pd.read_csv(p),
        '.tsv':  lambda p: pd.read_csv(p, sep='\t'),
        '.json': _load_json_smart,
        '.xls':  lambda p: pd.read_excel(p, engine='xlrd'),
        '.xlsx': lambda p: pd.read_excel(p, engine='openpyxl'),
    }

    priority_key = ext if ext in loaders else None
    ordered_keys = (
        [priority_key] + [k for k in loaders if k != priority_key]
        if priority_key
        else list(loaders.keys())
    )

    errors = {}
    for key in ordered_keys:
        if key not in loaders:
            continue
        try:
            df = loaders[key](file_path)
            df = _sanitize_dataframe(df)
            df = _flatten_list_columns(df)
            return df
        except Exception as e:
            errors[key] = str(e)
            continue

    raise ValueError(
        f"Impossibile caricare '{os.path.basename(file_path)}' con nessun parser. "
        f"Formato dichiarato: '{ext}'. "
        f"Errori per parser: {errors}"
    )


def profile_dataset(df: pd.DataFrame) -> dict:
    """
    Estrae shape, tipi di colonna, cardinalità, null count, min/max/mean (numerici)
    e sample_values (categorici) per il contesto dell'LLM.
    Le colonne oltre MAX_PROFILE_COLUMNS vengono troncate e segnalate nel profilo.

    Args:
        df: DataFrame caricato.

    Returns:
        dict con chiavi: shape, columns, quality, e opzionalmente
        columns_truncated e total_columns.
    """
    df = _sanitize_dataframe(df)

    total_cols = len(df.columns)
    truncated = total_cols > MAX_PROFILE_COLUMNS
    if truncated:
        excluded = total_cols - MAX_PROFILE_COLUMNS
        logger.warning(
            "profile_dataset: dataset ha %d colonne, supera il limite di %d. "
            "%d colonne escluse dal profilo.",
            total_cols, MAX_PROFILE_COLUMNS, excluded
        )
        df_profile = df.iloc[:, :MAX_PROFILE_COLUMNS]
    else:
        df_profile = df

    profile = {
        "shape": {"rows": len(df), "columns": total_cols},
        "columns": {},
        "quality": {
            "total_nulls": int(df.isna().sum().sum()),
            "completeness_pct": round(
                100 * (1 - df.isna().sum().sum() / (len(df) * total_cols if total_cols > 0 else 1)), 2
            )
        }
    }

    if truncated:
        profile["columns_truncated"] = True
        profile["total_columns"] = total_cols

    for col in df_profile.columns:
        dtype = str(df[col].dtype)
        is_numeric = pd.api.types.is_numeric_dtype(df[col])
        n_null = int(df[col].isna().sum())

        # nunique() fallisce su colonne con valori unhashable (dict/list residui da JSON)
        try:
            n_unique = int(df[col].nunique())
        except TypeError:
            n_unique = int(df[col].apply(str).nunique())

        col_lower = col.lower()
        is_identifier = is_numeric and any(hint in col_lower for hint in _IDENTIFIER_HINTS)

        col_profile = {
            "dtype": dtype,
            # Classificazione: identificatori numerici -> categorical
            "category": "categorical" if (not is_numeric or is_identifier) else "numeric",
            "n_unique": n_unique,
            "n_null": n_null
        }

        if is_identifier:
            col_profile["semantic_hint"] = "identifier"

        if is_numeric and not is_identifier:
            col_min = df[col].min()
            col_max = df[col].max()
            col_mean = df[col].mean()
            col_profile["min"] = float(col_min) if not pd.isna(col_min) else None
            col_profile["max"] = float(col_max) if not pd.isna(col_max) else None
            col_profile["mean"] = float(col_mean) if not pd.isna(col_mean) else None
        else:
            # unique() fallisce su valori unhashable: fallback a head() stringificato
            try:
                samples = df[col].dropna().unique()[:3].tolist()
            except TypeError:
                samples = df[col].dropna().head(3).tolist()
            col_profile["sample_values"] = [str(x) for x in samples]

        profile["columns"][col] = col_profile

    return profile
