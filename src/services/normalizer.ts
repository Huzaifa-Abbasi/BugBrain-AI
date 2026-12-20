import crypto from 'crypto';

export interface NormalizationResult {
  raw: string;
  normalized: string;
  fingerprint: string;
}

export class Normalizer {
  // Regex masks for dynamic telemetry noise
  private static readonly TIMESTAMP_REGEX =
    /\b\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?\b/g;

  private static readonly UNIX_TIMESTAMP_REGEX = /\b(?:1[5-7]\d{8}(?:\.\d+)?)\b/g;

  private static readonly HEX_ADDR_REGEX = /\b0x[0-9a-fA-F]{6,16}\b/g;

  private static readonly UUID_REGEX =
    /\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b/g;

  private static readonly IP_REGEX = /\b(?:\d{1,3}\.){3}\d{1,3}(?::\d{1,5})?\b/g;

  private static readonly LOCAL_FILE_LINE_REGEX = /(:\d+)(:\d+)?(?=[\s)\]]|$)/g;

  /**
   * Cleans a raw crash log or stack trace into a deterministic canonical structure
   */
  public static normalize(raw: string): NormalizationResult {
    if (!raw) {
      return { raw: '', normalized: '', fingerprint: '' };
    }

    let cleaned = raw;

    // 1. Mask timestamps
    cleaned = cleaned.replace(this.TIMESTAMP_REGEX, '<TIMESTAMP>');
    cleaned = cleaned.replace(this.UNIX_TIMESTAMP_REGEX, '<TIMESTAMP>');

    // 2. Mask memory addresses
    cleaned = cleaned.replace(this.HEX_ADDR_REGEX, '<HEX_ADDR>');

    // 3. Mask UUIDs
    cleaned = cleaned.replace(this.UUID_REGEX, '<UUID>');

    // 4. Mask IPv4 addresses
    cleaned = cleaned.replace(this.IP_REGEX, '<IP_ADDR>');

    // 5. Mask file line numbers to match identical error mechanisms across minor line edits
    cleaned = cleaned.replace(this.LOCAL_FILE_LINE_REGEX, ':<LINE>');

    // 6. Normalize whitespace & tabs
    cleaned = cleaned
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .join('\n');

    // 7. Calculate deterministic SHA-256 fingerprint
    const fingerprint = crypto.createHash('sha256').update(cleaned, 'utf8').digest('hex');

    return {
      raw,
      normalized: cleaned,
      fingerprint,
    };
  }
}
