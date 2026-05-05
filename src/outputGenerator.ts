/**
 * Output file generator.
 * Builds the tree-like structure text and optional file contents sections.
 */

import * as fs from 'fs';
import * as path from 'path';
import { FileSystemNode, CheckState, GeneratorConfig, GenerationStats } from './types';
import { BINARY_EXTENSIONS, OUTPUT_SEPARATOR, OUTPUT_SECTION_SEPARATOR } from './constants';

/**
 * Generates the output text file from the selected tree nodes.
 */
export async function generateOutputFile(
  rootNodes: FileSystemNode[],
  workspaceRoot: string,
  config: GeneratorConfig
): Promise<GenerationStats> {
  const startTime = Date.now();
  const stats: GenerationStats = {
    totalFiles: 0,
    totalFolders: 0,
    includedFiles: 0,
    skippedFiles: 0,
    skippedLargeFiles: 0,
    skippedBinaryFiles: 0,
    outputFilePath: path.join(workspaceRoot, config.outputFileName),
    generationTimeMs: 0,
  };

  const lines: string[] = [];

  // Header
  const projectName = path.basename(workspaceRoot);
  lines.push(OUTPUT_SEPARATOR);
  lines.push(`  PROJECT STRUCTURE: ${projectName}`);
  lines.push(`  Generated: ${new Date().toISOString()}`);
  lines.push(`  File Contents: ${config.includeFileContents ? 'Included' : 'Not Included'}`);
  lines.push(OUTPUT_SEPARATOR);
  lines.push('');

  // Section 1: Directory Tree
  lines.push('📁 DIRECTORY TREE');
  lines.push(OUTPUT_SECTION_SEPARATOR);
  lines.push(`${projectName}/`);
  buildTreeLines(rootNodes, '', lines, stats);
  lines.push('');

  // Section 2: File Contents (if enabled)
  if (config.includeFileContents) {
    lines.push('');
    lines.push(OUTPUT_SEPARATOR);
    lines.push('  FILE CONTENTS');
    lines.push(OUTPUT_SEPARATOR);
    lines.push('');
    await appendFileContents(rootNodes, lines, config, stats);
  }

  // Footer with stats
  lines.push('');
  lines.push(OUTPUT_SEPARATOR);
  lines.push('  SUMMARY');
  lines.push(OUTPUT_SECTION_SEPARATOR);
  lines.push(`  Folders:              ${stats.totalFolders}`);
  lines.push(`  Total Files:          ${stats.totalFiles}`);
  lines.push(`  Included Files:       ${stats.includedFiles}`);
  lines.push(`  Skipped (excluded):   ${stats.skippedFiles}`);
  lines.push(`  Skipped (too large):  ${stats.skippedLargeFiles}`);
  lines.push(`  Skipped (binary):     ${stats.skippedBinaryFiles}`);
  lines.push(OUTPUT_SEPARATOR);

  // Write file
  const content = lines.join('\n');
  await fs.promises.writeFile(stats.outputFilePath, content, 'utf-8');

  stats.generationTimeMs = Date.now() - startTime;
  return stats;
}

/**
 * Builds tree lines recursively (similar to `tree` command output).
 */
function buildTreeLines(
  nodes: FileSystemNode[],
  prefix: string,
  lines: string[],
  stats: GenerationStats
): void {
  // Filter to only selected/partial nodes
  const visibleNodes = nodes.filter(
    n => n.checkState === CheckState.Checked || n.checkState === CheckState.Indeterminate
  );

  for (let i = 0; i < visibleNodes.length; i++) {
    const node = visibleNodes[i];
    const isLast = i === visibleNodes.length - 1;
    const connector = isLast ? '└── ' : '├── ';
    const childPrefix = isLast ? '    ' : '│   ';

    if (node.isDirectory) {
      stats.totalFolders++;
      lines.push(`${prefix}${connector}📁 ${node.name}/`);
      if (node.children) {
        buildTreeLines(node.children, prefix + childPrefix, lines, stats);
      }
    } else {
      stats.totalFiles++;
      lines.push(`${prefix}${connector}📄 ${node.name}`);
    }
  }
}

/**
 * Appends file contents sections for all checked files.
 */
async function appendFileContents(
  nodes: FileSystemNode[],
  lines: string[],
  config: GeneratorConfig,
  stats: GenerationStats
): Promise<void> {
  for (const node of nodes) {
    if (node.checkState === CheckState.Unchecked) { continue; }

    if (!node.isDirectory && node.checkState === CheckState.Checked) {
      await appendSingleFileContent(node, lines, config, stats);
    } else if (node.isDirectory && node.children) {
      await appendFileContents(node.children, lines, config, stats);
    }
  }
}

/**
 * Appends the content of a single file, with safety checks.
 */
async function appendSingleFileContent(
  node: FileSystemNode,
  lines: string[],
  config: GeneratorConfig,
  stats: GenerationStats
): Promise<void> {
  const ext = path.extname(node.name).toLowerCase();
  stats.includedFiles++;

  // Skip binary files
  if (BINARY_EXTENSIONS.has(ext)) {
    stats.skippedBinaryFiles++;
    lines.push(OUTPUT_SECTION_SEPARATOR);
    lines.push(`📄 ${node.relativePath}`);
    lines.push(`   [Binary file — contents not included]`);
    lines.push('');
    return;
  }

  // Check file size
  try {
    const fileStat = await fs.promises.stat(node.absolutePath);
    if (fileStat.size > config.maxFileSizeBytes) {
      stats.skippedLargeFiles++;
      const sizeKB = Math.round(fileStat.size / 1024);
      lines.push(OUTPUT_SECTION_SEPARATOR);
      lines.push(`📄 ${node.relativePath}`);
      lines.push(`   [File too large: ${sizeKB} KB — max: ${config.maxFileSizeBytes / 1024} KB]`);
      lines.push('');
      return;
    }

    const content = await fs.promises.readFile(node.absolutePath, 'utf-8');
    lines.push(OUTPUT_SECTION_SEPARATOR);
    lines.push(`📄 ${node.relativePath}`);
    lines.push(OUTPUT_SECTION_SEPARATOR);
    lines.push(content);
    lines.push('');
  } catch {
    lines.push(OUTPUT_SECTION_SEPARATOR);
    lines.push(`📄 ${node.relativePath}`);
    lines.push(`   [Error reading file]`);
    lines.push('');
  }
}
