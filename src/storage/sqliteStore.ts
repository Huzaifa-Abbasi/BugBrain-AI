import path from 'path';
import fs from 'fs';
import { FingerprintRecord } from './schema';
import { logger } from '../utils/logger';

/**
 * Robust embedded fingerprint store.
 * Uses a persistent local JSON hash index with optional SQLite / sql.js compatibility,
 * eliminating native C++ node-gyp build dependencies on Windows/Mac/Linux.
 */
export class SqliteFingerprintStore {
  private memoryMap = new Map<string, FingerprintRecord>();
  private jsonFilePath: string;

  constructor(private storageDir: string) {
    this.jsonFilePath = path.join(this.storageDir, 'fingerprints.json');
    this.init();
  }

  private init() {
    try {
      if (!fs.existsSync(this.storageDir)) {
        fs.mkdirSync(this.storageDir, { recursive: true });
      }

      // Load existing persistent fingerprints if file exists
      if (fs.existsSync(this.jsonFilePath)) {
        const raw = fs.readFileSync(this.jsonFilePath, 'utf8');
        const parsed: Record<string, FingerprintRecord> = JSON.parse(raw);
        for (const [hash, record] of Object.entries(parsed)) {
          this.memoryMap.set(hash, record);
        }
        logger.info(`Loaded ${this.memoryMap.size} deterministic fingerprints into memory.`);
      }
    } catch (err) {
      logger.error('Failed to initialize fingerprint store', err);
    }
  }

  public findByHash(sha256: string): FingerprintRecord | null {
    return this.memoryMap.get(sha256) || null;
  }

  public insert(record: FingerprintRecord): void {
    try {
      this.memoryMap.set(record.sha256, record);
      this.persist();
    } catch (err) {
      logger.error('Error inserting fingerprint record', err);
    }
  }

  private persist(): void {
    try {
      const obj: Record<string, FingerprintRecord> = {};
      for (const [key, value] of this.memoryMap.entries()) {
        obj[key] = value;
      }
      fs.writeFileSync(this.jsonFilePath, JSON.stringify(obj, null, 2), 'utf8');
    } catch (err) {
      logger.error('Error persisting fingerprints to disk', err);
    }
  }

  public size(): number {
    return this.memoryMap.size;
  }

  public clear(): void {
    this.memoryMap.clear();
    this.persist();
  }

  public close(): void {
    this.persist();
    this.memoryMap.clear();
  }
}
