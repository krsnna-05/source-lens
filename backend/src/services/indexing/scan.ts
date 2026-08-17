import { scanDirectory } from "../../utils/file-scanner";

export async function scanRepository(
  localPath: string,
): Promise<{ files: string[]; count: number }> {
  console.log(`Scanning repository at: ${localPath}`);
  const files = await scanDirectory(localPath);
  return { files, count: files.length };
}
