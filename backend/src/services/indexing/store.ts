import { promises as fs } from "fs";
import path from "path";
import { createHash, randomUUID } from "crypto";
import prisma from "../../database/prisma";
import { Prisma } from "../../generated/prisma/client";
import { getChunksCollection } from "../../database/chroma";
import { getLanguageLabel } from "./language";
import type { Chunk } from "./chunk";

export type EmbeddedChunk = Chunk & { embedding: number[] };

// Batched to avoid one network round trip per chunk, both to Postgres
// and to Chroma.
const BATCH_SIZE = 500;

/*
 * Persist parsed files + embedded chunks for one repository.
 *
 * We don't do incremental indexing yet (see indexRepository — every
 * run re-clones and re-parses from scratch), so this run's results
 * fully replace the previous ones. Deleting IndexedFile rows cascades
 * to their Chunk rows via the file_id FK (onDelete: Cascade), so it
 * clears Postgres for this repository in one step. Chroma has no such
 * cascade, so its old vectors are cleared explicitly below.
 */
export async function storeIndexResults(
  repositoryId: string,
  localPath: string,
  parsedFiles: Array<{ file: string; ast: any }>,
  chunks: EmbeddedChunk[],
): Promise<void> {
  await prisma.indexedFile.deleteMany({ where: { repositoryId } });

  // Assign ids ourselves so we can createMany the files in one round trip
  // instead of one INSERT per file (createMany doesn't return rows).
  const fileRecordsByPath = new Map<string, { id: string; language: string }>();
  const fileRows: Prisma.IndexedFileCreateManyInput[] = [];

  for (const { file } of parsedFiles) {
    const content = await fs.readFile(file, "utf-8");
    const stat = await fs.stat(file);
    const language = getLanguageLabel(file);
    const blobSha = createHash("sha1").update(content).digest("hex");
    const id = randomUUID();

    fileRows.push({
      id,
      repositoryId,
      path: path.relative(localPath, file),
      blobSha,
      language,
      sizeBytes: stat.size,
      content,
      indexedAt: new Date(),
    });

    fileRecordsByPath.set(file, { id, language });
  }

  if (fileRows.length > 0) {
    await prisma.indexedFile.createMany({ data: fileRows });
  }

  // Chunk metadata (everything but the vector) lives in Postgres, keyed
  // to the same id used in Chroma below — Postgres is the source of
  // truth for relational queries/joins, Chroma only ever holds
  // id + embedding + enough metadata to filter search results.
  const chunkRows: Prisma.ChunkCreateManyInput[] = [];
  // Parallel to chunkRows (same index per row) — kept separate because
  // embeddings never touch Postgres, only Chroma.
  const chunkEmbeddings: number[][] = [];

  for (const chunk of chunks) {
    const fileRecord = fileRecordsByPath.get(chunk.file);

    if (!fileRecord) {
      console.warn(`[${repositoryId}] No indexed file for chunk`, chunk.file);
      continue;
    }

    chunkRows.push({
      id: randomUUID(),
      repositoryId,
      fileId: fileRecord.id,
      content: chunk.content,
      filePath: path.relative(localPath, chunk.file),
      language: fileRecord.language,
      chunkType: chunk.type,
      startLine: chunk.startLine,
      endLine: chunk.endLine,
    });
    chunkEmbeddings.push(chunk.embedding);
  }

  if (chunkRows.length > 0) {
    await prisma.chunk.createMany({ data: chunkRows });
  }

  // Chroma is a separate store from Postgres, so a re-index has to
  // explicitly clear this repository's old vectors before writing the
  // new ones (Postgres gets this for free via the file_id FK cascade).
  const collection = await getChunksCollection();
  await collection.delete({ where: { repository_id: repositoryId } });

  for (let i = 0; i < chunkRows.length; i += BATCH_SIZE) {
    const batch = chunkRows.slice(i, i + BATCH_SIZE);
    const batchEmbeddings = chunkEmbeddings.slice(i, i + BATCH_SIZE);

    await collection.upsert({
      ids: batch.map((row) => row.id as string),
      embeddings: batchEmbeddings,
      documents: batch.map((row) => row.content),
      metadatas: batch.map((row) => ({
        repository_id: repositoryId,
        file_id: row.fileId,
        file_path: row.filePath,
        language: row.language,
        chunk_type: row.chunkType,
        start_line: row.startLine,
        end_line: row.endLine,
      })),
    });
  }

  console.log(
    `[${repositoryId}] Stored ${fileRecordsByPath.size} files and ${chunkRows.length} chunks`,
  );
}
