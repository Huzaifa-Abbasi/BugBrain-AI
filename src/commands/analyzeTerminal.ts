import * as vscode from 'vscode';
import { ErrorCaptureService } from '../services/errorCapture';
import { HybridRetriever } from '../services/retriever';
import { ContextAssembler } from '../services/contextAssembler';
import { LlmClient } from '../services/llmClient';
import { SidebarProvider } from '../webview/SidebarProvider';
import { getConfig, isLoopbackUrl } from '../utils/config';
import { logger } from '../utils/logger';

export async function analyzeTerminalCommand(
  retriever: HybridRetriever,
  sidebarProvider: SidebarProvider
) {
  const terminal = vscode.window.activeTerminal;
  if (!terminal) {
    vscode.window.showWarningMessage('BugBrain: No active integrated terminal found.');
    return;
  }

  const input = await vscode.window.showInputBox({
    prompt: 'Paste terminal crash log or stack trace for offline RCA',
    placeHolder: 'e.g. UnhandledPromiseRejection: ... or connection reset by peer',
  });

  if (!input) {
    return;
  }

  const captured = ErrorCaptureService.captureFromText(input);
  const config = getConfig();

  sidebarProvider.show();
  sidebarProvider.postMessage({
    type: 'rca-started',
    data: {
      rawError: captured.rawError,
      normalizedError: captured.normalizedError,
      fingerprint: captured.fingerprint,
      languageId: 'terminal',
    },
  });

  try {
    if (config.strictOfflineMode && !isLoopbackUrl(config.ollamaUrl)) {
      throw new Error(`Strict Offline Mode blocked non-loopback endpoint: ${config.ollamaUrl}`);
    }

    const start = Date.now();
    const matches = await retriever.retrieve(captured, config.retrievalTopK);
    const retrievalLatencyMs = Date.now() - start;

    sidebarProvider.postMessage({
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
        sidebarProvider.postMessage({
          type: 'rca-chunk',
          data: { token },
        });
      },
    });

    sidebarProvider.postMessage({
      type: 'rca-complete',
      data: { fullOutput, matches, retrievalLatencyMs },
    });
  } catch (err: unknown) {
    logger.error('Error in analyzeTerminalCommand', err);
    const message = err instanceof Error ? err.message : 'Unknown error during terminal analysis';
    sidebarProvider.postMessage({
      type: 'rca-error',
      data: { message },
    });
  }
}
