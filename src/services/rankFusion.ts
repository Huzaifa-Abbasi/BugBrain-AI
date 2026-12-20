import { IncidentRecord, HybridSearchResult } from '../storage/schema';

/**
 * Implements Reciprocal Rank Fusion (RRF)
 * Formula: RRF_score(d) = sum_{r in R} (1 / (k + rank_r(d)))
 * k = 60 by standard convention
 */
export class RankFusion {
  public static fuse(
    vectorResults: Array<{ incident: IncidentRecord; score: number }>,
    exactMatches: Array<{ incident: IncidentRecord; score: number }>,
    k: number = 60,
    topK: number = 5
  ): HybridSearchResult[] {
    const scoreMap = new Map<
      string,
      {
        incident: IncidentRecord;
        fusedScore: number;
        matchType: 'exact_fingerprint' | 'dense_semantic' | 'fused_rrf';
      }
    >();

    // 1. Process exact fingerprint hits (boosted rank = 1)
    exactMatches.forEach((item, index) => {
      const rank = index + 1;
      const rrfContribution = 1 / (k + rank);
      const existing = scoreMap.get(item.incident.id);
      if (existing) {
        existing.fusedScore += rrfContribution * 2.0; // Higher weight for deterministic signature match
        existing.matchType = 'fused_rrf';
      } else {
        scoreMap.set(item.incident.id, {
          incident: item.incident,
          fusedScore: rrfContribution * 2.0,
          matchType: 'exact_fingerprint',
        });
      }
    });

    // 2. Process dense semantic vector matches
    vectorResults.forEach((item, index) => {
      const rank = index + 1;
      const rrfContribution = 1 / (k + rank);
      const existing = scoreMap.get(item.incident.id);
      if (existing) {
        existing.fusedScore += rrfContribution;
        existing.matchType = 'fused_rrf';
      } else {
        scoreMap.set(item.incident.id, {
          incident: item.incident,
          fusedScore: rrfContribution,
          matchType: 'dense_semantic',
        });
      }
    });

    // Sort descending by fused score
    const sorted = Array.from(scoreMap.values())
      .sort((a, b) => b.fusedScore - a.fusedScore)
      .slice(0, topK)
      .map((item, idx) => ({
        incident: item.incident,
        score: Number(item.fusedScore.toFixed(4)),
        matchType: item.matchType,
        rank: idx + 1,
      }));

    return sorted;
  }
}
