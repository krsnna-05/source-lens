import { promises as fs } from "fs";

/*
 * code-chunk ships ESM-only (no CJS export condition) while this
 * backend runs as CommonJS, so it's loaded via dynamic import().
 *
 * Its package.json also has a broken top-level `types` export
 * condition that points at raw, unbuilt src/*.ts instead of
 * dist/index.d.ts — statically `import type`-ing from "code-chunk"
 * (or writing `import("code-chunk")` with a literal specifier, which
 * TS type-checks the same way) drags that unbuilt source into our
 * type-check and fails on it. Declaring the shapes we actually use
 * locally, and importing through a non-literal specifier so TS can't
 * resolve the module for typing, sidesteps both issues.
 */
type CodeChunkLineRange = { start: number; end: number };
type CodeChunk = {
  text: string;
  contextualizedText: string;
  lineRange: CodeChunkLineRange;
  context: { entities: { type: string }[] };
};
type CodeChunkBatchResult = {
  filepath: string;
  chunks: CodeChunk[] | null;
  error: Error | null;
};
type CodeChunkModule = {
  detectLanguage: (filepath: string) => string | null;
  chunkBatch: (
    files: { filepath: string; code: string }[],
    options?: { concurrency?: number },
  ) => Promise<CodeChunkBatchResult[]>;
};

const CODE_CHUNK_MODULE = "code-chunk";

async function loadCodeChunk(): Promise<CodeChunkModule> {
  return import(CODE_CHUNK_MODULE);
}

export type Chunk = {
  file: string;
  type: string;
  startLine: number;
  endLine: number;
  content: string;
  contextualizedText: string;
};

/*
 * code-chunk doesn't put a single "type" on a Chunk — a chunk can
 * contain multiple entities. We take the first entity's type as the
 * chunk's primary type, falling back to "unknown" for chunks with no
 * extracted entity (e.g. plain code between declarations).
 */
function primaryType(chunk: CodeChunk): string {
  return chunk.context.entities[0]?.type ?? "unknown";
}

function toChunk(file: string, chunk: CodeChunk): Chunk {
  return {
    file,
    type: primaryType(chunk),
    // code-chunk's lineRange is 0-indexed inclusive; our Chunk rows are 1-indexed.
    startLine: chunk.lineRange.start + 1,
    endLine: chunk.lineRange.end + 1,
    content: chunk.text,
    contextualizedText: chunk.contextualizedText,
  };
}

/*
 * Chunk every file code-chunk supports (typescript/javascript/python/
 * rust/go/java). Files it doesn't recognize are skipped; files it
 * fails to chunk are logged and skipped rather than failing the
 * whole indexing job.
 *
 * Returns `processedFiles` alongside `chunks` so callers can still
 * record an IndexedFile row for a file that was successfully read
 * but produced zero chunks (e.g. an empty file).
 */
export async function chunkRepository(
  files: string[],
): Promise<{ chunks: Chunk[]; processedFiles: string[] }> {
  const { chunkBatch, detectLanguage } = await loadCodeChunk();

  const supportedFiles = files.filter((file) => detectLanguage(file) !== null);

  if (supportedFiles.length === 0) {
    return { chunks: [], processedFiles: [] };
  }

  const fileInputs = await Promise.all(
    supportedFiles.map(async (filepath) => ({
      filepath,
      code: await fs.readFile(filepath, "utf-8"),
    })),
  );

  const results = await chunkBatch(fileInputs, { concurrency: 10 });

  const chunks: Chunk[] = [];
  const processedFiles: string[] = [];

  for (const result of results) {
    if (result.error || !result.chunks) {
      console.error(`Failed to chunk ${result.filepath}:`, result.error?.message);
      continue;
    }

    processedFiles.push(result.filepath);
    for (const chunk of result.chunks) {
      chunks.push(toChunk(result.filepath, chunk));
    }
  }

  return { chunks, processedFiles };
}
