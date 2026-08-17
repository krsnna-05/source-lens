import { promises as fs } from "fs";
import Parser from "tree-sitter";
import { getTreeSitterLanguage } from "./language";

function parseContent(content: string, filePath: string) {
  const parser = new Parser();
  const language = getTreeSitterLanguage(filePath);

  if (!language) return null;

  parser.setLanguage(language);
  return parser.parse(content);
}

export async function parseRepository(files: string[]) {
  if (files.length === 0) return [];

  const supportedExtensions = ["tsx", "jsx", "ts", "js", "py"];
  const parsedFiles: Array<{ file: string; ast: any }> = [];

  const filteredFiles = files.filter((file) => {
    const ext = file.split(".").pop()?.toLowerCase();
    return !!ext && supportedExtensions.includes(ext);
  });

  if (filteredFiles.length === 0) return [];

  for (const file of filteredFiles) {
    try {
      const content = await fs.readFile(file, "utf-8");
      const ast = parseContent(content, file);

      if (ast) {
        parsedFiles.push({ file, ast });
      } else {
        console.log(`⊘ Unsupported format: ${file}`);
      }
    } catch (error) {
      console.error(`✗ Failed to parse ${file}:`, error);
    }
  }

  return parsedFiles;
}
