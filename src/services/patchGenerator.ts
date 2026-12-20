import * as vscode from 'vscode';
import { logger } from '../utils/logger';

export class PatchGenerator {
  /**
   * Extracts unified diff block from markdown SLM response
   */
  public static extractDiff(markdown: string): string | null {
    const diffBlockRegex = /```diff\s*\n([\s\S]*?)```/i;
    const match = markdown.match(diffBlockRegex);
    return match ? match[1].trim() : null;
  }

  /**
   * Applies patch with developer confirmation
   */
  public static async applyToActiveEditor(diffText: string): Promise<boolean> {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      vscode.window.showErrorMessage('BugBrain: No active editor to apply patch.');
      return false;
    }

    // Safety gate: ask confirmation
    const confirm = await vscode.window.showInformationMessage(
      'Apply suggested patch directly to active editor?',
      { modal: true },
      'Apply Patch',
      'Cancel'
    );

    if (confirm !== 'Apply Patch') {
      return false;
    }

    try {
      // Parse unified diff lines to extract added/removed content
      const lines = diffText.split('\n');
      const newLines: string[] = [];

      for (const line of lines) {
        if (line.startsWith('---') || line.startsWith('+++') || line.startsWith('@@')) {
          continue;
        }
        if (line.startsWith('-')) {
          // removed line
          continue;
        }
        if (line.startsWith('+')) {
          newLines.push(line.substring(1));
        } else {
          newLines.push(line.startsWith(' ') ? line.substring(1) : line);
        }
      }

      if (newLines.length > 0) {
        const replacement = newLines.join('\n');
        const selection = editor.selection;
        await editor.edit((editBuilder) => {
          if (!selection.isEmpty) {
            editBuilder.replace(selection, replacement);
          } else {
            editBuilder.insert(selection.active, replacement);
          }
        });
        vscode.window.showInformationMessage('BugBrain: Patch applied successfully.');
        return true;
      }
    } catch (err) {
      logger.error('Failed to apply patch', err);
      vscode.window.showErrorMessage(`Failed to apply patch: ${err}`);
    }
    return false;
  }
}
