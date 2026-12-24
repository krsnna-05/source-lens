import { embed } from "ai";
import { createOllama } from "ai-sdk-ollama";
import config from "../../config/config";

const LOG_PREFIX = "[embedding:ollama]";

const ollamaProvider = createOllama({ baseURL: config.ollama.baseUrl });
const ollamaEmbeddingModel = ollamaProvider.textEmbeddingModel(
  config.ollama.embeddingModel,
);

/*
 * Qwen3-Embedding is trained asymmetrically: queries are expected to
 * carry an explicit task instruction, documents are not. Without it,
 * cosine similarity is dominated by surface-level token overlap.
 */
const QUERY_INSTRUCTION =
  "Given a natural language question about a codebase, retrieve source code that answers it";

async function embedText(text: string): Promise<number[]> {
  try {
    const { embedding } = await embed({ model: ollamaEmbeddingModel, value: text });
    return embedding;
  } catch (error) {
    console.error(
      `${LOG_PREFIX} Request failed — model=${config.ollama.embeddingModel} baseURL=${config.ollama.baseUrl}`,
      error,
    );
    console.error(
      `${LOG_PREFIX} Checklist: is Ollama running (\`ollama serve\`)? Is the model pulled (\`ollama pull ${config.ollama.embeddingModel}\`)?`,
    );
    throw error;
  }
}

export async function embedDocumentsWithOllama(
  texts: string[],
): Promise<number[][]> {
  const vectors: number[][] = [];
  for (const text of texts) {
    vectors.push(await embedText(text));
  }
  return vectors;
}

export function embedQueryWithOllama(query: string): Promise<number[]> {
  return embedText(`Instruct: ${QUERY_INSTRUCTION}\nQuery: ${query}`);
}
