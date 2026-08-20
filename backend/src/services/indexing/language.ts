/*
 * Human-readable language label, used as the `language` column on
 * IndexedFile/Chunk. code-chunk does its own language detection for
 * chunking purposes (see indexing/chunk.ts) — this is only for the
 * label we store.
 */
export function getLanguageLabel(filePath: string): string {
  if (filePath.endsWith(".tsx")) return "tsx";
  if (filePath.endsWith(".ts")) return "typescript";
  if (filePath.endsWith(".jsx")) return "jsx";
  if (filePath.endsWith(".js")) return "javascript";
  if (filePath.endsWith(".py")) return "python";
  if (filePath.endsWith(".go")) return "go";
  if (filePath.endsWith(".rs")) return "rust";
  if (filePath.endsWith(".java")) return "java";
  return "unknown";
}
