"""
Percorso: agents/pandas_analysis/src/visualizer.py
Autore: Michele Pio Forlani
Descrizione: Rendering dei grafici Matplotlib/Seaborn per gli intent aggregate e trend.
    Backend headless Agg (nessun display server); output serializzato come data URI Base64.
"""

import io
import base64

import matplotlib
matplotlib.use('Agg')  # Backend headless, nessun display server necessario
import matplotlib.pyplot as plt
import matplotlib.dates as mdates
import seaborn as sns
import pandas as pd

# Palette del design system del frontend (dark mode)
_DARK_THEME = {
    "axes.facecolor": "#1e293b",
    "figure.facecolor": "#0f172a",
    "text.color": "#e2e8f0",
    "axes.labelcolor": "#94a3b8",
    "xtick.color": "#94a3b8",
    "ytick.color": "#94a3b8",
    "axes.edgecolor": "#334155",
    "grid.color": "#1e3a5f",
    "axes.grid": True,
}

_COLOR_PRIMARY = "#0ea5e9"    # sky-500
_COLOR_ACCENT = "#f43f5e"     # rose-500
_COLOR_MUTED = "#64748b"      # slate-500


def _encode_figure(fig) -> str:
    """
    Serializza la figura PNG su BytesIO e la codifica come data URI Base64.

    Args:
        fig: Figura Matplotlib da serializzare.

    Returns:
        Stringa "data:image/png;base64,..." pronta per tag <img>.
    """
    buf = io.BytesIO()
    fig.savefig(buf, format='png', transparent=True, bbox_inches='tight', dpi=120)
    plt.close(fig)
    buf.seek(0)
    return "data:image/png;base64," + base64.b64encode(buf.read()).decode('utf-8')


def generate_visualization(result: dict) -> str | None:
    """
    Dispatcher per il renderer appropriato in base a result["type"].
    Restituisce None silenziosamente in caso di dati insufficienti o errore di rendering,
    per non bloccare la risposta API.

    Args:
        result: Dict con campi "type" e "data" prodotti da execute_safe().

    Returns:
        Data URI Base64 del grafico, o None.
    """
    res_type = result.get("type")
    data = result.get("data", [])

    if not data or not isinstance(data, list) or len(data) == 0:
        return None

    df = pd.DataFrame(data)

    sns.set_theme(style="darkgrid", rc=_DARK_THEME)

    try:
        if res_type == "aggregate":
            return _render_aggregate(df, result)

        elif res_type == "trend":
            return _render_trend(df, result)

        else:
            return None

    except Exception as e:
        print(f"[visualizer] Errore rendering '{res_type}': {type(e).__name__}: {e}")
        plt.close('all')
        return None


def _render_aggregate(df: pd.DataFrame, result: dict) -> str | None:
    """
    Grafico a barre con asse X ordinato per valore. Tronca a top 20 per
    leggibilità dell'asse X se i dati superano questa soglia; il titolo
    indica esplicitamente il troncamento.

    Args:
        df: DataFrame aggregato.
        result: Dict con "group_by", "agg_col", "agg_func".

    Returns:
        Data URI Base64 o None se le colonne richieste sono assenti.
    """
    x_col = result.get("group_by")
    y_col = result.get("agg_col")
    agg_func = result.get("agg_func", "")

    if not x_col or not y_col or x_col not in df.columns or y_col not in df.columns:
        return None

    total_rows = len(df)

    df_plot = df.sort_values(y_col, ascending=False).head(20).copy()

    fig, ax = plt.subplots(figsize=(10, 5))
    sns.barplot(data=df_plot, x=x_col, y=y_col, color=_COLOR_PRIMARY, ax=ax)

    # Etichette asse X, ruotate per leggibilità con nomi lunghi
    ax.set_xticklabels(
        ax.get_xticklabels(),
        rotation=45,
        ha='right',
        fontsize=9
    )

    # Titolo, con indicazione esplicita del troncamento
    title = f"{agg_func.capitalize()} di {y_col} per {x_col}"
    if total_rows > 20:
        title += f"  [Top 20 di {total_rows}]"
    ax.set_title(title, fontsize=12, pad=12)
    ax.set_xlabel(x_col, fontsize=10)
    ax.set_ylabel(y_col, fontsize=10)

    fig.patch.set_facecolor("#0f172a")
    ax.set_facecolor("#1e293b")

    return _encode_figure(fig)


def _render_trend(df: pd.DataFrame, result: dict) -> str | None:
    """
    Grafico a linea con area riempita per la time series. Se time_is_datetime è True,
    usa AutoDateLocator/ConciseDateFormatter per adattare le etichette all'arco
    temporale (da giorni ad anni). Fallback a asse categorico per periodi non-datetime.

    Args:
        df: DataFrame con colonna temporale e colonna valori.
        result: Dict con "time_col", "val_col", "time_is_datetime".

    Returns:
        Data URI Base64 o None se le colonne richieste sono assenti.
    """
    x_col = result.get("time_col")
    y_col = result.get("val_col")
    time_is_dt = result.get("time_is_datetime", False)

    if not x_col or not y_col or x_col not in df.columns or y_col not in df.columns:
        return None

    fig, ax = plt.subplots(figsize=(11, 5))

    if time_is_dt:
        df[x_col] = pd.to_datetime(df[x_col], errors='coerce')
        df = df.dropna(subset=[x_col]).sort_values(x_col)

        ax.plot(
            df[x_col], df[y_col],
            color=_COLOR_ACCENT, marker='o', linewidth=2,
            markersize=5, markerfacecolor='white', markeredgewidth=1.5
        )

        # AutoDateLocator + AutoDateFormatter: scala automatica per range da giorni ad anni
        locator = mdates.AutoDateLocator(minticks=4, maxticks=10)
        formatter = mdates.ConciseDateFormatter(locator)
        ax.xaxis.set_major_locator(locator)
        ax.xaxis.set_major_formatter(formatter)
        fig.autofmt_xdate(rotation=35, ha='right')

    else:
        ax.plot(
            df[x_col].astype(str), df[y_col],
            color=_COLOR_ACCENT, marker='o', linewidth=2,
            markersize=5, markerfacecolor='white', markeredgewidth=1.5
        )
        # Ruota le etichette già impostate da matplotlib sull'asse categorico,
        # evitando set_xticklabels che richiederebbe set_xticks esplicito prima.
        plt.setp(ax.get_xticklabels(), rotation=45, ha='right', fontsize=9)

    ax.set_title(f"Andamento: {y_col} nel tempo ({x_col})", fontsize=12, pad=12)
    ax.set_xlabel(x_col, fontsize=10)
    ax.set_ylabel(y_col, fontsize=10)
    x_fill = df[x_col] if time_is_dt else range(len(df))
    ax.fill_between(
        x_fill,
        df[y_col],
        alpha=0.12,
        color=_COLOR_ACCENT
    )

    fig.patch.set_facecolor("#0f172a")
    ax.set_facecolor("#1e293b")

    return _encode_figure(fig)
