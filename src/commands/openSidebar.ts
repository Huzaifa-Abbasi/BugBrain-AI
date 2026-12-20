import * as vscode from 'vscode';
import { SidebarProvider } from '../webview/SidebarProvider';

export function openSidebarCommand(sidebarProvider: SidebarProvider) {
  sidebarProvider.show();
}
