import http from 'http';
import { logger } from './logger';

/** Return OS‑specific CLI hints for instantly verifying Ollama reachability. */
function ollamaCLIHints(): string {
  // Windows‑flavoured; add *nix flavours if desired.
  return [
    'PowerShell:   Test-NetConnection -ComputerName 127.0.0.1 -Port 11434',
    'PowerShell:   ollama list',
    'CMD / PowerShell Core:   curl --connect-timeout 2 http://127.0.0.1:11434/api/tags',
  ]
    .map((c) => `> ${c}`)
    .join('\n');
}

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
                const hints = process.platform === 'win32' ? ollamaCLIHints() : '';
                resolve({
                  online: true,
                  models,
                  latencyMs: Date.now() - start,
                  message: 'Ollama is running locally' + (hints ? `\n${hints}` : ''),
                });
              } catch {
                const hints = process.platform === 'win32' ? ollamaCLIHints() : '';
                resolve({
                  online: true,
                  latencyMs: Date.now() - start,
                  message: 'Ollama responded (parsing issue)' + (hints ? `\n${hints}` : ''),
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
        const hints = process.platform === 'win32' ? ollamaCLIHints() : '';
        resolve({
          online: false,
          message: `Cannot connect to Ollama at ${ollamaUrl}. Ensure Ollama is running.${hints ? `\n${hints}` : ''}`,
        });
      });

      req.on('timeout', () => {
        req.destroy();
        const hints = process.platform === 'win32' ? ollamaCLIHints() : '';
        resolve({
          online: false,
          message: `Ollama connection timed out at ${ollamaUrl}${hints ? `\n${hints}` : ''}`,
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
