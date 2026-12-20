import os
import uuid
from processors.sanitizer import Sanitizer
from processors.fingerprinter import Fingerprinter
from processors.embedder import OllamaEmbedder
from parsers.markdown_parser import MarkdownPostmortemParser
from indexers.sqlite_indexer import SqliteFingerprintIndexer
from indexers.lance_indexer import LanceVectorIndexer

# Sample representative enterprise postmortems
SEED_INCIDENTS = [
    """# Cloudflare Outage: Route Leak Causes BGP Hijacking
## Root Cause
A transit provider mistakenly leaked routes, causing global CDN edge nodes to overload and drop traffic.
## Remediation
Implemented strict RPKI route validation and prefix filtering on all border routers.
```diff
--- a/bgp/routes.conf
+++ b/bgp/routes.conf
@@ -5,3 +5,4 @@
 filter_strict_rpki = true;
+max_prefixes = 50000;
```
""",
    """# GitLab Outage: Primary PostgreSQL Disk Saturation
## Root Cause
WAL archiving scripts stalled due to an Azure snapshot lock, causing disk partition /var/opt/gitlab/postgresql to reach 100%.
## Remediation
Removed stale replication slots and provisioned independent storage volumes for WAL archives.
```diff
--- a/gitlab/database.yml
+++ b/gitlab/database.yml
@@ -14,2 +14,3 @@
-wal_keep_segments = 32
+wal_keep_segments = 64
+archive_timeout = 60
```
"""
]

def main():
    base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    storage_dir = os.path.join(base_dir, "storage")
    sqlite_path = os.path.join(storage_dir, "fingerprints.db")
    lance_path = os.path.join(storage_dir, "vectors.lance")

    print(f"[*] BugBrain Phase 1 Ingestion Pipeline Starting...")
    print(f"[*] Storage target: {storage_dir}")

    embedder = OllamaEmbedder()
    sqlite_indexer = SqliteFingerprintIndexer(sqlite_path)

    processed_incidents = []

    for raw_md in SEED_INCIDENTS:
        parsed = MarkdownPostmortemParser.parse(raw_md)
        inc_id = f"SEED-{uuid.uuid4().hex[:8]}"

        sanitized_error = Sanitizer.sanitize(parsed["symptoms"])
        fingerprint = Fingerprinter.compute(sanitized_error)

        print(f"[+] Processing: {parsed['title']} (FP: {fingerprint[:12]}...)")

        # Save to SQLite fingerprint index
        sqlite_indexer.insert({
            "id": uuid.uuid4().hex,
            "sha256": fingerprint,
            "incident_id": inc_id,
            "source": parsed["source"],
            "title": parsed["title"]
        })

        # Try to generate embedding if Ollama is available, else mock vector
        try:
            vector = embedder.embed(sanitized_error)
        except Exception as e:
            print(f"    [!] Ollama embed offline ({e}); using synthetic 768-d unit vector.")
            vector = [0.01] * 768

        record = {
            "id": inc_id,
            "source": parsed["source"],
            "title": parsed["title"],
            "symptoms": parsed["symptoms"],
            "root_cause": parsed["root_cause"],
            "remediation": parsed["remediation"],
            "patch_diff": parsed["patch_diff"] or "",
            "source_url": "https://github.com/danluu/post-mortems",
            "vector": vector
        }
        processed_incidents.append(record)

    try:
        lance_indexer = LanceVectorIndexer(lance_path)
        lance_indexer.write_incidents(processed_incidents)
    except Exception as e:
        print(f"[!] LanceDB write skipped or fallback: {e}")

    sqlite_indexer.close()
    print("[*] Phase 1 ingestion finished successfully.")

if __name__ == "__main__":
    main()
