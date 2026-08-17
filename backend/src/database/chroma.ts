import { ChromaClient, type Collection } from "chromadb";
import config from "../config/config";

const CHUNKS_COLLECTION = "chunks";

const client = new ChromaClient({
  host: config.chroma.host,
  port: config.chroma.port,
  ssl: config.chroma.ssl,
});

let chunksCollection: Collection | null = null;

/*
 * Embeddings are computed ourselves (Qwen3-Embedding-0.6B via
 * transformers.js, see indexing.service.ts), so the collection is
 * created without a Chroma-side embedding function — every write must
 * supply vectors explicitly.
 */
export async function getChunksCollection(): Promise<Collection> {
  if (!chunksCollection) {
    chunksCollection = await client.getOrCreateCollection({
      name: CHUNKS_COLLECTION,
      embeddingFunction: null,
    });
  }

  return chunksCollection;
}

export default client;
