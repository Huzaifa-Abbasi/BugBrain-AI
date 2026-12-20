import * as vscode from 'vscode';
import path from 'path';
import { analyzeErrorCommand } from './commands/analyzeError';
import { analyzeTerminalCommand } from './commands/analyzeTerminal';
import { openSidebarCommand } from './commands/openSidebar';
import { LanceVectorStore } from './storage/lanceStore';
import { SqliteFingerprintStore } from './storage/sqliteStore';
import { EmbeddingClient } from './services/embeddingClient';
import { HybridRetriever } from './services/retriever';
import { SidebarProvider } from './webview/SidebarProvider';
import { checkOllamaHealth } from './utils/health';
import { getConfig } from './utils/config';
import { IncidentRecord } from './storage/schema';
import { logger } from './utils/logger';

let sqliteStore: SqliteFingerprintStore | null = null;

const SEED_INCIDENTS: IncidentRecord[] = [
  {
    id: 'GL-2847',
    source: 'gitlab',
    title: 'ConnectionPoolExhausted',
    severity: 'P1',
    timestamp: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
    symptoms: 'ConnectionPoolExhausted: max_size=10 exceeded at db/pool.py:142',
    root_cause:
      'Default max_size=10 saturates under async worker bursts in db/pool.py:142, stalling acquire calls past timeout.',
    remediation: 'Increase pool size to 50, set connect timeout to 30s, and add retry=3.',
    patch_diff: `--- a/db/pool.py
+++ b/db/pool.py
@@ -142,1 +142,3 @@
-pool = 10
+pool = 50
+timeout = 30
+retry = 3`,
    source_url: 'https://gitlab.com/gitlab-com/gl-infra/production/-/issues/2847',
    tags: ['Patched', 'Python', 'Postgres'],
  },
  {
    id: 'CF-1203',
    source: 'cloudflare',
    title: 'UpstreamConnTimeout',
    severity: 'P2',
    timestamp: new Date(Date.now() - 24 * 3600 * 1000).toISOString(),
    symptoms: 'UpstreamConnTimeout: dial tcp 10.0.4.12:443: i/o timeout at edge/proxy.go:88',
    root_cause:
      'Keep-alive idle socket closed before upstream TLS handshake completed; fixed with dialer retry backoff.',
    remediation: 'Configure TLS handshake timeout and exponential dialer retry backoff in edge/proxy.go.',
    patch_diff: `--- a/edge/proxy.go
+++ b/edge/proxy.go
@@ -88,1 +88,2 @@
-DialTimeout: 2 * time.Second,
+DialTimeout: 5 * time.Second,
+TLSHandshakeTimeout: 5 * time.Second,`,
    source_url: 'https://blog.cloudflare.com/incident-1203',
    tags: ['Resolved', 'Go', 'Networking'],
  },
  {
    id: 'PM-0421',
    source: 'postmortem-db',
    title: 'PostgresDeadlockDetected',
    severity: 'P2',
    timestamp: new Date(Date.now() - 3 * 24 * 3600 * 1000).toISOString(),
    symptoms: 'PostgresDeadlockDetected: deadlock detected on relation ledger_entries at tx/ledger.sql:51',
    root_cause:
      'Concurrent batch updates acquired row locks in inverse account_id order; resolved by deterministic ORDER BY.',
    remediation: 'Sort target account_id rows deterministically before issuing UPDATE locks.',
    patch_diff: `--- a/tx/ledger.sql
+++ b/tx/ledger.sql
@@ -51,1 +51,2 @@
-WHERE batch_id = $1;
+WHERE batch_id = $1
+ORDER BY account_id ASC;`,
    source_url: 'https://postmortemdb.local/incidents/PM-0421',
    tags: ['Archived', 'SQL', 'Postgres'],
  },
  {
    id: 'RD-0912',
    source: 'gitlab',
    title: 'RedisOOMCommandRejected',
    severity: 'P1',
    timestamp: new Date(Date.now() - 6 * 24 * 3600 * 1000).toISOString(),
    symptoms: 'RedisOOMCommandRejected: OOM command not allowed when used memory > maxmemory at cache/session.ts:29',
    root_cause:
      'Missing TTL on ephemeral session keys saturated maxmemory; added 3600s EXPIRE and allkeys-lru eviction.',
    remediation: 'Set explicit EX 3600 TTL on session writes and enable allkeys-lru eviction.',
    patch_diff: `--- a/cache/session.ts
+++ b/cache/session.ts
@@ -29,1 +29,1 @@
-await redis.set(key, payload);
+await redis.set(key, payload, 'EX', 3600);`,
    source_url: 'https://gitlab.com/gitlab-com/gl-infra/production/-/issues/912',
    tags: ['Patched', 'TypeScript', 'Redis'],
  },
  {
    id: 'K8-3310',
    source: 'postmortem-db',
    title: 'CrashLoopBackOff (137)',
    severity: 'P2',
    timestamp: new Date(Date.now() - 14 * 24 * 3600 * 1000).toISOString(),
    symptoms: 'CrashLoopBackOff: exit code 137 OOMKilled at deploy/worker.yaml:19',
    root_cause:
      'Container OOMKilled at 512Mi ceiling during PDF ingestion; raised memory limit to 1Gi with streaming parser.',
    remediation: 'Increase container memory limit to 1Gi and switch ingestion to streaming parser.',
    patch_diff: `--- a/deploy/worker.yaml
+++ b/deploy/worker.yaml
@@ -19,1 +19,1 @@
-memory: "512Mi"
+memory: "1Gi"`,
    source_url: 'https://postmortemdb.local/incidents/K8-3310',
    tags: ['Resolved', 'Kubernetes', 'OOM'],
  },
];

