import { CapturedContext, HybridSearchResult } from '../storage/schema';
import { estimateTokenCount, truncateToTokens } from '../utils/tokenizer';

export interface AssembledPrompt {
  systemPrompt: string;
  userPrompt: string;
  tokenCount: number;
}

export class ContextAssembler {
  private static readonly SYSTEM_PROMPT = `You are BugBrain AI, an expert offline Root Cause Analysis (RCA) and remediation assistant.
You operate directly inside the developer's IDE under strict anti-hallucination constraints:
1. Base your diagnostic reasoning SOLELY upon the provided verified historical incident postmortems.
2. If no historical incident correlates strongly, explicitly declare the absence of high-confidence evidence.
3. NEVER fabricate incident IDs, commit hashes, or external URLs.
4. Structure your response in clean markdown containing:
   - **Root Cause Summary**: Concise 2-3 sentence technical diagnosis.
   - **Historical Correlation**: Cite the exact Incident ID and similarity.
   - **Recommended Remediation**: Step-by-step resolution.
   - **Proposed Code Patch**: Unified diff format (\`\`\`diff ... \`\`\`) if applicable.`;

  /**
   * Assembles a token-bounded prompt with system guardrails
   */
  public static assemble(
    captured: CapturedContext,
    matches: HybridSearchResult[],
    maxTokenBudget: number = 3000
  ): AssembledPrompt {
    let incidentContext = '';

    for (let i = 0; i < matches.length; i++) {
      const m = matches[i];
      const entry = `
### [Historical Incident ${i + 1}] ID: ${m.incident.id} (${m.incident.source.toUpperCase()})
- **Title**: ${m.incident.title}
- **Similarity / Match Type**: ${m.score} (${m.matchType})
- **Source Reference**: ${m.incident.source_url}
- **Verified Root Cause**: ${m.incident.root_cause}
- **Applied Remediation**: ${m.incident.remediation}
${m.incident.patch_diff ? `- **Historical Patch Diff**:\n\`\`\`diff\n${m.incident.patch_diff}\n\`\`\`` : ''}
`;
      // Check token budget before appending
      if (estimateTokenCount(incidentContext + entry) > maxTokenBudget - 600) {
        break;
      }
      incidentContext += entry;
    }

    const userPrompt = `
## Active Crash Context
- **Target File**: ${captured.fileName || 'Unknown File'}
- **Language**: ${captured.languageId || 'text'}
- **Deterministic Error Fingerprint**: ${captured.fingerprint}

### Normalized Error / Trace:
\`\`\`
${truncateToTokens(captured.normalizedError, 600)}
\`\`\`

## Grounded Knowledge Base (Top Matched Historical Incidents):
${incidentContext || 'No closely matching historical incidents found in the local knowledge base.'}

Please perform an automated Root Cause Analysis and suggest a concrete fix.
`;

    const totalEstimatedTokens =
      estimateTokenCount(this.SYSTEM_PROMPT) + estimateTokenCount(userPrompt);

    return {
      systemPrompt: this.SYSTEM_PROMPT,
      userPrompt,
      tokenCount: totalEstimatedTokens,
    };
  }
}
