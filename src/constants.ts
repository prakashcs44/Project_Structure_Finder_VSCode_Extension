/**
 * Constants and default configuration values.
 */

/** Extension identifier constants */
export const EXTENSION_ID = 'projectStructure';
export const VIEW_ID = 'projectStructureView';

/** Command identifiers */
export const Commands = {
  GENERATE: `${EXTENSION_ID}.generate`,
  TOGGLE_ITEM: `${EXTENSION_ID}.toggleItem`,
  SELECT_ALL: `${EXTENSION_ID}.selectAll`,
  DESELECT_ALL: `${EXTENSION_ID}.deselectAll`,
  TOGGLE_FILE_CONTENTS: `${EXTENSION_ID}.toggleFileContents`,
  REFRESH: `${EXTENSION_ID}.refresh`,
  RESET_DEFAULTS: `${EXTENSION_ID}.resetDefaults`,
} as const;

/** Configuration keys */
export const ConfigKeys = {
  MAX_FILE_SIZE: 'projectStructure.maxFileSize',
  OUTPUT_FILE_NAME: 'projectStructure.outputFileName',
  DEFAULT_EXCLUDE_PATTERNS: 'projectStructure.defaultExcludePatterns',
  DEFAULT_EXCLUDE_FILE_PATTERNS: 'projectStructure.defaultExcludeFilePatterns',
} as const;

/** Binary file extensions that should never have contents included */
export const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.ico', '.svg', '.bmp', '.webp', '.tiff',
  '.mp3', '.mp4', '.wav', '.avi', '.mov', '.mkv', '.flac', '.ogg', '.wmv',
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
  '.zip', '.tar', '.gz', '.rar', '.7z', '.bz2', '.xz',
  '.exe', '.dll', '.so', '.dylib', '.bin', '.dat',
  '.woff', '.woff2', '.ttf', '.eot', '.otf',
  '.sqlite', '.db', '.mdb',
  '.pyc', '.pyo', '.class', '.o', '.obj',
]);

/** Default output separator */
export const OUTPUT_SEPARATOR = '='.repeat(80);
export const OUTPUT_SECTION_SEPARATOR = '-'.repeat(80);

/** Maximum depth for tree traversal to prevent runaway recursion */
export const MAX_TREE_DEPTH = 50;
