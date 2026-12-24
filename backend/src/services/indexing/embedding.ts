import config from "../../config/config";
import {
  embedDocumentsWithOllama,
  embedQueryWithOllama,
} from "./embedding-ollama";
import {
  embedDocumentsWithVoyage,
  embedQueryWithVoyage,
} from "./embedding-voyage";

// Both supported models (voyage-code-3 default, qwen3-embedding:0.6b)
// produce 1024-dim vectors. Checked on every call: a silent mismatch
// would poison every vector Chroma stores.
export const EMBEDDING_DIMENSIONS = 1024;

const { provider } = config.embedding;

/*
 * Identifies the active embedding model. Vectors from different models
 * are not comparable, so each model gets its own Chroma collection
 * (see database/chroma.ts) — switching providers never mixes spaces.
 */
export function getEmbeddingModelId(): string {
  const model =
    provider === "voyage"
      ? config.embedding.voyage.model
      : config.ollama.embeddingModel;
  return `${provider}_${model}`.replace(/[^a-zA-Z0-9_-]/g, "_");
}

function assertDimensions(vectors: number[][]): void {
  for (const vector of vectors) {
    if (vector.length !== EMBEDDING_DIMENSIONS) {
      throw new Error(
        `Unexpected embedding size ${vector.length} from ${provider}, expected ${EMBEDDING_DIMENSIONS}`,
      );
    }
  }
}

// Embeds chunk text for storage at index time, batched where the
// provider supports it. Output order matches input order.
export async function createEmbeddings(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];

  const vectors =
    provider === "voyage"
      ? await embedDocumentsWithVoyage(texts)
      : await embedDocumentsWithOllama(texts);

  assertDimensions(vectors);
  return vectors;
}

// Embeds a natural-language question for search.
export async function createQueryEmbedding(query: string): Promise<number[]> {
  const vector =
    provider === "voyage"
      ? await embedQueryWithVoyage(query)
      : await embedQueryWithOllama(query);

  assertDimensions([vector]);
  return vector;
}
