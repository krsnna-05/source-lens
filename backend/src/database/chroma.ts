import { ChromaClient, type Collection } from "chromadb";
import config from "../config/config";
import { getEmbeddingModelId } from "../services/indexing/embedding";

const client = new ChromaClient({
  host: config.chroma.host,
  port: config.chroma.port,
  ssl: config.chroma.ssl,
});

let chunksCollection: Collection | null = null;

/*
 * Embeddings are computed ourselves (see services/indexing/embedding.ts),
 * so the collection is created without a Chroma-side embedding function
 * — every write must supply vectors explicitly. The collection name
 * includes the embedding model: vectors from different models live in
 * different spaces and must never be searched together.
 */
export async function getChunksCollection(): Promise<Collection> {
  if (!chunksCollection) {
    chunksCollection = await client.getOrCreateCollection({
      name: `chunks_${getEmbeddingModelId()}`,
      embeddingFunction: null,
    });
  }

  return chunksCollection;
}

export default client;
