import http from 'http';
import { logger } from '../utils/logger';

export class EmbeddingClient {
  constructor(private ollamaUrl: string, private modelName: string) {}

  public async getEmbedding(text: string): Promise<number[]> {
    return new Promise((resolve, reject) => {
      try {
        const url = new URL(this.ollamaUrl);
        const payload = JSON.stringify({
          model: this.modelName,
          input: text,
        });

        const req = http.request(
          {
            hostname: url.hostname,
            port: url.port || 11434,
            path: '/api/embed',
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Content-Length': Buffer.byteLength(payload),
            },
            timeout: 10000,
          },
          (res) => {
            let body = '';
            res.on('data', (chunk) => (body += chunk));
            res.on('end', () => {
              if (res.statusCode === 200) {
                try {
                  const data = JSON.parse(body);
                  if (data.embeddings && data.embeddings.length > 0) {
                    resolve(data.embeddings[0]);
                  } else {
                    reject(new Error('No embedding returned from Ollama'));
                  }
                } catch (err) {
                  reject(new Error(`Failed to parse Ollama embedding response: ${err}`));
                }
              } else {
                reject(new Error(`Ollama embed returned HTTP status ${res.statusCode}: ${body}`));
              }
            });
          }
        );

        req.on('error', (err) => {
          logger.error('EmbeddingClient connection error', err);
          reject(new Error(`Could not connect to Ollama embed service at ${this.ollamaUrl}: ${err.message}`));
        });

        req.on('timeout', () => {
          req.destroy();
          reject(new Error('EmbeddingClient request timed out'));
        });

        req.write(payload);
        req.end();
      } catch (err) {
        reject(err);
      }
    });
  }
}
