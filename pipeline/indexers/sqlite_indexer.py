import os
import sqlite3
from typing import Dict, Any

class SqliteFingerprintIndexer:
    """
    Writes deterministic SHA-256 error fingerprints into an embedded SQLite index.
    """
    def __init__(self, db_path: str):
        os.makedirs(os.path.dirname(db_path), exist_ok=True)
        self.conn = sqlite3.connect(db_path)
        self._init_db()

    def _init_db(self):
        with self.conn:
            self.conn.execute("""
                CREATE TABLE IF NOT EXISTS fingerprints (
                    id TEXT PRIMARY KEY,
                    sha256 TEXT NOT NULL UNIQUE,
                    incident_id TEXT NOT NULL,
                    source TEXT NOT NULL,
                    title TEXT,
                    created_at TEXT DEFAULT (datetime('now'))
                );
            """)
            self.conn.execute("CREATE INDEX IF NOT EXISTS idx_sha256 ON fingerprints(sha256);")

    def insert(self, record: Dict[str, Any]):
        with self.conn:
            self.conn.execute("""
                INSERT OR REPLACE INTO fingerprints (id, sha256, incident_id, source, title)
                VALUES (:id, :sha256, :incident_id, :source, :title)
            """, record)

    def close(self):
        self.conn.close()
