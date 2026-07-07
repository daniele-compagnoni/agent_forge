"""
Percorso: agents/pandas_analysis/src/template_engine.py
Autore: Michele Pio Forlani
Descrizione: Template di codice Pandas per ogni intent. L'iniezione avviene solo su
    parametri validati (nomi colonna, operatori), non su testo libero dell'utente.
"""



TEMPLATES = {
    "SUMMARY": """
result = df.describe(include='all').round(2)
output = {
    "type": "summary",
    "data": result.to_dict(),
    "shape": {"rows": len(df), "cols": len(df.columns)}
}""",

    "AGGREGATE": """
result = (df.groupby('{group_by_column}')['{agg_column}']
          .{agg_function}()
          .reset_index()
          .sort_values('{agg_column}', ascending={ascending})
          .round(2))
output = {{
    "type": "aggregate",
    "group_by": "{group_by_column}",
    "agg_col": "{agg_column}",
    "agg_func": "{agg_function}",
    "data": result.to_dict(orient='records')
}}""",

    "FILTER_STR": """
_flt_val = {value_repr}
mask = df['{filter_column}'].astype(str) {operator} str(_flt_val)
result = df[mask]
output = {{
    "type": "filter",
    "filter_col": "{filter_column}",
    "operator": "{operator}",
    "value": {value_repr},
    "data": result.head(500).to_dict(orient='records')
}}""",

    "FILTER_NUM": """
_flt_val = {value_repr}
mask = df['{filter_column}'] {operator} _flt_val
result = df[mask]
output = {{
    "type": "filter",
    "filter_col": "{filter_column}",
    "operator": "{operator}",
    "value": {value_repr},
    "data": result.head(500).to_dict(orient='records')
}}""",

    "FILTER_CONTAINS": """
_flt_val = {value_repr}
mask = df['{filter_column}'].astype(str).str.contains(str(_flt_val), case=False, na=False)
result = df[mask]
output = {{
    "type": "filter",
    "filter_col": "{filter_column}",
    "operator": "contains",
    "value": {value_repr},
    "data": result.head(500).to_dict(orient='records')
}}""",

    "TREND": """
# Fix B5.2: mantieni il datetime come tipo nativo per calcoli corretti
df['{time_column}'] = pd.to_datetime(df['{time_column}'], errors='coerce')
df = df.dropna(subset=['{time_column}'])
result = (df.groupby('{time_column}')['{value_column}']
          .{agg_function}()
          .reset_index()
          .sort_values('{time_column}'))
# Conversione a stringa ISO per serializzazione JSON (il visualizer la ri-parsa)
result['{time_column}'] = result['{time_column}'].dt.strftime('%Y-%m-%dT%H:%M:%S')
output = {{
    "type": "trend",
    "time_col": "{time_column}",
    "val_col": "{value_column}",
    "time_is_datetime": True,
    "data": result.to_dict(orient='records')
}}""",

    "SORT": """
result = df.sort_values('{sort_column}', ascending={ascending}).head(500)
output = {{
    "type": "sort",
    "sort_col": "{sort_column}",
    "data": result.to_dict(orient='records')
}}""",

    "TOP_N": """
result = (df.groupby('{group_by_column}')['{rank_column}']
          .sum()
          .reset_index()
          .sort_values('{rank_column}', ascending={ascending})
          .head({n}))
output = {{
    "type": "top_n",
    "group_by": "{group_by_column}",
    "rank_col": "{rank_column}",
    "n": {n},
    "data": result.to_dict(orient='records')
}}""",

    "DISTRIBUTION": """
_col_data = df['{column}'].dropna()
counts, bins = np.histogram(_col_data, bins={bins})
output = {{
    "type": "distribution",
    "column": "{column}",
    "data": [{{"bin_start": float(bins[i]), "bin_end": float(bins[i+1]), "count": int(counts[i])}} for i in range(len(counts))]
}}""",

    "CORRELATION": """
_cols = {columns_repr}
if not _cols:
    _cols = df.select_dtypes(include='number').columns.tolist()
_corr_df = df[_cols].select_dtypes(include='number')
_cols = _corr_df.columns.tolist()
_corr = _corr_df.corr().round(3).reset_index().rename(columns={{'index': 'colonna'}})
output = {{
    "type": "correlation",
    "columns": _cols,
    "data": _corr.to_dict(orient='records')
}}""",

    "CUSTOM": """
# Esecuzione custom — nessun parametro specializzato disponibile
output = {
    "type": "custom",
    "data": {}
}
"""
}