export async function activate(context: vscode.ExtensionContext) {
  logger.info('BugBrain AI extension activating...');

  const config = getConfig();
  const storageDir =
    config.storagePath || path.join(context.globalStorageUri.fsPath, 'bugbrain-storage');

  // Initialize storage layer
  sqliteStore = new SqliteFingerprintStore(storageDir);
  const lanceStore = new LanceVectorStore(storageDir);
  await lanceStore.connect();

  const embeddingClient = new EmbeddingClient(config.ollamaUrl, config.embeddingModel);
  const retriever = new HybridRetriever(lanceStore, sqliteStore, embeddingClient);

  // Pre-seed representative incidents on first run if vault is empty
  if (lanceStore.getAllIncidents().length === 0) {
    retriever.importIncidents(SEED_INCIDENTS);
  }

  // Initialize Webview Sidebar Provider
  const sidebarProvider = new SidebarProvider(context.extensionUri, retriever);
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider('bugbrain.sidebarView', sidebarProvider, {
      webviewOptions: { retainContextWhenHidden: true },
    })
  );

  // Register commands
  context.subscriptions.push(
    vscode.commands.registerCommand('bugbrain.analyzeError', () =>
      analyzeErrorCommand(retriever, sidebarProvider)
    ),
    vscode.commands.registerCommand('bugbrain.analyzeTerminal', () =>
      analyzeTerminalCommand(retriever, sidebarProvider)
    ),
    vscode.commands.registerCommand('bugbrain.openSidebar', () =>
      openSidebarCommand(sidebarProvider)
    ),
    vscode.commands.registerCommand('bugbrain.clearHistory', () => {
      sidebarProvider.postMessage({ type: 'clear-history' });
      vscode.window.showInformationMessage('BugBrain: History cleared.');
    })
  );

  // Background health check for Ollama daemon
  checkOllamaHealth(config.ollamaUrl).then((status) => {
    sidebarProvider.postMessage({ type: 'ollama-status', data: status });
    if (status.online) {
      logger.info(`Ollama is ready (${config.ollamaUrl}). Models: ${status.models?.join(', ')}`);
    } else {
      logger.warn(`Ollama check: ${status.message}`);
      vscode.window
        .showWarningMessage(
          'BugBrain AI: Local Ollama daemon not detected. Run "ollama serve" for local AI inference.',
          'Open Setup Guide'
        )
        .then((choice) => {
          if (choice === 'Open Setup Guide') {
            vscode.env.openExternal(
              vscode.Uri.parse('https://github.com/ollama/ollama#readme')
            );
          }
        });
    }
  });

  logger.info('BugBrain AI activated successfully.');
}

export function deactivate() {
  if (sqliteStore) {
    sqliteStore.close();
  }
}
