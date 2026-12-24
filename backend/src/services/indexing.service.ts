import { promises as fs } from "fs";
import path from "path";
import prisma from "../database/prisma";
import { PROGRESS_STAGES } from "../utils/progress";
import { cloneRepository } from "./indexing/clone";
import { scanRepository } from "./indexing/scan";
import { chunkRepository } from "./indexing/chunk";
import { createEmbeddings } from "./indexing/embedding";
import { storeIndexResults, type EmbeddedChunk } from "./indexing/store";

export { scanRepository } from "./indexing/scan";
export { chunkRepository } from "./indexing/chunk";
export { createEmbeddings, createQueryEmbedding } from "./indexing/embedding";

const REPOS_DIR = path.join(process.cwd(), ".repos");

/*
 * Debug aid: one line per file with how many chunks it produced, so
 * an unexpectedly high/low count for a specific file is visible
 * right in the logs instead of having to query Postgres/Chroma after
 * the fact.
 */
function logChunksPerFile(
  repositoryId: string,
  localPath: string,
  chunks: EmbeddedChunk[],
): void {
  const countsByFile = new Map<string, number>();

  for (const chunk of chunks) {
    const relativePath = path.relative(localPath, chunk.file);
    countsByFile.set(relativePath, (countsByFile.get(relativePath) ?? 0) + 1);
  }

  const sortedEntries = [...countsByFile.entries()].sort(([a], [b]) =>
    a.localeCompare(b),
  );

  console.log(`[${repositoryId}] Chunks per file (${sortedEntries.length} files):`);
  for (const [file, count] of sortedEntries) {
    console.log(`[${repositoryId}]   ${file}: ${count} chunk${count === 1 ? "" : "s"}`);
  }
}

async function updateProgress(
  repositoryId: string,
  status: keyof typeof PROGRESS_STAGES,
) {
  const stage = PROGRESS_STAGES[status];
  await prisma.repository.update({
    where: { id: repositoryId },
    data: { status: stage.status, progress: stage.progress },
  });
}

export async function indexRepository(repositoryId: string) {
  try {
    const repository = await prisma.repository.findUnique({
      where: { id: repositoryId },
      include: { user: true },
    });

    if (!repository) {
      throw new Error(`Repository not found: ${repositoryId}`);
    }

    await updateProgress(repositoryId, "cloning");
    console.log(`[${repositoryId}] Status: cloning (10%)`);

    await fs.mkdir(REPOS_DIR, { recursive: true });
    const localPath = path.join(REPOS_DIR, repository.owner, repository.name);

    // Remove existing repo if it exists
    try {
      await fs.rm(localPath, { recursive: true, force: true });
    } catch {
      // Ignore errors if directory doesn't exist
    }

    await cloneRepository(
      repository.url,
      localPath,
      repository.user.accessToken,
    );

    await prisma.repository.update({
      where: { id: repositoryId },
      data: { localPath },
    });

    await updateProgress(repositoryId, "scanning");
    console.log(`[${repositoryId}] Status: scanning (25%)`);

    const { files, count } = await scanRepository(localPath);
    console.log(`[${repositoryId}] Found ${count} source files`);

    await updateProgress(repositoryId, "chunking");
    console.log(`[${repositoryId}] Status: chunking (60%)`);

    // code-chunk parses and chunks in one step, so there's no separate
    // "parsing" stage anymore.
    const { chunks, processedFiles } = await chunkRepository(files);
    console.log(
      `[${repositoryId}] Chunked ${processedFiles.length} files into ${chunks.length} chunks`,
    );

    await updateProgress(repositoryId, "embedding");
    console.log(`[${repositoryId}] Status: embedding (85%)`);

    // The stored chunk.content stays raw code (used for citations/
    // display) — contextualizedText (scope/signature/imports) is only
    // used as the embedding input, for better semantic grounding.
    const embeddings = await createEmbeddings(
      chunks.map((chunk) => chunk.contextualizedText),
    );
    const embeddedChunks: EmbeddedChunk[] = chunks.map((chunk, index) => ({
      ...chunk,
      embedding: embeddings[index],
    }));
    console.log(`[${repositoryId}] Embedded ${embeddedChunks.length} chunks`);
    logChunksPerFile(repositoryId, localPath, embeddedChunks);

    await updateProgress(repositoryId, "storing");
    console.log(`[${repositoryId}] Status: storing (95%)`);

    await storeIndexResults(
      repositoryId,
      localPath,
      processedFiles,
      embeddedChunks,
    );

    await updateProgress(repositoryId, "ready");
    console.log(`[${repositoryId}] Status: ready (100%)`);

    await prisma.repository.update({
      where: { id: repositoryId },
      data: { lastIndexedAt: new Date() },
    });
  } catch (error) {
    const errorMessage =
      error instanceof Error ? error.message : "Unknown error occurred";
    console.error(`[${repositoryId}] Error:`, errorMessage);

    await prisma.repository.update({
      where: { id: repositoryId },
      data: {
        status: "failed",
        progress: 0,
        lastError: errorMessage,
      },
    });

    throw error;
  }
}
