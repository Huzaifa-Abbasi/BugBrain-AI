import os
import pyarrow as pa
import lancedb
from typing import List, Dict, Any

class LanceVectorIndexer:
    """
    Columnar batch indexer for dense 768-d incident vector embeddings.
    """
    def __init__(self, storage_dir: str):
        os.makedirs(storage_dir, exist_ok=True)
        self.db = lancedb.connect(storage_dir)

    def write_incidents(self, incidents: List[Dict[str, Any]]):
        if not incidents:
            return

        table_name = "incidents"
        if table_name in self.db.table_names():
            table = self.db.open_table(table_name)
            table.add(incidents)
        else:
            self.db.create_table(table_name, data=incidents)
        print(f"[LanceDB] Indexed {len(incidents)} incident records.")
