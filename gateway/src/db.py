import sqlite3
import os
import uuid
import datetime

DB_PATH = os.path.join(os.path.dirname(__file__), "sessions.db")

def get_connection():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn

def init_db():
    conn = get_connection()
    c = conn.cursor()
    c.execute('''
        CREATE TABLE IF NOT EXISTS sessions (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')
    c.execute('''
        CREATE TABLE IF NOT EXISTS messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            session_id TEXT NOT NULL,
            role TEXT NOT NULL,
            content TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (session_id) REFERENCES sessions (id) ON DELETE CASCADE
        )
    ''')
    conn.commit()
    conn.close()

def create_session(title="Nuova Conversazione"):
    conn = get_connection()
    c = conn.cursor()
    session_id = str(uuid.uuid4())
    c.execute("INSERT INTO sessions (id, title) VALUES (?, ?)", (session_id, title))
    conn.commit()
    conn.close()
    return {"id": session_id, "title": title}

def get_sessions():
    conn = get_connection()
    c = conn.cursor()
    c.execute("SELECT * FROM sessions ORDER BY created_at DESC")
    rows = c.fetchall()
    conn.close()
    return [dict(row) for row in rows]

def delete_session(session_id):
    conn = get_connection()
    c = conn.cursor()
    c.execute("DELETE FROM sessions WHERE id = ?", (session_id,))
    conn.commit()
    conn.close()

def rename_session(session_id, new_title):
    conn = get_connection()
    c = conn.cursor()
    c.execute("UPDATE sessions SET title = ? WHERE id = ?", (new_title, session_id))
    conn.commit()
    conn.close()

import json

def get_messages(session_id):
    conn = get_connection()
    c = conn.cursor()
    c.execute("SELECT * FROM messages WHERE session_id = ? ORDER BY created_at ASC", (session_id,))
    rows = c.fetchall()
    conn.close()
    
    msgs = []
    for row in rows:
        d = dict(row)
        # Parse JSON
        for k in ['nodes', 'figures', 'tables']:
            if d.get(k):
                try:
                    d[k] = json.loads(d[k])
                except:
                    d[k] = []
            else:
                d[k] = []
        msgs.append(d)
    return msgs

def add_message(session_id, role, content, nodes=None, figures=None, tables=None):
    conn = get_connection()
    c = conn.cursor()
    c.execute('''
        INSERT INTO messages (session_id, role, content, nodes, figures, tables) 
        VALUES (?, ?, ?, ?, ?, ?)
    ''', (session_id, role, content, json.dumps(nodes or []), json.dumps(figures or []), json.dumps(tables or [])))
    conn.commit()
    conn.close()

def init_db():
    conn = get_connection()
    c = conn.cursor()
    c.execute('''
        CREATE TABLE IF NOT EXISTS sessions (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')
    c.execute('''
        CREATE TABLE IF NOT EXISTS messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            session_id TEXT NOT NULL,
            role TEXT NOT NULL,
            content TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (session_id) REFERENCES sessions (id) ON DELETE CASCADE
        )
    ''')
    try:
        c.execute("ALTER TABLE messages ADD COLUMN nodes TEXT")
    except sqlite3.OperationalError: pass
    try:
        c.execute("ALTER TABLE messages ADD COLUMN figures TEXT")
    except sqlite3.OperationalError: pass
    try:
        c.execute("ALTER TABLE messages ADD COLUMN tables TEXT")
    except sqlite3.OperationalError: pass
    
    conn.commit()
    conn.close()

# Initialize DB on import
init_db()
