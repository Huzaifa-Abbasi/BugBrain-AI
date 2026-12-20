import http from 'http';
import { logger } from './logger';

export interface HealthStatus {
  online: boolean;
  version?: string;
  models?: string[];
  latencyMs?: number;
  message: string;
}

export async function checkOllamaHealth(ollamaUrl: string): Promise<HealthStatus> {
  const start = Date.now();
  return new Promise((resolve) => {
    try {
      const url = new URL(ollamaUrl);
      const req = http.request(
        {
          hostname: url.hostname,
          port: url.port || 11434,
          path: '/api/tags',
          method: 'GET',
          timeout: 2500,
        },
        (res) => {
          let body = '';
          res.on('data', (chunk) => (body += chunk));
          res.on('end', () => {
            if (res.statusCode === 200) {
              try {
                const parsed = JSON.parse(body);
                const models = Array.isArray(parsed.models)
                  ? parsed.models.map((m: { name: string }) => m.name)
                  : [];
                resolve({
                  online: true,
                  models,
                  latencyMs: Date.now() - start,
                  message: 'Ollama is running locally',
                });
              } catch {
                resolve({
                  online: true,
                  latencyMs: Date.now() - start,
                  message: 'Ollama responded (parsing issue)',
                });
              }
            } else {
              resolve({
                online: false,
                message: `Ollama returned status ${res.statusCode}`,
              });
            }
          });
        }
      );

      req.on('error', (err) => {
        logger.warn('Ollama health check connection failed:', err.message);
        resolve({
          online: false,
          message: `Cannot connect to Ollama at ${ollamaUrl}. Ensure Ollama is running.`,
        });
      });

      req.on('timeout', () => {
        req.destroy();
        resolve({
          online: false,
          message: `Ollama connection timed out at ${ollamaUrl}`,
        });
      });

      req.end();
    } catch (e) {
      resolve({
        online: false,
        message: `Invalid Ollama URL: ${ollamaUrl}`,
      });
    }
  });
}
