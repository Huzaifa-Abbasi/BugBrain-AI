import * as vscode from 'vscode';
import fs from 'fs';
import { HybridRetriever } from '../services/retriever';
import { PatchGenerator } from '../services/patchGenerator';
import { ErrorCaptureService } from '../services/errorCapture';
import { ContextAssembler } from '../services/contextAssembler';
import { LlmClient } from '../services/llmClient';
import { BugBrainConfig, getConfig, isLoopbackUrl, updateConfig } from '../utils/config';
import { checkOllamaHealth } from '../utils/health';
import { IncidentRecord } from '../storage/schema';
import { logger } from '../utils/logger';

export class SidebarProvider implements vscode.WebviewViewProvider {
  private view?: vscode.WebviewView;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly retriever: HybridRetriever
  ) {}

  public resolveWebviewView(
    webviewView: vscode.WebviewView,
    _context: vscode.WebviewViewResolveContext,
    _token: vscode.CancellationToken
  ) {
    this.view = webviewView;

    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [this.extensionUri],
    };

    webviewView.webview.html = this.getHtmlForWebview(webviewView.webview);

    webviewView.webview.onDidReceiveMessage(async (data) => {
      switch (data.type) {
        case 'init-state': {
          await this.sendInitialState();
          break;
        }
        case 'capture-selection': {
          const captured = ErrorCaptureService.captureFromActiveEditor();
          if (!captured) {
            vscode.window.showWarningMessage(
              'BugBrain: Highlight an error or place cursor on a diagnostic line in the editor first.'
            );
            return;
          }
          this.postMessage({
            type: 'captured-selection',
            data: {
              rawError: captured.rawError,
              fingerprint: captured.fingerprint,
              languageId: captured.languageId || 'text',
              fileName: captured.fileName || '',
            },
          });
          break;
        }
        case 'trigger-analysis': {
          const rawText = (data.text || '').trim();
          if (!rawText) {
            return;
          }
          await this.runAnalysisForText(rawText, data.languageId, data.fileName);
          break;
        }
        case 'apply-patch': {
          const diff = data.diff;
          if (diff) {
            const applied = await PatchGenerator.applyToActiveEditor(diff);
            if (applied) {
              this.postMessage({ type: 'patch-applied' });
            }
          }
          break;
        }
        case 'export-report': {
          const content = data.markdown || '';
          if (content) {
            const doc = await vscode.workspace.openTextDocument({
              language: 'markdown',
              content,
            });
            await vscode.window.showTextDocument(doc, { preview: false });
          }
          break;
        }
        case 'copy-to-clipboard': {
          if (data.text) {
            await vscode.env.clipboard.writeText(data.text);
            vscode.window.showInformationMessage('BugBrain: Copied to clipboard.');
          }
          break;
        }
        case 'get-vault': {
          this.sendVaultData();
          break;
        }
        case 'reindex-vault': {
          const config = getConfig();
          const result = await this.retriever.reindexVault(config.ollamaUrl, config.embeddingModel);
          this.sendVaultData();
          this.postMessage({ type: 'reindex-complete', data: result });
          break;
        }
        case 'import-bundle': {
          await this.handleImportBundle();
          break;
        }
        case 'ping-ollama': {
          const targetUrl = data.ollamaUrl || getConfig().ollamaUrl;
          const status = await checkOllamaHealth(targetUrl);
          this.postMessage({ type: 'ollama-status', data: status });
          break;
        }
        case 'save-config': {
          await this.handleSaveConfig(data.config);
          break;
        }
        case 'reset-config': {
          await updateConfig({
            ollamaUrl: 'http://127.0.0.1:11434',
            generativeModel: 'qwen2.5-coder:1.5b',
            embeddingModel: 'nomic-embed-text',
            contextWindow: 8192,
            retrievalTopK: 3,
            minSimilarity: 0.55,
            temperature: 0.15,
            strictOfflineMode: true,
            autoScrubPii: true,
            localAuditLogOnly: false,
          });
          const cfg = getConfig();
          const status = await checkOllamaHealth(cfg.ollamaUrl);
          this.postMessage({ type: 'config-data', data: cfg });
          this.postMessage({ type: 'ollama-status', data: status });
          this.postMessage({ type: 'config-saved' });
          break;
        }
        case 'purge-cache': {
          const confirm = await vscode.window.showWarningMessage(
            'Purge all locally cached incidents and fingerprints?',
            { modal: true },
            'Purge Cache'
          );
          if (confirm === 'Purge Cache') {
            this.retriever.purgeAll();
            this.sendVaultData();
            vscode.window.showInformationMessage('BugBrain: Local cache purged.');
          }
          break;
        }
      }
    });
  }

  public show() {
    if (this.view) {
      this.view.show?.(true);
    } else {
      vscode.commands.executeCommand('bugbrain.sidebarView.focus');
    }
  }

  public postMessage(message: Record<string, unknown>) {
    this.view?.webview.postMessage(message);
  }

  private async sendInitialState() {
    const config = getConfig();
    this.postMessage({ type: 'config-data', data: config });
    this.sendVaultData();
    const status = await checkOllamaHealth(config.ollamaUrl);
    this.postMessage({ type: 'ollama-status', data: status });
  }

  private sendVaultData() {
    const incidents = this.retriever.getAllIncidents();
    const stats = this.retriever.getVaultStats();
    this.postMessage({
      type: 'vault-data',
      data: { incidents, stats },
    });
  }

  private async handleImportBundle() {
    const uris = await vscode.window.showOpenDialog({
      canSelectMany: false,
      openLabel: 'Import Incident Bundle (JSON)',
      filters: { 'JSON Files': ['json'] },
    });
    if (!uris || uris.length === 0) {
      return;
    }

    try {
      const raw = fs.readFileSync(uris[0].fsPath, 'utf8');
      const parsed = JSON.parse(raw);
      const records: IncidentRecord[] = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.incidents)
        ? parsed.incidents
        : [];
      const added = this.retriever.importIncidents(records);
      this.sendVaultData();
      vscode.window.showInformationMessage(
        `BugBrain: Imported ${records.length} records (${added} new) into local vault.`
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      vscode.window.showErrorMessage(`BugBrain: Failed to import bundle: ${msg}`);
    }
  }

  private async handleSaveConfig(incoming: Partial<BugBrainConfig>) {
    if (!incoming) {
      return;
    }
    if (incoming.strictOfflineMode && incoming.ollamaUrl && !isLoopbackUrl(incoming.ollamaUrl)) {
      vscode.window.showErrorMessage(
        'BugBrain: Strict Offline Mode only allows loopback URLs (127.0.0.1 or localhost).'
      );
      return;
    }

    await updateConfig(incoming);
    const updated = getConfig();
    const status = await checkOllamaHealth(updated.ollamaUrl);
    this.postMessage({ type: 'config-data', data: updated });
    this.postMessage({ type: 'ollama-status', data: status });
    this.postMessage({ type: 'config-saved' });
  }

  private async runAnalysisForText(rawText: string, languageId?: string, fileName?: string) {
    const config = getConfig();
    const captured = ErrorCaptureService.captureFromText(rawText);
    if (languageId) {
      captured.languageId = languageId;
    }
    if (fileName) {
      captured.fileName = fileName;
    }

    this.postMessage({
      type: 'rca-started',
      data: {
        rawError: captured.rawError,
        normalizedError: captured.normalizedError,
        fingerprint: captured.fingerprint,
        languageId: captured.languageId || 'text',
        fileName: captured.fileName || '',
      },
    });

    try {
      if (config.strictOfflineMode && !isLoopbackUrl(config.ollamaUrl)) {
        throw new Error(`Strict Offline Mode blocked non-loopback endpoint: ${config.ollamaUrl}`);
      }

      const start = Date.now();
      const matches = await this.retriever.retrieve(captured, config.retrievalTopK);
      const retrievalLatencyMs = Date.now() - start;

      this.postMessage({
        type: 'retrieval-complete',
        data: { matches, retrievalLatencyMs },
      });

      const prompt = ContextAssembler.assemble(captured, matches, config.maxTokenBudget);
      const llm = new LlmClient(config.ollamaUrl, config.generativeModel);

      let fullOutput = '';
      await llm.generateStreaming({
        prompt: prompt.userPrompt,
        systemPrompt: prompt.systemPrompt,
        temperature: config.temperature,
        numCtx: config.contextWindow,
        onToken: (token) => {
          fullOutput += token;
          this.postMessage({
            type: 'rca-chunk',
            data: { token },
          });
        },
      });

      this.postMessage({
        type: 'rca-complete',
        data: { fullOutput, matches, retrievalLatencyMs },
      });
    } catch (err: unknown) {
      logger.error('Analysis error', err);
      const message = err instanceof Error ? err.message : 'Inference error';
      this.postMessage({
        type: 'rca-error',
        data: { message },
      });
    }
  }

  private getHtmlForWebview(webview: vscode.Webview): string {
    const styleUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'dist', 'webview', 'media', 'sidebar.css')
    );
    const scriptUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'dist', 'webview', 'media', 'sidebar.js')
    );

    const nonce = getNonce();

    return `<!DOCTYPE html>
<html lang="en" class="dark">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';" />
  <link href="${styleUri}" rel="stylesheet" />
  <title>BugBrain AI</title>
</head>
<body>
  <aside class="bb-shell" aria-label="BugBrain AI Sidebar">
    <!-- Top Header Bar -->
    <header class="bb-header">
      <div class="bb-brand">
        <button type="button" id="nav-rca-logo" class="bb-logo" title="BugBrain AI — RCA View" aria-label="RCA View">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z" />
            <path d="M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z" />
            <path d="M12 5v13" />
            <circle cx="9" cy="10" r="0.8" fill="currentColor" />
            <circle cx="15" cy="10" r="0.8" fill="currentColor" />
            <circle cx="9" cy="14" r="0.8" fill="currentColor" />
            <circle cx="15" cy="14" r="0.8" fill="currentColor" />
          </svg>
        </button>
        <span class="bb-title">BugBrain AI</span>
        <span class="bb-egress-pill" title="100% offline inference · zero network egress">
          <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
            <rect x="9.5" y="10" width="5" height="4" rx="0.8" />
            <path d="M10.5 10V8.5a1.5 1.5 0 0 1 3 0V10" />
          </svg>
          Local · Zero-Egress
        </span>
      </div>

      <div class="bb-header-actions">
        <div id="header-ollama-status" class="bb-status-dot-wrap" title="Checking local Ollama...">
          <span id="header-ollama-dot" class="bb-status-dot offline"></span>
        </div>
        <button type="button" id="nav-vault-btn" class="bb-icon-btn" aria-label="Incident History & Vault" title="Incident History & Vault">
          <svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <ellipse cx="12" cy="5" rx="9" ry="3" />
            <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5" />
            <path d="M3 12c0 1.66 4 3 9 3s9-1.34 9-3" />
          </svg>
        </button>
        <button type="button" id="nav-settings-btn" class="bb-icon-btn" aria-label="Extension Settings" title="Extension Settings">
          <svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
            <circle cx="12" cy="12" r="3" />
          </svg>
        </button>
        <button type="button" id="nav-clear-btn" class="bb-icon-btn" aria-label="Clear Current Analysis" title="Clear Current Analysis">
          <svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M3 6h18" />
            <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
            <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
          </svg>
        </button>
      </div>
    </header>

    <!-- ==================== VIEW 1: RCA SIDEBAR ==================== -->
    <main id="view-rca" class="bb-main">
      <!-- Section 1: Input Error -->
      <section class="bb-card" aria-labelledby="input-error-heading">
        <button type="button" id="input-error-toggle" class="bb-card-toggle" aria-expanded="true" aria-controls="input-error-body">
          <div class="bb-row-gap">
            <svg id="input-error-chevron" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="m6 9 6 6 6-6" />
            </svg>
            <h2 id="input-error-heading" class="bb-section-title">Input Error</h2>
          </div>
          <span id="error-source-badge" class="bb-badge-stderr">Stderr</span>
        </button>

        <div id="input-error-body" class="bb-card-body">
          <textarea
            id="error-input"
            class="bb-error-textarea code-scroll"
            rows="3"
            placeholder="Paste an error / stack trace or click Capture Selection (Ctrl+Shift+I)..."
          ></textarea>

          <div class="bb-row-between" style="flex-wrap: wrap;">
            <span id="error-meta-chip" class="bb-chip">Ready · SHA-256 —</span>
            <button type="button" id="capture-selection-btn" class="bb-chip-btn">
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M5 3a2 2 0 0 0-2 2" /><path d="M19 3a2 2 0 0 1 2 2" /><path d="M21 19a2 2 0 0 1-2 2" /><path d="M5 21a2 2 0 0 1-2-2" />
                <path d="M9 3h1" /><path d="M9 21h1" /><path d="M14 3h1" /><path d="M14 21h1" /><path d="M3 9v1" /><path d="M21 9v1" /><path d="M3 14v1" /><path d="M21 14v1" />
              </svg>
              Capture Selection (Ctrl+Shift+I)
            </button>
          </div>

          <button type="button" id="analyze-btn" class="bb-btn-primary">
            <svg width="12.5" height="12.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z" />
            </svg>
            <span id="analyze-btn-label">Analyze Error</span>
          </button>
        </div>
      </section>

      <!-- Error Alert (hidden unless inference fails) -->
      <div id="rca-error-banner" class="bb-alert-error" hidden></div>

      <!-- Section 2: Root Cause Analysis -->
      <section id="rca-section" class="bb-card bb-card-pad" aria-labelledby="rca-heading" hidden>
        <div class="bb-row-between">
          <h2 id="rca-heading" class="bb-section-title">Root Cause Analysis</h2>
          <div class="bb-row-gap">
            <span id="rca-confidence-badge" class="bb-pill-emerald tabular-nums">Analyzing</span>
            <span id="rca-latency-badge" class="bb-pill-muted tabular-nums">—</span>
          </div>
        </div>

        <div id="rca-markdown" class="bb-rca-body"></div>

        <div>
          <button type="button" id="prompt-disclosure-btn" class="bb-disclosure-btn" aria-expanded="false" aria-controls="prompt-disclosure-panel">
            <svg id="prompt-disclosure-chevron" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="m9 18 6-6-6-6" />
            </svg>
            <span>View sanitized prompt &amp; fingerprint</span>
          </button>
          <div id="prompt-disclosure-panel" class="bb-disclosure-panel" hidden></div>
        </div>
      </section>

      <!-- Section 3: Suggested Fix -->
      <section id="fix-section" class="bb-card bb-card-pad" aria-labelledby="fix-heading" hidden>
        <div class="bb-row-between">
          <div class="bb-row-gap">
            <h2 id="fix-heading" class="bb-section-title">Suggested Fix</h2>
            <span id="fix-target-file" class="mono" style="font-size:10.5px; color:var(--vscode-muted);"></span>
          </div>
          <div role="tablist" aria-label="Diff view mode" class="bb-seg-tabs">
            <button type="button" id="diff-mode-inline" class="bb-seg-tab" role="tab" aria-selected="true">Inline</button>
            <button type="button" id="diff-mode-split" class="bb-seg-tab" role="tab" aria-selected="false">Side-by-Side</button>
          </div>
        </div>

        <div id="diff-view-inline" class="bb-diff-box code-scroll"></div>
        <div id="diff-view-split" class="bb-diff-split code-scroll" hidden></div>

        <div class="bb-row-gap">
          <button type="button" id="apply-patch-btn" class="bb-btn-primary flex-1" style="height:28px; font-size:11.5px;">
            <svg width="11.5" height="11.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M20 6 9 17l-5-5" />
            </svg>
            <span id="apply-patch-label">Apply Patch</span>
          </button>
          <button type="button" id="export-report-btn" class="bb-btn-secondary flex-1">
            <svg width="11.5" height="11.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z" />
              <polyline points="14 2 14 8 20 8" />
            </svg>
            Export Report
          </button>
          <button type="button" id="copy-diff-btn" class="bb-btn-square" aria-label="Copy diff" title="Copy diff">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
              <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
              <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
            </svg>
          </button>
        </div>
      </section>

      <!-- Section 4: Related Incidents -->
      <section id="incidents-section" class="bb-card bb-card-pad" aria-labelledby="incidents-heading">
        <div class="bb-row-between">
          <h2 id="incidents-heading" class="bb-section-title">Related Incidents</h2>
          <span class="mono" style="font-size:10.5px; color:var(--vscode-muted);">Local Index</span>
        </div>
        <ul id="related-incidents-list" class="bb-incident-list"></ul>
      </section>
    </main>

    <!-- ==================== VIEW 2: INCIDENT HISTORY & VAULT ==================== -->
    <main id="view-vault" class="bb-main" hidden>
      <!-- Vault Status -->
      <section class="bb-card bb-card-pad" aria-labelledby="vault-heading">
        <div class="bb-row-between">
          <div class="bb-row-gap">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="color:var(--indigo);" aria-hidden="true">
              <ellipse cx="12" cy="5" rx="9" ry="3" />
              <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5" />
              <path d="M3 12c0 1.66 4 3 9 3s9-1.34 9-3" />
            </svg>
            <h1 id="vault-heading" class="bb-section-title">Incident History &amp; Vault</h1>
          </div>
          <span class="bb-pill-emerald mono" style="border-radius:4px; font-size:10px;">Local Vault</span>
        </div>

        <div class="bb-metrics-grid">
          <div class="bb-metric-box">
            <div class="bb-metric-label">Indexed</div>
            <div id="vault-metric-count" class="bb-metric-val tabular-nums">0</div>
          </div>
          <div class="bb-metric-box">
            <div class="bb-metric-label">Vault Size</div>
            <div id="vault-metric-size" class="bb-metric-val tabular-nums">0 KB</div>
          </div>
          <div class="bb-metric-box">
            <div class="bb-metric-label">Last Sync</div>
            <div id="vault-metric-sync" class="bb-metric-val tabular-nums">Just now</div>
          </div>
        </div>

        <div class="bb-row-gap">
          <button type="button" id="reindex-btn" class="bb-btn-secondary flex-1">
            <svg width="11.5" height="11.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
              <path d="M3 3v5h5" />
              <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
              <path d="M16 16h5v5" />
            </svg>
            <span id="reindex-label">Re-index Vault</span>
          </button>
          <button type="button" id="import-bundle-btn" class="bb-btn-primary flex-1" style="height:28px; font-size:11.5px;">
            <svg width="11.5" height="11.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M12 5v14" /><path d="M5 12h14" />
            </svg>
            Import Bundle
          </button>
        </div>
      </section>

      <!-- Search & Filter -->
      <section class="bb-field" style="gap:6px;" aria-label="Filter incidents">
        <div class="bb-input-wrap">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="bb-search-icon" aria-hidden="true">
            <circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" />
          </svg>
          <input type="text" id="incident-search" class="bb-input search" placeholder="Search #ID, stack trace, or SHA-256..." aria-label="Search incidents" />
        </div>
        <div class="bb-filter-pills" role="tablist" aria-label="Source filter">
          <button type="button" data-source="all" role="tab" aria-selected="true" class="bb-filter-pill">All</button>
          <button type="button" data-source="gitlab" role="tab" aria-selected="false" class="bb-filter-pill">GitLab</button>
          <button type="button" data-source="cloudflare" role="tab" aria-selected="false" class="bb-filter-pill">Cloudflare</button>
          <button type="button" data-source="postmortem-db" role="tab" aria-selected="false" class="bb-filter-pill">PostmortemDB</button>
        </div>
      </section>

      <!-- Stored Incidents -->
      <section class="bb-card bb-card-pad" aria-labelledby="history-list-heading">
        <div class="bb-row-between">
          <h2 id="history-list-heading" class="bb-section-title">Stored Incidents</h2>
          <span id="visible-count" class="mono tabular-nums" style="font-size:10.5px; color:var(--vscode-muted);">0 of 0</span>
        </div>
        <ul id="vault-incident-list" class="bb-incident-list"></ul>
      </section>
    </main>

    <!-- ==================== VIEW 3: SETTINGS & LOCAL MODEL CONFIG ==================== -->
    <main id="view-settings" class="bb-main" hidden>
      <!-- Local Inference (Ollama) -->
      <section class="bb-card bb-card-pad" aria-labelledby="ollama-heading">
        <div class="bb-row-between">
          <h1 id="ollama-heading" class="bb-section-title">Local Inference (Ollama)</h1>
          <span id="ollama-status-pill" class="bb-pill-amber" style="font-size:10px;">Checking…</span>
        </div>

        <div class="bb-field">
          <label for="ollama-endpoint" class="bb-field-label">Loopback Endpoint</label>
          <div class="bb-row-gap">
            <input id="ollama-endpoint" type="text" class="bb-input flex-1" value="http://127.0.0.1:11434" />
            <button type="button" id="ping-btn" class="bb-btn-secondary">Ping</button>
          </div>
        </div>

        <div class="bb-field">
          <label for="rca-model" class="bb-field-label">RCA Model</label>
          <select id="rca-model" class="bb-select">
            <option value="qwen2.5-coder:1.5b">qwen2.5-coder:1.5b</option>
            <option value="qwen2.5-coder:7b">qwen2.5-coder:7b</option>
            <option value="llama3.1:8b-instruct">llama3.1:8b-instruct</option>
          </select>
        </div>

        <div class="bb-grid-2">
          <div class="bb-field">
            <label for="ctx-window" class="bb-field-label">Context Window</label>
            <select id="ctx-window" class="bb-select">
              <option value="4096">4,096 tok</option>
              <option value="8192" selected>8,192 tok</option>
              <option value="16384">16,384 tok</option>
              <option value="32768">32,768 tok</option>
            </select>
          </div>
          <div class="bb-field">
            <label for="temp-input" class="bb-field-label">Temperature</label>
            <input id="temp-input" type="text" class="bb-input tabular-nums" value="0.15" />
          </div>
        </div>
      </section>

      <!-- RRF Retrieval & Embeddings -->
      <section class="bb-card bb-card-pad" aria-labelledby="retrieval-heading">
        <div class="bb-row-between">
          <h2 id="retrieval-heading" class="bb-section-title">RRF Retrieval &amp; Embeddings</h2>
          <span class="mono" style="font-size:10px; color:var(--vscode-muted);">Vector + Hash</span>
        </div>

        <div class="bb-row-between bb-metric-box">
          <span style="font-size:11px; color:var(--vscode-muted);">Embedder</span>
          <span id="embedder-label" class="mono" style="font-size:11px; color:#f4f4f5;">nomic-embed-text · 768d</span>
        </div>

        <div class="bb-field">
          <div class="bb-row-between" style="font-size:11px;">
            <label for="topk-slider" style="color:var(--vscode-muted);">Top-K Incident Matches</label>
            <span id="topk-value" class="mono tabular-nums">3</span>
          </div>
          <input id="topk-slider" type="range" min="1" max="10" value="3" class="bb-range" />
        </div>

        <div class="bb-field">
          <div class="bb-row-between" style="font-size:11px;">
            <label for="score-slider" style="color:var(--vscode-muted);">Min Similarity Threshold</label>
            <span id="score-value" class="mono tabular-nums">0.55</span>
          </div>
          <input id="score-slider" type="range" min="0" max="95" value="55" class="bb-range" />
        </div>
      </section>

      <!-- Privacy & Zero-Egress -->
      <section class="bb-card bb-card-pad" aria-labelledby="privacy-heading">
        <div class="bb-row-between">
          <h2 id="privacy-heading" class="bb-section-title">Privacy &amp; Zero-Egress</h2>
          <span class="mono" style="font-size:10px; color:var(--emerald);">Enforced</span>
        </div>

        <div>
          <div class="bb-switch-row">
            <div>
              <div style="font-size:11.5px; font-weight:500; color:#f4f4f5;">Strict Offline Mode</div>
              <div style="font-size:10.5px; color:var(--vscode-muted);">Block all non-loopback network sockets</div>
            </div>
            <button type="button" id="sw-strict-offline" role="switch" aria-checked="true" aria-label="Strict Offline Mode" class="bb-switch">
              <span class="bb-switch-knob"></span>
            </button>
          </div>
          <div class="bb-switch-row">
            <div>
              <div style="font-size:11.5px; font-weight:500; color:#f4f4f5;">Auto-Scrub PII &amp; Secrets</div>
              <div style="font-size:10.5px; color:var(--vscode-muted);">Redact keys, tokens, and IPs pre-prompt</div>
            </div>
            <button type="button" id="sw-auto-scrub" role="switch" aria-checked="true" aria-label="Auto-Scrub PII and Secrets" class="bb-switch">
              <span class="bb-switch-knob"></span>
            </button>
          </div>
          <div class="bb-switch-row">
            <div>
              <div style="font-size:11.5px; font-weight:500; color:#f4f4f5;">Local Audit Log Only</div>
              <div style="font-size:10.5px; color:var(--vscode-muted);">Store SHA-256 prompt hashes in vault</div>
            </div>
            <button type="button" id="sw-audit-log" role="switch" aria-checked="false" aria-label="Local Audit Log Only" class="bb-switch">
              <span class="bb-switch-knob"></span>
            </button>
          </div>
        </div>

        <div class="bb-row-gap" style="padding-top:4px;">
          <button type="button" id="save-config-btn" class="bb-btn-primary flex-1" style="height:28px; font-size:11.5px;">
            <span id="save-config-label">Save Config</span>
          </button>
          <button type="button" id="reset-config-btn" class="bb-btn-secondary">Reset</button>
          <button type="button" id="purge-cache-btn" class="bb-btn-secondary danger">Purge Cache</button>
        </div>
      </section>
    </main>
  </aside>

  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }
}

function getNonce() {
  let text = '';
  const possible = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  for (let i = 0; i < 32; i++) {
    text += possible.charAt(Math.floor(Math.random() * possible.length));
  }
  return text;
}
