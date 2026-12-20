import assert from 'assert';
import { RankFusion } from '../services/rankFusion';
import { IncidentRecord } from '../storage/schema';

describe('RankFusion (RRF)', () => {
  const dummyIncident = (id: string, title: string): IncidentRecord => ({
    id,
    title,
    source: 'gitlab',
    symptoms: 'dummy error',
    root_cause: 'dummy cause',
    remediation: 'dummy fix',
    source_url: 'https://example.com',
  });

  it('should prioritize exact fingerprint match at the top', () => {
    const exact = [{ incident: dummyIncident('INC-EXACT', 'Exact Crash Hit'), score: 1.0 }];
    const vector = [
      { incident: dummyIncident('INC-VEC-1', 'Similar Outage 1'), score: 0.95 },
      { incident: dummyIncident('INC-VEC-2', 'Similar Outage 2'), score: 0.88 },
    ];

    const fused = RankFusion.fuse(vector, exact, 60, 5);

    assert.ok(fused.length >= 2);
    assert.strictEqual(fused[0].incident.id, 'INC-EXACT', 'Exact fingerprint should rank first');
    assert.strictEqual(fused[0].matchType, 'exact_fingerprint');
  });

  it('should boost documents appearing in both ranking lists', () => {
    const sharedInc = dummyIncident('INC-SHARED', 'Present in both');
    const exact = [{ incident: sharedInc, score: 1.0 }];
    const vector = [
      { incident: dummyIncident('INC-OTHER', 'Other Outage'), score: 0.99 },
      { incident: sharedInc, score: 0.98 },
    ];

    const fused = RankFusion.fuse(vector, exact, 60, 5);

    assert.strictEqual(fused[0].incident.id, 'INC-SHARED', 'Shared item should get highest fused score');
    assert.strictEqual(fused[0].matchType, 'fused_rrf');
  });
});
