export interface IncidentRecord {
  id: string;
  source: 'gitlab' | 'cloudflare' | 'postmortem-db' | 'custom';
  title: string;
  severity?: 'P1' | 'P2' | 'P3' | 'P4';
  timestamp?: string;
  symptoms: string;
  stack_trace_raw?: string;
  stack_trace_normalized?: string;
  fingerprint_sha256?: string;
  root_cause: string;
  remediation: string;
  patch_diff?: string;
  source_url: string;
  tags?: string[];
  vector?: number[];
}

export interface FingerprintRecord {
  id: string;
  sha256: string;
  incident_id: string;
  source: string;
  title: string;
  created_at: string;
}

export interface HybridSearchResult {
  incident: IncidentRecord;
  score: number;
  matchType: 'exact_fingerprint' | 'dense_semantic' | 'fused_rrf';
  rank?: number;
}

export interface RCAResponse {
  confidence: 'high' | 'medium' | 'low';
  confidenceScore: number;
  root_cause: string;
  explanation: string;
  matched_incidents: Array<{
    id: string;
    title: string;
    url: string;
    similarity: number;
    source: string;
  }>;
  suggested_fix?: {
    description: string;
    diff?: string;
    file_target?: string;
  };
}

export interface CapturedContext {
  rawError: string;
  normalizedError: string;
  fingerprint: string;
  languageId?: string;
  fileName?: string;
  workspacePath?: string;
}
