/**
 * VS Code TreeDataProvider implementation for the sidebar tree view.
 * Renders file system nodes with checkbox-like icons.
 */

import * as vscode from 'vscode';
import * as path from 'path';
import { FileSystemNode, CheckState } from './types';
import { StateManager } from './stateManager';

class ProjectStructureItem extends vscode.TreeItem {
  constructor(public readonly node: FileSystemNode, collapsibleState: vscode.TreeItemCollapsibleState) {
    super(node.name, collapsibleState);
    this.tooltip = this._buildTooltip();
    this.description = this._buildDescription();
    this.iconPath = this._getIcon();
    this.contextValue = node.isDirectory ? 'directory' : 'file';
    this.command = {
      command: 'projectStructure.toggleItem',
      title: 'Toggle Selection',
      arguments: [node],
    };
  }

  private _buildTooltip(): string {
    const state = this.node.checkState === CheckState.Checked ? '✓ Included'
      : this.node.checkState === CheckState.Unchecked ? '✗ Excluded' : '◐ Partial';
    return `${this.node.relativePath} — ${state}`;
  }

  private _buildDescription(): string {
    if (this.node.isDefaultExcluded && this.node.checkState === CheckState.Unchecked) { return '(excluded)'; }
    if (this.node.checkState === CheckState.Indeterminate) { return '(partial)'; }
    return '';
  }

  private _getIcon(): vscode.ThemeIcon {
    switch (this.node.checkState) {
      case CheckState.Checked:
        return new vscode.ThemeIcon('pass-filled', new vscode.ThemeColor('charts.green'));
      case CheckState.Unchecked:
        return new vscode.ThemeIcon('circle-large-outline', new vscode.ThemeColor('disabledForeground'));
      case CheckState.Indeterminate:
        return new vscode.ThemeIcon('circle-filled', new vscode.ThemeColor('charts.yellow'));
      default:
        return new vscode.ThemeIcon('circle-large-outline');
    }
  }
}

export class ProjectStructureTreeProvider implements vscode.TreeDataProvider<FileSystemNode> {
  private readonly _onDidChangeTreeData = new vscode.EventEmitter<FileSystemNode | undefined | null | void>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  constructor(private readonly stateManager: StateManager) {
    stateManager.onStateChanged(() => this._onDidChangeTreeData.fire(undefined));
  }

  refresh(): void { this._onDidChangeTreeData.fire(undefined); }

  getTreeItem(element: FileSystemNode): vscode.TreeItem {
    const collapsibleState = element.isDirectory
      ? vscode.TreeItemCollapsibleState.Collapsed
      : vscode.TreeItemCollapsibleState.None;
    return new ProjectStructureItem(element, collapsibleState);
  }

  async getChildren(element?: FileSystemNode): Promise<FileSystemNode[]> {
    if (!element) {
      if (this.stateManager.isScanning) { return []; }
      return this.stateManager.rootNodes;
    }
    await this.stateManager.ensureChildrenLoaded(element);
    return element.children || [];
  }

  getParent(element: FileSystemNode): FileSystemNode | undefined {
    const parentPath = path.dirname(element.absolutePath);
    if (parentPath === this.stateManager.workspaceRoot) { return undefined; }
    return this._findNode(this.stateManager.rootNodes, parentPath);
  }

  private _findNode(nodes: FileSystemNode[], absPath: string): FileSystemNode | undefined {
    for (const node of nodes) {
      if (node.absolutePath === absPath) { return node; }
      if (node.isDirectory && node.children) {
        const found = this._findNode(node.children, absPath);
        if (found) { return found; }
      }
    }
    return undefined;
  }

  dispose(): void { this._onDidChangeTreeData.dispose(); }
}
