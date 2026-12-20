import * as vscode from 'vscode';
import { Normalizer } from './normalizer';
import { CapturedContext } from '../storage/schema';

export class ErrorCaptureService {
  /**
   * Captures error from active editor selection or visible diagnostics
   */
  public static captureFromActiveEditor(): CapturedContext | null {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      return null;
    }

    const document = editor.document;
    const selection = editor.selection;
    let selectedText = document.getText(selection).trim();

    // If no text selected, grab current line or closest active diagnostic
    if (!selectedText) {
      const lineText = document.lineAt(selection.active.line).text.trim();
      const diagnostics = vscode.languages.getDiagnostics(document.uri);
      const lineDiag = diagnostics.find((d) => d.range.contains(selection.active));

      if (lineDiag) {
        selectedText = `Diagnostic: ${lineDiag.message}\nCode context: ${lineText}`;
      } else if (lineText) {
        selectedText = lineText;
      }
    }

    if (!selectedText) {
      return null;
    }

    const norm = Normalizer.normalize(selectedText);
    const workspaceFolder = vscode.workspace.getWorkspaceFolder(document.uri);

    return {
      rawError: selectedText,
      normalizedError: norm.normalized,
      fingerprint: norm.fingerprint,
      languageId: document.languageId,
      fileName: vscode.workspace.asRelativePath(document.uri),
      workspacePath: workspaceFolder?.uri.fsPath,
    };
  }

  /**
   * Captures error text from an arbitrary text input (e.g. pasted into webview or captured from terminal)
   */
  public static captureFromText(rawText: string): CapturedContext {
    const norm = Normalizer.normalize(rawText);
    return {
      rawError: rawText,
      normalizedError: norm.normalized,
      fingerprint: norm.fingerprint,
    };
  }
}
