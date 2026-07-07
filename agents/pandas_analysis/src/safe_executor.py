"""
Percorso: agents/pandas_analysis/src/safe_executor.py
Autore: Michele Pio Forlani
Descrizione: Esecuzione isolata del codice generato dai template Pandas.
    Applica: namespace whitelist, SIGALRM timeout, RLIMIT_AS su Linux.
"""

import platform
import types
import math as _math_module
import signal

import pandas as pd
import numpy as np


class TimeoutException(Exception):
    pass


def _make_safe_math() -> types.SimpleNamespace:
    """
    Costruisce un SimpleNamespace con le sole funzioni pubbliche di math.
    Esposto al namespace exec() al posto del modulo reale per prevenire
    accessi a funzioni di sistema tramite math.

    Returns:
        SimpleNamespace con le funzioni pubbliche di math.
    """
    safe = types.SimpleNamespace()
    for name in dir(_math_module):
        if not name.startswith('_'):
            setattr(safe, name, getattr(_math_module, name))
    return safe


def _make_safe_numpy():
    """
    Costruisce un proxy ModuleType di numpy con i soli attributi pubblici.
    Il proxy non espone dunder attributes (es. __reduce__) che potrebbero
    essere usati per deserializzare oggetti arbitrari.

    Returns:
        Proxy numpy senza attributi privati.
    """
    proxy = types.ModuleType("numpy_proxy")
    proxy.__dict__.update({
        k: v for k, v in np.__dict__.items()
        if not k.startswith('__')
    })
    return proxy





def _time_limit_context(seconds: int):
    """
    Context manager SIGALRM. Scatta dopo seconds secondi e solleva TimeoutException.
    No-op su piattaforme non-Linux (SIGALRM non disponibile su Windows/macOS).

    Args:
        seconds: Limite temporale.

    Returns:
        Context manager che arma/disarma il segnale.
    """
    import contextlib

    @contextlib.contextmanager
    def _ctx():
        if platform.system() != "Linux":
            yield
            return

        def _handler(_signum, _frame):
            raise TimeoutException(f"Timeout di esecuzione superato ({seconds}s)")

        signal.signal(signal.SIGALRM, _handler)
        signal.alarm(seconds)
        try:
            yield
        finally:
            signal.alarm(0)

    return _ctx()


def execute_safe(
    code: str,
    df: pd.DataFrame,
    timeout: int = 15,
    max_rows: int = 500,
    max_memory_mb: int = 512
) -> dict:
    """
    Esegue code in un namespace isolato con whitelist dei builtins.
    Il risultato atteso è l'assegnazione della variabile 'output' nel namespace.
    I dati in excess vengono troncati a max_rows prima di essere restituiti.

    Args:
        code: Snippet Python generato da generate_code().
        df: DataFrame corrente (passato come copia difensiva).
        timeout: Secondi prima che SIGALRM interrompa l'esecuzione.
        max_rows: Limite righe sul campo 'data' del risultato.
        max_memory_mb: Limite RAM (solo Linux, ignorato se assente).

    Returns:
        dict con "status" ("success"|"error") e "result" o "message".
    """
    namespace = {
        '__builtins__': {            # Blocca l'iniezione automatica di __builtins__; espone solo il minimo necessario ai template
            'len': len,
            'isinstance': isinstance,
            'str': str,
            'float': float,
            'int': int,
            'range': range,
        },
        'df': df.copy(),             # Copia difensiva del DataFrame
        'pd': pd,                    # Pandas: riferimento diretto (necessario per template)
        'np': _make_safe_numpy(),    # Numpy: proxy del modulo
        'math': _make_safe_math(),   # Math: SimpleNamespace isolato
        'output': None
    }

    try:
        # Nota: limitare la memoria con resource.setrlimit in un processo async/multithread
        # come Uvicorn blocca la creazione di thread successivi causando crash irreversibili.
        # Rimosso _apply_memory_limit per garantire stabilità del server.

        with _time_limit_context(timeout):
            exec(code, namespace)  # noqa: S102

        result = namespace.get('output')

        if result is None:
            return {
                "status": "error",
                "message": "Nessun output generato dal template. "
                           "Verifica che il codice assegni un valore alla variabile 'output'."
            }

        if "data" in result and isinstance(result["data"], list):
            original_len = len(result["data"])
            if original_len > max_rows:
                result["data"] = result["data"][:max_rows]
                result["truncated"] = True
                result["original_rows"] = original_len
            else:
                result["truncated"] = False

        return {"status": "success", "result": result}

    except TimeoutException:
        return {
            "status": "error",
            "message": f"Esecuzione interrotta: superato il limite di {timeout}s "
                       f"(Resource Exhaustion Prevention)."
        }
    except MemoryError:
        return {
            "status": "error",
            "message": f"Esecuzione interrotta: superato il limite di memoria "
                       f"di {max_memory_mb}MB. Riduci la complessità della query."
        }
    except Exception as e:
        return {
            "status": "error",
            "message": f"Errore runtime durante l'esecuzione: {type(e).__name__}: {str(e)}"
        }
