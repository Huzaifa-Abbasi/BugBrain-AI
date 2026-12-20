import assert from 'assert';
import { Normalizer } from '../services/normalizer';

describe('Normalizer Service', () => {
  it('should mask ISO timestamps, hex addresses, and UUIDs', () => {
    const raw = `
      Error at 2024-03-15T10:20:30.123Z pointer: 0x7fff5fbff820
      session_id=550e8400-e29b-41d4-a716-446655440000
      connecting to 192.168.1.1:5432
      at server.ts:42:15
    `;

    const res = Normalizer.normalize(raw);

    assert.ok(res.normalized.includes('<TIMESTAMP>'), 'Timestamp not masked');
    assert.ok(res.normalized.includes('<HEX_ADDR>'), 'Hex address not masked');
    assert.ok(res.normalized.includes('<UUID>'), 'UUID not masked');
    assert.ok(res.normalized.includes('<IP_ADDR>'), 'IP not masked');
    assert.ok(res.normalized.includes(':<LINE>'), 'Line number not normalized');
    assert.ok(res.fingerprint.length === 64, 'SHA-256 fingerprint should be 64 characters');
  });

  it('should produce identical fingerprints for identical errors with different dynamic timestamps', () => {
    const run1 = 'NullPointerException at 2024-01-01T00:00:00Z memory 0x1234abcd at app.py:10';
    const run2 = 'NullPointerException at 2024-11-25T14:30:22Z memory 0x5678efff at app.py:10';

    const res1 = Normalizer.normalize(run1);
    const res2 = Normalizer.normalize(run2);

    assert.strictEqual(
      res1.fingerprint,
      res2.fingerprint,
      'Fingerprints must match across different timestamps and addresses'
    );
  });
});
