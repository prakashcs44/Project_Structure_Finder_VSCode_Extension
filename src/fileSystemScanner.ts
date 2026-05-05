/**
 * File system traversal and scanning logic.
 * Handles async directory walking, pattern matching, and node creation.
 */

import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { FileSystemNode, CheckState } from './types';
import { MAX_TREE_DEPTH } from './constants';

/**
 * Checks whether a file name matches a glob-like pattern.
 * Supports simple wildcard patterns like "*.log", "*.min.js".
 */
function matchesPattern(fileName: string, pattern: string): boolean {
  // Convert basic glob wildcards (*) to regex
  // Escape special regex characters except for *
  const regexString = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&') // Escape regex special chars
    .replace(/\*/g, '.*');               // Convert * to .*
  
  const regex = new RegExp(`^${regexString}$`, 'i');
  return regex.test(fileName);
}

/**
 * Determines if a file or folder should be excluded by default.
 */
export function shouldExcludeByDefault(
  name: string,
  isDirectory: boolean,
  excludeDirPatterns: string[],
  excludeFilePatterns: string[]
): boolean {
  if (isDirectory) {
    return excludeDirPatterns.includes(name);
  }
  return excludeFilePatterns.some(pattern => matchesPattern(name, pattern));
}

/**
 * Scans a directory recursively and builds a tree of FileSystemNode objects.
 * Uses async fs operations to avoid blocking the UI.
 */
export async function scanDirectory(
  dirPath: string,
  workspaceRoot: string,
  excludeDirPatterns: string[],
  excludeFilePatterns: string[],
  depth: number = 0,
  cancellationToken?: vscode.CancellationToken
): Promise<FileSystemNode[]> {
  if (depth > MAX_TREE_DEPTH) {
    return [];
  }

  if (cancellationToken?.isCancellationRequested) {
    return [];
  }

  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(dirPath, { withFileTypes: true });
  } catch {
    // Permission denied or other read error — skip silently
    return [];
  }

  // Sort: directories first, then alphabetically
  entries.sort((a, b) => {
    if (a.isDirectory() && !b.isDirectory()) { return -1; }
    if (!a.isDirectory() && b.isDirectory()) { return 1; }
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });

  const nodes: FileSystemNode[] = [];

  for (const entry of entries) {
    if (cancellationToken?.isCancellationRequested) {
      break;
    }

    const absolutePath = path.join(dirPath, entry.name);
    const relativePath = path.relative(workspaceRoot, absolutePath);
    const isDirectory = entry.isDirectory();

    const isDefaultExcluded = shouldExcludeByDefault(
      entry.name,
      isDirectory,
      excludeDirPatterns,
      excludeFilePatterns
    );

    const node: FileSystemNode = {
      name: entry.name,
      absolutePath,
      relativePath,
      isDirectory,
      checkState: isDefaultExcluded ? CheckState.Unchecked : CheckState.Checked,
      isDefaultExcluded,
    };

    if (isDirectory) {
      // For default-excluded directories, don't scan children to save time.
      // They'll be lazily loaded if the user expands them.
      if (!isDefaultExcluded) {
        node.children = await scanDirectory(
          absolutePath,
          workspaceRoot,
          excludeDirPatterns,
          excludeFilePatterns,
          depth + 1,
          cancellationToken
        );
        // Recompute parent check state based on children
        node.checkState = computeParentCheckState(node.children);
      } else {
        node.children = undefined; // Will be loaded on expand
      }
    }

    nodes.push(node);
  }

  return nodes;
}

/**
 * Lazily loads children for a directory that wasn't scanned initially
 * (e.g., a default-excluded directory that the user expanded).
 */
