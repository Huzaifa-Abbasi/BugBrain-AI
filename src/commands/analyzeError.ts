import * as vscode from 'vscode';
import { ErrorCaptureService } from '../services/errorCapture';
import { HybridRetriever } from '../services/retriever';
import { ContextAssembler } from '../services/contextAssembler';
import { LlmClient } from '../services/llmClient';
import { SidebarProvider } from '../webview/SidebarProvider';
import { getConfig, isLoopbackUrl } from '../utils/config';
import { logger } from '../utils/logger';

export async function analyzeErrorCommand(
  retriever: HybridRetriever,
  sidebarProvider: SidebarProvider
) {
  const config = getConfig();
  const captured = ErrorCaptureService.captureFromActiveEditor();

  if (!captured) {
    vscode.window.showWarningMessage(
      'BugBrain: Please highlight an error, stack trace, or unhandled exception in your editor first.'
    );
    return;
  }

  sidebarProvider.show();
  sidebarProvider.postMessage({
    type: 'rca-started',
    data: {
      rawError: captured.rawError,
      normalizedError: captured.normalizedError,
      fingerprint: captured.fingerprint,
      fileName: captured.fileName,
      languageId: captured.languageId,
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
    logger.error('Error in analyzeErrorCommand', err);
    const message = err instanceof Error ? err.message : 'Unknown error during root-cause analysis';
    sidebarProvider.postMessage({
      type: 'rca-error',
      data: { message },
    });
  }
}
