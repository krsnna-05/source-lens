import * as TSLanguage from "tree-sitter-typescript";
import * as JSLanguage from "tree-sitter-javascript";
import * as PythonLanguage from "tree-sitter-python";

/*
 * Human-readable language label, used both for tree-sitter grammar
 * selection and as the `language` column on IndexedFile/Chunk.
 */
export function getLanguageLabel(filePath: string): string {
  if (filePath.endsWith(".tsx")) return "tsx";
  if (filePath.endsWith(".ts")) return "typescript";
  if (filePath.endsWith(".jsx")) return "jsx";
  if (filePath.endsWith(".js")) return "javascript";
  if (filePath.endsWith(".py")) return "python";
  return "unknown";
}

export function getTreeSitterLanguage(filePath: string) {
  switch (getLanguageLabel(filePath)) {
    case "typescript":
      return TSLanguage.typescript;
    case "tsx":
      return TSLanguage.tsx;
    case "javascript":
    case "jsx":
      return JSLanguage;
    case "python":
      return PythonLanguage;
    default:
      return null;
  }
}
