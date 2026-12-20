import * as vscode from 'vscode';

export interface BugBrainConfig {
  ollamaUrl: string;
  generativeModel: string;
  embeddingModel: string;
  contextWindow: number;
  retrievalTopK: number;
  minSimilarity: number;
  maxTokenBudget: number;
  temperature: number;
  strictOfflineMode: boolean;
  autoScrubPii: boolean;
  localAuditLogOnly: boolean;
  storagePath: string;
}

export function isLoopbackUrl(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    const host = parsed.hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
  } catch {
    return false;
  }
}

export function getConfig(): BugBrainConfig {
  const conf = vscode.workspace.getConfiguration('bugbrain');
  return {
    ollamaUrl: conf.get<string>('ollamaUrl', 'http://127.0.0.1:11434'),
    generativeModel: conf.get<string>('generativeModel', 'qwen2.5-coder:1.5b'),
    embeddingModel: conf.get<string>('embeddingModel', 'nomic-embed-text'),
    contextWindow: conf.get<number>('contextWindow', 8192),
    retrievalTopK: conf.get<number>('retrievalTopK', 3),
    minSimilarity: conf.get<number>('minSimilarity', 0.55),
    maxTokenBudget: conf.get<number>('maxTokenBudget', 3000),
    temperature: conf.get<number>('temperature', 0.15),
    strictOfflineMode: conf.get<boolean>('strictOfflineMode', true),
    autoScrubPii: conf.get<boolean>('autoScrubPii', true),
    localAuditLogOnly: conf.get<boolean>('localAuditLogOnly', false),
    storagePath: conf.get<string>('storagePath', ''),
  };
}

export async function updateConfig(partial: Partial<BugBrainConfig>): Promise<void> {
  const conf = vscode.workspace.getConfiguration('bugbrain');
  const target = vscode.ConfigurationTarget.Global;
  const entries = Object.entries(partial) as Array<[keyof BugBrainConfig, unknown]>;
  for (const [key, value] of entries) {
    if (value !== undefined) {
      await conf.update(key, value, target);
    }
  }
}
