import * as vscode from 'vscode';

class Logger {
  private channel: vscode.OutputChannel | null = null;

  private getChannel(): vscode.OutputChannel {
    if (!this.channel) {
      this.channel = vscode.window.createOutputChannel('BugBrain AI');
    }
    return this.channel;
  }

  info(message: string, ...args: unknown[]) {
    const timestamp = new Date().toISOString();
    const formatted = `[INFO ${timestamp}] ${message} ${args.length ? JSON.stringify(args) : ''}`;
    this.getChannel().appendLine(formatted);
  }

  warn(message: string, ...args: unknown[]) {
    const timestamp = new Date().toISOString();
    const formatted = `[WARN ${timestamp}] ${message} ${args.length ? JSON.stringify(args) : ''}`;
    this.getChannel().appendLine(formatted);
  }

  error(message: string, error?: unknown) {
    const timestamp = new Date().toISOString();
    const errDetails = error instanceof Error ? `\n${error.stack || error.message}` : JSON.stringify(error || '');
    const formatted = `[ERROR ${timestamp}] ${message} ${errDetails}`;
    this.getChannel().appendLine(formatted);
  }

  show() {
    this.getChannel().show();
  }
}

export const logger = new Logger();