export async function loadChildrenForNode(
  node: FileSystemNode,
  workspaceRoot: string,
  excludeDirPatterns: string[],
  excludeFilePatterns: string[]
): Promise<void> {
  if (!node.isDirectory || node.children !== undefined) {
    return;
  }

  node.children = await scanDirectory(
    node.absolutePath,
    workspaceRoot,
    excludeDirPatterns,
    excludeFilePatterns,
    0
  );

  // If the parent is unchecked (default excluded), propagate to children
  if (node.checkState === CheckState.Unchecked) {
    setAllChildrenState(node.children, CheckState.Unchecked);
  }
}

/**
 * Computes the check state of a parent based on its children's states.
 */
export function computeParentCheckState(children: FileSystemNode[]): CheckState {
  if (children.length === 0) {
    return CheckState.Checked;
  }

  const allChecked = children.every(c => c.checkState === CheckState.Checked);
  const allUnchecked = children.every(c => c.checkState === CheckState.Unchecked);

  if (allChecked) { return CheckState.Checked; }
  if (allUnchecked) { return CheckState.Unchecked; }
  return CheckState.Indeterminate;
}

/**
 * Sets the check state for all children (and their descendants) recursively.
 */
export function setAllChildrenState(children: FileSystemNode[], state: CheckState): void {
  for (const child of children) {
    child.checkState = state;
    if (child.isDirectory && child.children) {
      setAllChildrenState(child.children, state);
    }
  }
}

/**
 * Finds a node in the tree by its absolute path.
 */
export function findNodeByPath(nodes: FileSystemNode[], absolutePath: string): FileSystemNode | undefined {
  for (const node of nodes) {
    if (node.absolutePath === absolutePath) {
      return node;
    }
    if (node.isDirectory && node.children) {
      const found = findNodeByPath(node.children, absolutePath);
      if (found) { return found; }
    }
  }
  return undefined;
}

/**
 * Finds all ancestor nodes of a given path and returns them in order
 * from root to immediate parent.
 */
export function findAncestors(nodes: FileSystemNode[], absolutePath: string): FileSystemNode[] {
  const result: FileSystemNode[] = [];
  findAncestorsRecursive(nodes, absolutePath, result);
  return result;
}

function findAncestorsRecursive(
  nodes: FileSystemNode[],
  targetPath: string,
  ancestors: FileSystemNode[]
): boolean {
  for (const node of nodes) {
    if (node.absolutePath === targetPath) {
      return true;
    }
    if (node.isDirectory && node.children && targetPath.startsWith(node.absolutePath + path.sep)) {
      ancestors.push(node);
      if (findAncestorsRecursive(node.children, targetPath, ancestors)) {
        return true;
      }
      ancestors.pop();
    }
  }
  return false;
}

/**
 * Recomputes check states for all ancestors of a given node after a toggle.
 */
export function recomputeAncestorStates(nodes: FileSystemNode[], absolutePath: string): void {
  const ancestors = findAncestors(nodes, absolutePath);
  // Process from bottom (immediate parent) to top
  for (let i = ancestors.length - 1; i >= 0; i--) {
    const ancestor = ancestors[i];
    if (ancestor.children) {
      ancestor.checkState = computeParentCheckState(ancestor.children);
    }
  }
}

/**
 * Collects all checked file paths from the tree.
 */
export function collectCheckedFiles(nodes: FileSystemNode[]): FileSystemNode[] {
  const result: FileSystemNode[] = [];
  for (const node of nodes) {
    if (node.checkState === CheckState.Unchecked) {
      continue;
    }
    if (!node.isDirectory) {
      if (node.checkState === CheckState.Checked) {
        result.push(node);
      }
    } else if (node.children) {
      result.push(...collectCheckedFiles(node.children));
    }
  }
  return result;
}

/**
 * Collects all selected nodes (files and folders) for tree rendering.
 */
export function collectSelectedNodes(nodes: FileSystemNode[]): FileSystemNode[] {
  const result: FileSystemNode[] = [];
  for (const node of nodes) {
    if (node.checkState === CheckState.Unchecked) {
      continue;
    }
    result.push(node);
    // Don't recurse — the output generator handles tree building
  }
  return result;
}
