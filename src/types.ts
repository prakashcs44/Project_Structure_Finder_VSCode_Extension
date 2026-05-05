/**
 * Core type definitions for the Project Structure Finder extension.
 */

/** Represents the check state of a tree item */
export enum CheckState {
  Checked = 'checked',
  Unchecked = 'unchecked',
  Indeterminate = 'indeterminate',
}

/** Represents a node in the file system tree */
export interface FileSystemNode {
  /** Display name of the file or folder */
  name: string;
  /** Absolute path on disk */
  absolutePath: string;
  /** Path relative to workspace root */
  relativePath: string;
  /** Whether this node is a directory */
  isDirectory: boolean;
  /** Children nodes (only for directories) */
  children?: FileSystemNode[];
  /** Current check state */
  checkState: CheckState;
  /** Whether this node was auto-excluded by default patterns */
  isDefaultExcluded: boolean;
}

/** Configuration for output generation */
export interface GeneratorConfig {
  /** Whether to include file contents in the output */
  includeFileContents: boolean;
  /** Maximum file size in bytes to include contents for */
  maxFileSizeBytes: number;
  /** Output file name */
  outputFileName: string;
}

/** Result of a file content read operation */
export interface FileContentResult {
  relativePath: string;
  content: string | null;
  skipped: boolean;
  skipReason?: string;
}

/** Stats about the generation process */
export interface GenerationStats {
  totalFiles: number;
  totalFolders: number;
  includedFiles: number;
  skippedFiles: number;
  skippedLargeFiles: number;
  skippedBinaryFiles: number;
  outputFilePath: string;
  generationTimeMs: number;
}
