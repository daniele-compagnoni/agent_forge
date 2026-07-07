"""
Percorso: agents/sql_query/src/db_connector.py
Autore: Salvatore Iavarone
Descrizione: Connessione, schema introspection ed esecuzione query per SQL (SQLAlchemy).
"""

from typing import Dict, List, Tuple


# ─────────────────────────────────────────────────────────────────────────────
# SQL (PostgreSQL, MySQL, SQLite) via SQLAlchemy
# ─────────────────────────────────────────────────────────────────────────────

def build_sql_url(db_type: str, creds: dict) -> str:
    """
    Costruisce la connection string SQLAlchemy per il db_type specificato.
    Supabase richiede un trattamento speciale: preferisce la connection_string
    completa dal Dashboard e impone sslmode=require.

    Args:
        db_type: Tipo di database: "postgresql", "supabase", "mysql", "sqlite".
        creds: Credenziali specifiche per il db_type.

    Returns:
        Connection string SQLAlchemy-compatibile.

    Raises:
        ValueError: Se project_ref manca per Supabase o db_type non è supportato.
    """
    if db_type == "postgresql":
        host = creds.get("host", "localhost")
        # localhost/127.0.0.1 inside Docker resolves to the container, not the host machine
        if host in ("localhost", "127.0.0.1", "::1"):
            host = "host.docker.internal"
        port = creds.get("port", 5432)
        user = creds.get("user", "postgres")
        password = creds.get("password", "")
        database = creds.get("database", "postgres")
        return f"postgresql+psycopg2://{user}:{password}@{host}:{port}/{database}"
    elif db_type == "supabase":
        # Preferisce la connection_string completa (dal Supabase Dashboard → Settings → Database → URI)
        # La connection_string include già l'host del pooler corretto (es: aws-0-region.pooler.supabase.com)
        connection_string = creds.get("connection_string", "").strip()
        if connection_string:
            # SQLAlchemy usa postgresql+psycopg2:// come prefisso
            if connection_string.startswith("postgresql://"):
                connection_string = connection_string.replace("postgresql://", "postgresql+psycopg2://", 1)
            elif connection_string.startswith("postgres://"):
                connection_string = connection_string.replace("postgres://", "postgresql+psycopg2://", 1)

            # Assicura che sslmode=require sia presente (necessario per Supabase)
            if "?" in connection_string:
                if "sslmode=" not in connection_string:
                    connection_string += "&sslmode=require"
            else:
                connection_string += "?sslmode=require"

            return connection_string
        project_ref = creds.get("project_ref", "")
        password = creds.get("password", "")
        database = creds.get("database", "postgres")
        if not project_ref:
            raise ValueError(
                "Per Supabase inserisci la Connection String URI dal Dashboard → Settings → Database."
            )
        host = f"db.{project_ref}.supabase.co"
        return f"postgresql+psycopg2://postgres:{password}@{host}:5432/{database}?sslmode=require"
    elif db_type == "mysql":
        host = creds.get("host", "localhost")
        if host in ("localhost", "127.0.0.1", "::1"):
            host = "host.docker.internal"
        port = creds.get("port", 3306)
        user = creds.get("user", "root")
        password = creds.get("password", "")
        database = creds.get("database", "")
        return f"mysql+pymysql://{user}:{password}@{host}:{port}/{database}"
    elif db_type == "sqlite":
        path = creds.get("path", "/workspace/uploads/database.db")
        return f"sqlite:///{path}"
    else:
        raise ValueError(f"Tipo SQL non supportato: {db_type}")


def get_sql_engine(db_type: str, creds: dict):
    """
    Instanzia un engine SQLAlchemy con NullPool per Supabase (PgBouncer
    incompatibile con connection pooling locale) e pool_pre_ping per gli altri.

    Args:
        db_type: Tipo di database.
        creds: Credenziali.

    Returns:
        sqlalchemy.engine.Engine pronto per l'uso.
    """
    from sqlalchemy import create_engine
    from sqlalchemy.pool import NullPool
    url = build_sql_url(db_type, creds)

    if db_type == "supabase":
        return create_engine(url, poolclass=NullPool, connect_args={"connect_timeout": 10})

    return create_engine(url, pool_pre_ping=True, connect_args={"connect_timeout": 10} if db_type != "sqlite" else {})


def get_sql_schema(engine) -> str:
    """
    Legge lo schema del database tramite inspector SQLAlchemy. Per PostgreSQL/Supabase
    usa information_schema come fallback se l'inspector non trova tabelle (errori
    transazionali tipici di Supabase con session pooling).

    Returns:
        Stringa con una riga TABLE per ogni tabella trovata.

    Raises:
        ValueError: Se non viene trovata nessuna tabella.
    """
    from sqlalchemy import inspect, text
    inspector = inspect(engine)
    schema_lines = []

    table_names = inspector.get_table_names()

    # Fallback per PostgreSQL/Supabase: l'inspector può fallire con session pooler attivo
    if not table_names and engine.dialect.name in ('postgresql', 'supabase'):
        try:
            with engine.connect() as conn:
                res = conn.execute(text("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'"))
                table_names = [row[0] for row in res]
        except Exception:
            pass

    for table_name in table_names:
        try:
            columns = inspector.get_columns(table_name)
            col_defs = ", ".join(
                f"{col['name']} {str(col['type'])}" for col in columns
            )
            schema_lines.append(f"TABLE {table_name} ({col_defs})")
        except Exception:
            if engine.dialect.name in ('postgresql', 'supabase'):
                try:
                    with engine.connect() as conn:
                        res = conn.execute(text(f"SELECT column_name, data_type FROM information_schema.columns WHERE table_name = '{table_name}' AND table_schema = 'public'"))
                        col_defs = ", ".join(f"{row[0]} {row[1]}" for row in res)
                        schema_lines.append(f"TABLE {table_name} ({col_defs})")
                except Exception:
                    schema_lines.append(f"TABLE {table_name} (Impossibile leggere colonne)")

    if not schema_lines:
        raise ValueError("Nessuna tabella trovata nel database. Verifica che le credenziali siano corrette e che le tabelle esistano nello schema pubblico.")

    return "\n".join(schema_lines)


def execute_sql_query(engine, sql: str) -> Tuple[List[Dict], List[str]]:
    """
    Args:
        engine: Engine SQLAlchemy connesso.
        sql: Query SQL già validata.

    Returns:
        Tupla (rows, columns); rows troncate a 500 per prevenire OOM.

    Raises:
        Propaga sqlalchemy.exc.* in caso di errore di esecuzione.
    """
    from sqlalchemy import text
    with engine.connect() as conn:
        result = conn.execute(text(sql))
        columns = list(result.keys())
        rows = [dict(zip(columns, row)) for row in result.fetchmany(500)]  # Limite 500 righe
    return rows, columns

