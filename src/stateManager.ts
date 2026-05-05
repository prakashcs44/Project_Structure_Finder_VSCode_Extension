/**
 * UI state management for checkbox selections and global toggles.
 * Manages the in-memory tree state and provides methods for toggling.
 */

import * as vscode from 'vscode';
import { FileSystemNode, CheckState } from './types';
import { ConfigKeys } from './constants';
import {
  scanDirectory,
  loadChildrenForNode,
  findNodeByPath,
  setAllChildrenState,
  recomputeAncestorStates,
} from './fileSystemScanner';

export class StateManager {
  private _rootNodes: FileSystemNode[] = [];
  private _includeFileContents: boolean = true;
  private _workspaceRoot: string = '';
  private _isScanning: boolean = false;

  private readonly _onStateChanged = new vscode.EventEmitter<void>();
  public readonly onStateChanged = this._onStateChanged.event;

  /** Current root nodes of the tree */
  get rootNodes(): FileSystemNode[] {
    return this._rootNodes;
  }

  /** Whether to include file contents in output */
  get includeFileContents(): boolean {
    return this._includeFileContents;
  }

  /** The workspace root path */
  get workspaceRoot(): string {
    return this._workspaceRoot;
  }

  /** Whether a scan is in progress */
  get isScanning(): boolean {
    return this._isScanning;
  }

  /**
   * Initializes/refreshes the tree by scanning the workspace.
   */
  async initialize(workspaceRoot: string): Promise<void> {
    this._workspaceRoot = workspaceRoot;
    this._isScanning = true;
    this._onStateChanged.fire();

    try {
      const config = vscode.workspace.getConfiguration();
      const excludeDirPatterns = config.get<string[]>(
        ConfigKeys.DEFAULT_EXCLUDE_PATTERNS, []
      );
      const excludeFilePatterns = config.get<string[]>(
        ConfigKeys.DEFAULT_EXCLUDE_FILE_PATTERNS, []
      );

      this._rootNodes = await scanDirectory(
        workspaceRoot,
        workspaceRoot,
        excludeDirPatterns,
        excludeFilePatterns
      );
    } catch (error) {
      vscode.window.showErrorMessage(
        `Failed to scan workspace: ${error instanceof Error ? error.message : String(error)}`
      );
      this._rootNodes = [];
    } finally {
      this._isScanning = false;
      this._onStateChanged.fire();
    }
  }

  /**
   * Toggles the check state of a node and updates ancestors/descendants.
   */
  async toggleNode(absolutePath: string): Promise<void> {
    const node = findNodeByPath(this._rootNodes, absolutePath);
    if (!node) { return; }

    // Toggle logic: Checked → Unchecked, anything else → Checked
    const newState = node.checkState === CheckState.Checked
      ? CheckState.Unchecked
      : CheckState.Checked;

    node.checkState = newState;

    // If it's a directory, propagate to all children
    if (node.isDirectory && node.children) {
      setAllChildrenState(node.children, newState);
    }

    // Recompute ancestor states
    recomputeAncestorStates(this._rootNodes, absolutePath);

    this._onStateChanged.fire();
  }

  /**
   * Ensures children are loaded for a node (lazy loading for excluded dirs).
   */
  async ensureChildrenLoaded(node: FileSystemNode): Promise<void> {
    if (node.isDirectory && node.children === undefined) {
      const config = vscode.workspace.getConfiguration();
      const excludeDirPatterns = config.get<string[]>(
        ConfigKeys.DEFAULT_EXCLUDE_PATTERNS, []
      );
      const excludeFilePatterns = config.get<string[]>(
        ConfigKeys.DEFAULT_EXCLUDE_FILE_PATTERNS, []
      );

      await loadChildrenForNode(
        node,
        this._workspaceRoot,
        excludeDirPatterns,
        excludeFilePatterns
      );
      this._onStateChanged.fire();
    }
  }

  /**
   * Selects all nodes.
   */
  selectAll(): void {
    this._setAllNodesState(CheckState.Checked);
    this._onStateChanged.fire();
  }

  /**
   * Deselects all nodes.
   */
  deselectAll(): void {
    this._setAllNodesState(CheckState.Unchecked);
    this._onStateChanged.fire();
  }

  /**
   * Toggles the include file contents flag.
   */
  toggleFileContents(): void {
    this._includeFileContents = !this._includeFileContents;
    const status = this._includeFileContents ? 'enabled' : 'disabled';
    vscode.window.showInformationMessage(
      `File contents inclusion ${status}.`
    );
  }

  /**
   * Resets to default exclusion patterns (re-scans).
   */
  async resetDefaults(): Promise<void> {
    if (this._workspaceRoot) {
      await this.initialize(this._workspaceRoot);
    }
    this._includeFileContents = true;
  }

  private _setAllNodesState(state: CheckState): void {
    const setRecursive = (nodes: FileSystemNode[]): void => {
      for (const node of nodes) {
        node.checkState = state;
        if (node.isDirectory && node.children) {
          setRecursive(node.children);
        }
      }
    };
    setRecursive(this._rootNodes);
  }

  dispose(): void {
    this._onStateChanged.dispose();
  }
}
