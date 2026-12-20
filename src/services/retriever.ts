import { LanceVectorStore, VaultStats } from '../storage/lanceStore';
import { SqliteFingerprintStore } from '../storage/sqliteStore';
import { EmbeddingClient } from './embeddingClient';
import { RankFusion } from './rankFusion';
import { CapturedContext, HybridSearchResult, IncidentRecord } from '../storage/schema';
import { Normalizer } from './normalizer';
import { logger } from '../utils/logger';

export class HybridRetriever {
  constructor(
    private lanceStore: LanceVectorStore,
    private sqliteStore: SqliteFingerprintStore,
    private embeddingClient: EmbeddingClient
  ) {}

  public async retrieve(
    context: CapturedContext,
    topK: number = 5
  ): Promise<HybridSearchResult[]> {
    logger.info(`Initiating hybrid retrieval for fingerprint: ${context.fingerprint.slice(0, 10)}...`);

    // 1. Deterministic exact hash match
    const exactMatches: Array<{ incident: IncidentRecord; score: number }> = [];
    try {
      const hit = this.sqliteStore.findByHash(context.fingerprint);
      if (hit) {
        const stored = this.lanceStore.getAllIncidents().find((i) => i.id === hit.incident_id);
        exactMatches.push({
          incident: stored || {
            id: hit.incident_id,
            source: hit.source as IncidentRecord['source'],
            title: hit.title || 'Exact Error Match',
            symptoms: context.rawError,
            root_cause: 'Deterministic crash signature previously identified and cataloged.',
            remediation: 'Inspect matching incident resolution patch.',
            source_url: `local://fingerprint/${hit.sha256}`,
          },
          score: 1.0,
        });
        logger.info(`Exact fingerprint hit identified: ${hit.incident_id}`);
      }
    } catch (err) {
      logger.warn('Fingerprint lookup warning:', err);
    }

    // 2. Dense semantic vector retrieval
    const vectorMatches: Array<{ incident: IncidentRecord; score: number }> = [];
    try {
      const queryVector = await this.embeddingClient.getEmbedding(context.normalizedError);
      const results = await this.lanceStore.searchVector(queryVector, topK * 2);
      vectorMatches.push(...results);
    } catch (err) {
      logger.warn('Vector embedding retrieval warning (Ollama embed might be unavailable):', err);
    }

    // 3. Lexical fallback / augmentation if vector results are empty or sparse
    if (vectorMatches.length === 0) {
      const lexicalResults = this.lanceStore.searchLexical(context.normalizedError, topK * 2);
      vectorMatches.push(...lexicalResults);
    }

    // 4. Fuse results using Reciprocal Rank Fusion
    const fused = RankFusion.fuse(vectorMatches, exactMatches, 60, topK);
    return fused;
  }

  public getAllIncidents(): IncidentRecord[] {
    return this.lanceStore.getAllIncidents();
  }

  public getVaultStats(): VaultStats {
    return this.lanceStore.getVaultStats();
  }

  public importIncidents(records: IncidentRecord[]): number {
    for (const rec of records) {
      if (rec.symptoms && !rec.fingerprint_sha256) {
        const norm = Normalizer.normalize(rec.symptoms);
        rec.fingerprint_sha256 = norm.fingerprint;
        rec.stack_trace_normalized = norm.normalized;
      }
      if (rec.fingerprint_sha256) {
        this.sqliteStore.insert({
          id: rec.id,
          sha256: rec.fingerprint_sha256,
          incident_id: rec.id,
          source: rec.source,
          title: rec.title,
          created_at: rec.timestamp || new Date().toISOString(),
        });
      }
    }
    return this.lanceStore.importIncidents(records);
  }

  public async reindexVault(ollamaUrl?: string, embeddingModel?: string): Promise<{ indexed: number; embedded: number }> {
    const client =
      ollamaUrl && embeddingModel
        ? new EmbeddingClient(ollamaUrl, embeddingModel)
        : this.embeddingClient;

    const incidents = this.lanceStore.getAllIncidents();
    let embedded = 0;

    for (const inc of incidents) {
      const textToEmbed = `${inc.title}\n${inc.symptoms}\n${inc.root_cause}`;
      if (!inc.fingerprint_sha256 && inc.symptoms) {
        const norm = Normalizer.normalize(inc.symptoms);
        inc.fingerprint_sha256 = norm.fingerprint;
        inc.stack_trace_normalized = norm.normalized;
      }
      if (inc.fingerprint_sha256) {
        this.sqliteStore.insert({
          id: inc.id,
          sha256: inc.fingerprint_sha256,
          incident_id: inc.id,
          source: inc.source,
          title: inc.title,
          created_at: inc.timestamp || new Date().toISOString(),
        });
      }
      try {
        const vec = await client.getEmbedding(textToEmbed);
        inc.vector = vec;
        embedded += 1;
      } catch {
        // Keep existing vector or lexical-only if embedder is offline
      }
    }

    this.lanceStore.persistVault();
    return { indexed: incidents.length, embedded };
  }

  public purgeAll(): void {
    this.sqliteStore.clear();
    this.lanceStore.clearVault();
  }
}
