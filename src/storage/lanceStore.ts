import path from 'path';
import fs from 'fs';
import { IncidentRecord } from './schema';
import { logger } from '../utils/logger';

interface LanceTable {
  search(vector: number[]): { limit(n: number): { execute(): Promise<Array<Record<string, unknown>>> } };
}

interface LanceDbConnection {
  tableNames(): Promise<string[]>;
  openTable(name: string): Promise<LanceTable>;
}

interface LanceDbModule {
  connect(uri: string): Promise<LanceDbConnection>;
}

// Dynamic import wrapper for LanceDB to allow graceful fallback when native binary is pending
let lancedb: LanceDbModule | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  lancedb = require('@lancedb/lancedb') as LanceDbModule;
} catch {
  logger.warn('@lancedb/lancedb native binding not loaded. Local JSON + vector fallback enabled.');
}

export interface VaultStats {
  totalIncidents: number;
  vaultSizeBytes: number;
  lastSyncAt: string;
}

export class LanceVectorStore {
  private db: LanceDbConnection | null = null;
  private table: LanceTable | null = null;
  private inMemoryFallback: IncidentRecord[] = [];
  private jsonVaultPath: string;
  private lastSyncAt: string = new Date().toISOString();

  constructor(private storageDir: string) {
    this.jsonVaultPath = path.join(this.storageDir, 'incidents.json');
  }

  public async connect(): Promise<void> {
    try {
      if (!fs.existsSync(this.storageDir)) {
        fs.mkdirSync(this.storageDir, { recursive: true });
      }

      if (fs.existsSync(this.jsonVaultPath)) {
        try {
          const raw = fs.readFileSync(this.jsonVaultPath, 'utf8');
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            this.inMemoryFallback = parsed;
            const stats = fs.statSync(this.jsonVaultPath);
            this.lastSyncAt = stats.mtime.toISOString();
          }
        } catch (err) {
          logger.warn('Failed to parse local incidents.json vault', err);
        }
      }

      if (lancedb) {
        const lancePath = path.join(this.storageDir, 'vectors.lance');
        this.db = await lancedb.connect(lancePath);
        const tables = await this.db.tableNames();
        if (tables.includes('incidents')) {
          this.table = await this.db.openTable('incidents');
        }
      }
    } catch (err) {
      logger.error('Failed to open LanceDB', err);
    }
  }

  public async searchVector(
    queryVector: number[],
    limit: number = 5
  ): Promise<Array<{ incident: IncidentRecord; score: number }>> {
    if (this.table) {
      try {
        const results = await this.table.search(queryVector).limit(limit).execute();
        return results.map((row) => ({
          incident: {
            id: String(row.id || ''),
            source: (row.source as IncidentRecord['source']) || 'custom',
            title: String(row.title || ''),
            severity: row.severity as IncidentRecord['severity'],
            symptoms: String(row.symptoms || ''),
            root_cause: String(row.root_cause || ''),
            remediation: String(row.remediation || ''),
            patch_diff: row.patch_diff ? String(row.patch_diff) : undefined,
            source_url: String(row.source_url || ''),
            tags: Array.isArray(row.tags) ? (row.tags as string[]) : undefined,
            timestamp: row.timestamp ? String(row.timestamp) : undefined,
            fingerprint_sha256: row.fingerprint_sha256 ? String(row.fingerprint_sha256) : undefined,
          },
          score: Number((1 - (Number(row._distance) || 0)).toFixed(4)),
        }));
      } catch (err) {
        logger.error('LanceDB query failed, using in-memory search fallback', err);
      }
    }

    if (this.inMemoryFallback.length > 0) {
      return this.inMemoryCosineSearch(queryVector, limit);
    }

    return [];
  }

  public searchLexical(
    queryText: string,
    limit: number = 5
  ): Array<{ incident: IncidentRecord; score: number }> {
    const queryTokens = this.tokenize(queryText);
    if (queryTokens.size === 0 || this.inMemoryFallback.length === 0) {
      return [];
    }

    const scored = this.inMemoryFallback
      .map((inc) => {
        const docText = `${inc.id} ${inc.title} ${inc.symptoms} ${inc.root_cause} ${inc.remediation} ${(inc.tags || []).join(' ')}`;
        const docTokens = this.tokenize(docText);
        let hits = 0;
        for (const tok of queryTokens) {
          if (docTokens.has(tok)) {
            hits += 1;
          }
        }
        const score = hits / Math.max(queryTokens.size, 1);
        return { incident: inc, score: Number(score.toFixed(4)) };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);

    return scored;
  }

  public addInMemorySample(incident: IncidentRecord, persist: boolean = false) {
    const idx = this.inMemoryFallback.findIndex((i) => i.id === incident.id);
    if (idx >= 0) {
      this.inMemoryFallback[idx] = { ...this.inMemoryFallback[idx], ...incident };
    } else {
      this.inMemoryFallback.push(incident);
    }
    if (persist) {
      this.persistVault();
    }
  }

  public getAllIncidents(): IncidentRecord[] {
    return [...this.inMemoryFallback];
  }

  public importIncidents(records: IncidentRecord[]): number {
    let added = 0;
    for (const rec of records) {
      if (!rec.id || !rec.title) {
        continue;
      }
      const idx = this.inMemoryFallback.findIndex((i) => i.id === rec.id);
      if (idx >= 0) {
        this.inMemoryFallback[idx] = { ...this.inMemoryFallback[idx], ...rec };
      } else {
        this.inMemoryFallback.push(rec);
        added += 1;
      }
    }
    this.persistVault();
    return added;
  }

  public clearVault(): void {
    this.inMemoryFallback = [];
    this.persistVault();
  }

  public getVaultStats(): VaultStats {
    let sizeBytes = 0;
    try {
      if (fs.existsSync(this.jsonVaultPath)) {
        sizeBytes = fs.statSync(this.jsonVaultPath).size;
      }
    } catch {
      // ignore
    }
    return {
      totalIncidents: this.inMemoryFallback.length,
      vaultSizeBytes: sizeBytes,
      lastSyncAt: this.lastSyncAt,
    };
  }

  public persistVault(): void {
    try {
      if (!fs.existsSync(this.storageDir)) {
        fs.mkdirSync(this.storageDir, { recursive: true });
      }
      fs.writeFileSync(this.jsonVaultPath, JSON.stringify(this.inMemoryFallback, null, 2), 'utf8');
      this.lastSyncAt = new Date().toISOString();
    } catch (err) {
      logger.error('Failed to persist incidents.json vault', err);
    }
  }

  private tokenize(text: string): Set<string> {
    return new Set(
      text
        .toLowerCase()
        .split(/[^a-z0-9_.-]+/)
        .filter((t) => t.length >= 2)
    );
  }

  private inMemoryCosineSearch(queryVector: number[], limit: number) {
    const scored = this.inMemoryFallback
      .filter((inc) => inc.vector && inc.vector.length === queryVector.length)
      .map((inc) => {
        const score = this.cosineSimilarity(queryVector, inc.vector!);
        return { incident: inc, score: Number(score.toFixed(4)) };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
    return scored;
  }

  private cosineSimilarity(vecA: number[], vecB: number[]): number {
    let dot = 0;
    let normA = 0;
    let normB = 0;
    for (let i = 0; i < vecA.length; i++) {
      dot += vecA[i] * vecB[i];
      normA += vecA[i] * vecA[i];
      normB += vecB[i] * vecB[i];
    }
    const denom = Math.sqrt(normA) * Math.sqrt(normB);
    return denom === 0 ? 0 : dot / denom;
  }
}
