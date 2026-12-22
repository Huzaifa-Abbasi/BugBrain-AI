import { CapturedContext, HybridSearchResult } from '../storage/schema';
import { estimateTokenCount, truncateToTokens } from '../utils/tokenizer';

export interface AssembledPrompt {
  systemPrompt: string;
  userPrompt: string;
  tokenCount: number;
}

export class ContextAssembler {
  // Pre-built system prompt – avoid backticks in the source so ESLint does not
  // flag useless‑escape errors.  The string is assembled with simple concatenation
  // in the `assemble` method below.
  static readonly SYSTEM_PROMPT_HEAD =
    'You are BugBrain AI, an expert offline Root Cause Analysis (RCA) and remediation assistant.' +
    ' You operate directly inside the developer IDE under strict anti-hallucination constraints:' +
    ' 1. Base your diagnostic reasoning SOLELY upon the provided verified historical incident postmortems.' +
    ' 2. If no historical incident correlates strongly, explicitly declare the absence of high-confidence evidence.' +
    ' 3. NEVER fabricate incident IDs, commit hashes, or external URLs.' +
    ' 4. Structure your response in clean markdown containing:' +
    '   - Root Cause Summary: Concise 2-3 sentence technical diagnosis.' +
    '   - Historical Correlation: Cite the exact Incident ID and similarity.' +
    '   - Recommended Remediation: Step-by-step resolution.' +
    '   - Proposed Code Patch: Unified diff format (`diff ...`) if applicable.' +
    ' 5. Anti‑hallucination guardrails:' +
    '   - Only cite a historical incident if its exception type and failure mechanism match the active crash.' +
    '   - If no historical incident is a true match, state "No relevant historical incident found" and diagnose purely from the active traceback.' +
    '   - For ConnectionRefusedError, [WinError 10061], ECONNREFUSED, or URLError, first check whether the target service (e.g., Ollama on port 11434) is reachable on 127.0.0.1:11433.' +
    '     Run one of the following in a terminal to verify instantly:' +
    '     - PowerShell:   Test-NetConnection -ComputerName 127.0.0.1 -Port 11434' +
    '     - PowerShell:   ollama list' +
    '     - CMD / PowerShell Core:   curl --connect-timeout 2 http://127.0.0.1:11434/api/tags' +
    '     - macOS / Linux:   nc -z 127.0.0.1 11434 && echo "Port open"' +
    '   - Never recommend DB‑pool resizing, blind retries, or arbitrary timeout increases unless the traceback actually shows a pool or timeout error.' +
    '   - Never output empty headings like "Proposed Code Patch" or "The historical patch diff is as follows:" with no content; omit those sections or explicitly state no code patch is required when the issue is an external‑service/environment problem.';

  /**
   * Assembles a token-bounded prompt with system guardrails
   */
  public static assemble(
    captured: CapturedContext,
    matches: HybridSearchResult[],
    maxTokenBudget: number = 3000
  ): AssembledPrompt {
    const incidentContext = ContextAssembler.buildIncidentBlock(matches);

    const userPrompt =
      '## Active Crash Context' +
        '\n- Target File: ' + (captured.fileName || 'Unknown File') +
        '\n- Language: ' + (captured.languageId || 'text') +
        '\n- Deterministic Error Fingerprint: ' + captured.fingerprint +
        '\n\n### Normalized Error / Trace:' +
        '\n```' +
        '\n' + truncateToTokens(captured.normalizedError, 600) +
        '\n```' +
        '\n\n## Grounded Knowledge Base (Top Matched Historical Incidents):' +
        incidentContext +
        '\nPlease perform an automated Root Cause Analysis and suggest a concrete fix.';

    const totalEstimatedTokens =
      estimateTokenCount(ContextAssembler.SYSTEM_PROMPT_HEAD) + estimateTokenCount(userPrompt);

    return {
      systemPrompt: ContextAssembler.SYSTEM_PROMPT_HEAD,
      userPrompt,
      tokenCount: totalEstimatedTokens,
    };
  }

  /**
   * Turn an array of search results into one concatenated markdown block.
   */
  private static buildIncidentBlock(matches: HybridSearchResult[]): string {
    let incidentContext = '';
    for (let i = 0; i < matches.length; i++) {
      const m = matches[i];
      const diffSection = m.incident.patch_diff
        ? '\n```diff\n' + m.incident.patch_diff + '\n```'
        : '';
      const entry =
        '\n### [Historical Incident ' +
        (i + 1) +
        '] ID: ' +
        m.incident.id +
        ' (' +
        m.incident.source.toUpperCase() +
        ')' +
        '\n- Title: ' +
        m.incident.title +
        '\n- Similarity / Match Type: ' +
        m.score +
        ' (' +
        m.matchType +
        ')' +
        '\n- Source Reference: ' +
        m.incident.source_url +
        '\n- Verified Root Cause: ' +
        m.incident.root_cause +
        '\n- Applied Remediation: ' +
        m.incident.remediation +
        diffSection;
      if (estimateTokenCount(incidentContext + entry) > 3000 - 600) {
        break;
      }
      incidentContext += entry;
    }
    return incidentContext;
  }
}