def _safe_str_param(value) -> str:
    """
    Normalizza il valore estratto dall'LLM in stringa. Se l'LLM restituisce
    una lista dove è atteso un valore singolo, usa il primo elemento.

    Args:
        value: Valore parsato dal JSON dell'LLM.

    Returns:
        Stringa normalizzata.
    """
    if isinstance(value, list):
        return str(value[0]).strip() if value else ""
    return str(value).strip() if value is not None else ""


def _safe_bool_param(value, default: bool = False) -> str:
    """
    Converte i valori boolean-like dell'LLM nella stringa Python "True"/"False"
    adatta all'interpolazione nel template.

    Args:
        value: Valore da normalizzare (bool, str "true"/"1"/"yes", o altro).
        default: Valore di fallback se value non è riconoscibile.

    Returns:
        "True" o "False".
    """
    if isinstance(value, bool):
        return "True" if value else "False"
    if isinstance(value, str):
        return "True" if value.lower() in ("true", "1", "yes") else "False"
    return "True" if default else "False"


def generate_code(intent: str, params: dict) -> str:
    """
    Seleziona il template per intent e inietta i parametri validati.
    FILTER usa tre sotto-template (STR, NUM, CONTAINS) scelti a runtime
    in base al tipo di colonna e all'operatore.

    Args:
        intent: Intent classificato (es. "AGGREGATE", "FILTER").
        params: Parametri validati da validate_parameters().

    Returns:
        Codice Python pronto per execute_safe(). Fallback a CUSTOM se intent sconosciuto.
    """
    template = TEMPLATES.get(intent, TEMPLATES["CUSTOM"])

    if intent == "AGGREGATE":
        return template.format(
            group_by_column=_safe_str_param(params.get("group_by_column", "")),
            agg_column=_safe_str_param(params.get("agg_column", "")),
            agg_function=_safe_str_param(params.get("agg_function", "sum")),
            ascending=_safe_bool_param(params.get("ascending", False))
        )

    elif intent == "FILTER":
        raw_value = params.get("value", "")
        is_string_column = bool(params.get("is_string_column", True))
        operator = _safe_str_param(params.get("operator", "=="))
        # Escape single quotes so df['col'] syntax doesn't break on apostrophes
        filter_column = _safe_str_param(params.get("filter_column", "")).replace("'", "\\'")

        try:
            numeric_val = float(raw_value)
            value_repr = repr(numeric_val)
        except (ValueError, TypeError):
            value_repr = repr(str(raw_value))

        # Route string-method operators to the dedicated template
        _STRING_METHOD_OPS = {"contains", "startswith", "endswith"}
        if operator in _STRING_METHOD_OPS:
            return TEMPLATES["FILTER_CONTAINS"].format(
                filter_column=filter_column,
                value_repr=value_repr
            )

        # Guard: if operator is not a valid Python comparison token, fall back to ==
        _PYTHON_CMP_OPS = {"==", "!=", ">", "<", ">=", "<="}
        if operator not in _PYTHON_CMP_OPS:
            operator = "=="

        filter_template = TEMPLATES["FILTER_STR"] if is_string_column else TEMPLATES["FILTER_NUM"]
        return filter_template.format(
            filter_column=filter_column,
            operator=operator,
            value_repr=value_repr
        )

    elif intent == "TREND":
        return template.format(
            time_column=_safe_str_param(params.get("time_column", "")),
            value_column=_safe_str_param(params.get("value_column", "")),
            agg_function=_safe_str_param(params.get("agg_function", "sum"))
        )

    elif intent == "SORT":
        return template.format(
            sort_column=_safe_str_param(params.get("sort_column", "")),
            ascending=_safe_bool_param(params.get("ascending", True))
        )

    elif intent == "TOP_N":
        return template.format(
            group_by_column=_safe_str_param(params.get("group_by_column", "")),
            rank_column=_safe_str_param(params.get("rank_column", "")),
            n=int(params.get("n", 10)),
            ascending=_safe_bool_param(params.get("ascending", False))
        )

    elif intent == "DISTRIBUTION":
        return template.format(
            column=_safe_str_param(params.get("column", "")),
            bins=int(params.get("bins", 20))
        )

    elif intent == "CORRELATION":
        cols = params.get("columns", [])
        if not isinstance(cols, list):
            cols = [str(cols)]
        return template.format(
            columns_repr=repr(cols)
        )

    # SUMMARY, CUSTOM e altri intent non parametrizzati
    return template
