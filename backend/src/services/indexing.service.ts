import { promises as fs } from "fs";
import path from "path";
import prisma from "../database/prisma";
import { PROGRESS_STAGES } from "../utils/progress";
import { cloneRepository } from "./indexing/clone";
import { scanRepository } from "./indexing/scan";
import { parseRepository } from "./indexing/parse";
import { chunkRepo } from "./indexing/chunk";
import { initModels, createEmbedding } from "./indexing/embedding";
import { storeIndexResults, type EmbeddedChunk } from "./indexing/store";

export { scanRepository } from "./indexing/scan";
export { parseRepository } from "./indexing/parse";
export { chunkRepo, createChunk } from "./indexing/chunk";
export { initModels, createEmbedding } from "./indexing/embedding";

const REPOS_DIR = path.join(process.cwd(), ".repos");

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

    await initModels();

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

    await updateProgress(repositoryId, "parsing");
    console.log(`[${repositoryId}] Status: parsing (45%)`);

    const parsedFiles = await parseRepository(files);
    console.log(`[${repositoryId}] Parsed ${parsedFiles.length} files`);

    await updateProgress(repositoryId, "chunking");
    console.log(`[${repositoryId}] Status: chunking (60%)`);

    const chunks = chunkRepo(parsedFiles);

    await updateProgress(repositoryId, "embedding");
    console.log(`[${repositoryId}] Status: embedding (85%)`);

    const embeddedChunks: EmbeddedChunk[] = [];
    for (const chunk of chunks) {
      const embedding = await createEmbedding(chunk.content);
      embeddedChunks.push({ ...chunk, embedding });
    }
    console.log(`[${repositoryId}] Embedded ${embeddedChunks.length} chunks`);

    await updateProgress(repositoryId, "storing");
    console.log(`[${repositoryId}] Status: storing (95%)`);

    await storeIndexResults(
      repositoryId,
      localPath,
      parsedFiles,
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
