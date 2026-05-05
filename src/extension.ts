/**
 * Extension entry point — activated when the sidebar view is opened.
 * Wires up all commands, the tree view, and state management.
 */

import * as vscode from 'vscode';
import * as path from 'path';
import { StateManager } from './stateManager';
import { ProjectStructureTreeProvider } from './treeDataProvider';
import { generateOutputFile } from './outputGenerator';
import { FileSystemNode } from './types';
import { Commands, ConfigKeys, VIEW_ID } from './constants';

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  // ── 1. Bootstrap state ─────────────────────────────────────────────────────
  const stateManager = new StateManager();
  const treeProvider = new ProjectStructureTreeProvider(stateManager);

  // ── 2. Register the tree view ───────────────────────────────────────────────
  const treeView = vscode.window.createTreeView(VIEW_ID, {
    treeDataProvider: treeProvider,
    showCollapseAll: true,
    canSelectMany: false,
  });

  // ── 3. Initial workspace scan ───────────────────────────────────────────────
  const workspaceRoot = getWorkspaceRoot();
  
  // Set initial context for the toolbar toggle
  vscode.commands.executeCommand('setContext', 'projectStructure:includeContents', stateManager.includeFileContents);

  if (workspaceRoot) {
    await vscode.window.withProgress(
      {
        location: { viewId: VIEW_ID },
        title: 'Scanning workspace…',
        cancellable: false,
      },
      () => stateManager.initialize(workspaceRoot)
    );
  }

  // ── 4. Register commands ────────────────────────────────────────────────────

  // Toggle a single item
  const toggleItemCmd = vscode.commands.registerCommand(
    Commands.TOGGLE_ITEM,
    async (node: FileSystemNode) => {
      if (!node) { return; }
      await stateManager.toggleNode(node.absolutePath);
    }
  );

  // New Toolbar Toggles (ON/OFF)
  const enableContentsCmd = vscode.commands.registerCommand(
    'projectStructure.enableContents',
    () => {
      if (!stateManager.includeFileContents) {
        stateManager.toggleFileContents();
        vscode.commands.executeCommand('setContext', 'projectStructure:includeContents', true);
        treeProvider.refresh();
      }
    }
  );

  const disableContentsCmd = vscode.commands.registerCommand(
    'projectStructure.disableContents',
    () => {
      if (stateManager.includeFileContents) {
        stateManager.toggleFileContents();
        vscode.commands.executeCommand('setContext', 'projectStructure:includeContents', false);
        treeProvider.refresh();
      }
    }
  );

  // Select all
  const selectAllCmd = vscode.commands.registerCommand(
    Commands.SELECT_ALL,
    () => stateManager.selectAll()
  );

  // Deselect all
  const deselectAllCmd = vscode.commands.registerCommand(
    Commands.DESELECT_ALL,
    () => stateManager.deselectAll()
  );

  // Refresh (re-scan workspace)
  const refreshCmd = vscode.commands.registerCommand(
    Commands.REFRESH,
    async () => {
      const root = getWorkspaceRoot();
      if (!root) {
        vscode.window.showWarningMessage('No workspace folder is open.');
        return;
      }
      await vscode.window.withProgress(
        {
          location: { viewId: VIEW_ID },
          title: 'Refreshing workspace…',
          cancellable: false,
        },
        () => stateManager.initialize(root)
      );
    }
  );

  // Reset to defaults
  const resetCmd = vscode.commands.registerCommand(
    Commands.RESET_DEFAULTS,
    async () => {
      const answer = await vscode.window.showQuickPick(['Yes', 'No'], {
        placeHolder: 'Reset all selections to defaults and re-scan?',
      });
      if (answer === 'Yes') {
        const root = getWorkspaceRoot();
        if (root) {
          await stateManager.resetDefaults();
          // Reset context to true as well (stateManager.resetDefaults sets includeFileContents to true)
          vscode.commands.executeCommand('setContext', 'projectStructure:includeContents', true);
        }
      }
    }
  );

  // Generate project structure file (main action)
  const generateCmd = vscode.commands.registerCommand(
    Commands.GENERATE,
    async () => {
      const root = getWorkspaceRoot();
      if (!root) {
        vscode.window.showWarningMessage('No workspace folder is open.');
        return;
      }

      const config = vscode.workspace.getConfiguration();
      const maxFileSizeKB = config.get<number>(ConfigKeys.MAX_FILE_SIZE, 512);
      const defaultFileName = config.get<string>(ConfigKeys.OUTPUT_FILE_NAME, 'project-structure.txt');

      // Ask for output file name
      const outputFileName = await vscode.window.showInputBox({
        prompt: 'Output file name',
        value: defaultFileName,
        validateInput: (val) => {
          if (!val || val.trim() === '') { return 'File name cannot be empty.'; }
          if (/[<>:"/\\|?*]/.test(val)) { return 'File name contains invalid characters.'; }
          return undefined;
        },
      });

      if (outputFileName === undefined) {
        return; // User cancelled
      }

      // Confirm if file already exists
      const outputPath = path.join(root, outputFileName);
      const { promises: fsp } = await import('fs');
      try {
        await fsp.access(outputPath);
        const answer = await vscode.window.showQuickPick(['Overwrite', 'Cancel'], {
          placeHolder: `"${outputFileName}" already exists. Overwrite?`,
        });
        if (answer !== 'Overwrite') { return; }
      } catch {
        // File doesn't exist — proceed
      }

      // 1. Run the progress task
      let generationStats;
      try {
        generationStats = await vscode.window.withProgress(
          {
            location: vscode.ProgressLocation.Notification,
            title: 'Generating project structure…',
            cancellable: false,
          },
          async (progress) => {
            progress.report({ increment: 0, message: 'Building tree…' });
            return await generateOutputFile(
              stateManager.rootNodes,
              root,
              {
                includeFileContents: stateManager.includeFileContents,
                maxFileSizeBytes: maxFileSizeKB * 1024,
                outputFileName: outputFileName,
              }
            );
          }
        );
      } catch (error) {
        vscode.window.showErrorMessage(
          `Failed to generate structure file: ${error instanceof Error ? error.message : String(error)}`
        );
        return;
      }

      // 2. Show completion message AFTER progress bar closes
      if (generationStats) {
        const openAction = 'Open File';
        const revealAction = 'Reveal in Explorer';
        const result = await vscode.window.showInformationMessage(
          `✅ Generated "${outputFileName}" — ${generationStats.includedFiles} files, ${generationStats.totalFolders} folders`,
          openAction,
          revealAction
        );

        if (result === openAction) {
          const doc = await vscode.workspace.openTextDocument(generationStats.outputFilePath);
          await vscode.window.showTextDocument(doc);
        } else if (result === revealAction) {
          await vscode.commands.executeCommand(
            'revealFileInOS',
            vscode.Uri.file(generationStats.outputFilePath)
          );
        }
      }
    }
  );

  // ── 5. Watch for workspace folder changes ──────────────────────────────────
  const workspaceFoldersWatcher = vscode.workspace.onDidChangeWorkspaceFolders(async () => {
    const root = getWorkspaceRoot();
    if (root) {
      await stateManager.initialize(root);
    }
  });

  // ── 6. Watch for config changes ────────────────────────────────────────────
  const configWatcher = vscode.workspace.onDidChangeConfiguration(async (e) => {
    if (
      e.affectsConfiguration(ConfigKeys.DEFAULT_EXCLUDE_PATTERNS) ||
      e.affectsConfiguration(ConfigKeys.DEFAULT_EXCLUDE_FILE_PATTERNS)
    ) {
      const root = getWorkspaceRoot();
      if (root) {
        const answer = await vscode.window.showInformationMessage(
          'Project Structure Finder: Exclusion patterns changed. Re-scan workspace?',
          'Yes', 'No'
        );
        if (answer === 'Yes') {
          await stateManager.initialize(root);
        }
      }
    }
  });

  // ── 7. Register disposables ────────────────────────────────────────────────
  context.subscriptions.push(
    stateManager,
    treeProvider,
    treeView,
    toggleItemCmd,
    enableContentsCmd,
    disableContentsCmd,
    selectAllCmd,
    deselectAllCmd,
    refreshCmd,
    resetCmd,
    generateCmd,
    workspaceFoldersWatcher,
    configWatcher,
  );
}

export function deactivate(): void {
  // Nothing to clean up — all resources tracked via context.subscriptions
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function getWorkspaceRoot(): string | undefined {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) { return undefined; }
  return folders[0].uri.fsPath;
}
