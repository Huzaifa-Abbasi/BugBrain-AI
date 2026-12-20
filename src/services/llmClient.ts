import http from 'http';
import { logger } from '../utils/logger';

export interface GenerateOptions {
  prompt: string;
  systemPrompt?: string;
  temperature?: number;
  numCtx?: number;
  onToken?: (token: string) => void;
}

export class LlmClient {
  constructor(private ollamaUrl: string, private modelName: string) {}

  public async generateStreaming(options: GenerateOptions): Promise<string> {
    return new Promise((resolve, reject) => {
      try {
        const url = new URL(this.ollamaUrl);
        const payload = JSON.stringify({
          model: this.modelName,
          prompt: options.prompt,
          system: options.systemPrompt || '',
          stream: true,
          options: {
            temperature: options.temperature ?? 0.15,
            num_ctx: options.numCtx ?? 8192,
            top_p: 0.9,
          },
        });

        const req = http.request(
          {
            hostname: url.hostname,
            port: url.port || 11434,
            path: '/api/generate',
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Content-Length': Buffer.byteLength(payload),
            },
          },
          (res) => {
            if (res.statusCode !== 200) {
              let errBody = '';
              res.on('data', (c) => (errBody += c));
              res.on('end', () => {
                reject(new Error(`Ollama generate returned status ${res.statusCode}: ${errBody}`));
              });
              return;
            }

            let fullText = '';
            let buffer = '';

            res.on('data', (chunk: Buffer) => {
              buffer += chunk.toString('utf8');
              const lines = buffer.split('\n');
              // Keep the last partial line in the buffer
              buffer = lines.pop() || '';

              for (const line of lines) {
                const trimmed = line.trim();
                if (!trimmed) continue;
                try {
                  const parsed = JSON.parse(trimmed);
                  if (parsed.response) {
                    fullText += parsed.response;
                    if (options.onToken) {
                      options.onToken(parsed.response);
                    }
                  }
                  if (parsed.done) {
                    // Completed
                  }
                } catch {
                  // Ignore partial JSON parse errors
                }
              }
            });

            res.on('end', () => {
              if (buffer.trim()) {
                try {
                  const parsed = JSON.parse(buffer.trim());
                  if (parsed.response) {
                    fullText += parsed.response;
                    if (options.onToken) {
                      options.onToken(parsed.response);
                    }
                  }
                } catch {
                  // ignore
                }
              }
              resolve(fullText);
            });
          }
        );

        req.on('error', (err) => {
          logger.error('LlmClient stream error', err);
          reject(new Error(`Ollama connection error: ${err.message}`));
        });

        req.write(payload);
        req.end();
      } catch (err) {
        reject(err);
      }
    });
  }
}
