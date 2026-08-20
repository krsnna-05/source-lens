import { embed } from "ai";
import { createOllama } from "ai-sdk-ollama";
import config from "../../config/config";

// Native output dimension of Qwen3-Embedding-0.6B — sanity-checked
// below since a silent mismatch would poison every vector Chroma stores.
export const EMBEDDING_DIMENSIONS = 1024;

const ollamaProvider = createOllama({ baseURL: config.ollama.baseUrl });
const ollamaEmbeddingModel = ollamaProvider.textEmbeddingModel(
  config.ollama.embeddingModel,
);

const LOG_PREFIX = "[embedding:ollama]";

/*
 * Delegates to a local Ollama daemon for the actual embedding. Quiet
 * on the happy path (one line per chunk would drown everything else
 * during indexing) but logs on failure, since this call has a
 * failure surface the rest of the pipeline doesn't: daemon not
 * running, model not pulled, wrong base URL, network hiccups — none
 * of which show up until this call is actually made.
 */
async function embedText(text: string): Promise<number[]> {
  if (text.trim().length === 0) {
    console.warn(
      `${LOG_PREFIX} Empty/whitespace-only text passed in — Ollama will still be called.`,
    );
  }

  let result;
  try {
    result = await embed({ model: ollamaEmbeddingModel, value: text });
  } catch (error) {
    console.error(
      `${LOG_PREFIX} Request failed — model=${config.ollama.embeddingModel} baseURL=${config.ollama.baseUrl}`,
      error,
    );
    console.error(
      `${LOG_PREFIX} Checklist: is Ollama running (\`ollama serve\`)? Is the model pulled (\`ollama pull ${config.ollama.embeddingModel}\`)? Is Ollama reachable from this process (baseURL above)?`,
    );
    throw error;
  }

  const { embedding } = result;

  if (embedding.length !== EMBEDDING_DIMENSIONS) {
    console.error(
      `${LOG_PREFIX} Dimension mismatch — got ${embedding.length}, expected ${EMBEDDING_DIMENSIONS}. Wrong model pulled?`,
    );
    throw new Error(
      `Unexpected embedding size ${embedding.length} from Ollama, expected ${EMBEDDING_DIMENSIONS}`,
    );
  }

  return embedding;
}

// Embeds a chunk of source code as-is — this is what goes into Chroma
// at index time.
export function createEmbedding(text: string): Promise<number[]> {
  return embedText(text);
}

/*
 * Qwen3-Embedding is trained asymmetrically: queries are expected to
 * carry an explicit task instruction, documents are not. Embedding a
 * bare natural-language question the same way we embed code chunks
 * leaves the model with no signal that it's a *search query* rather
 * than another document — cosine similarity ends up dominated by
 * surface-level token overlap (a JSX button literally containing the
 * text "GitHub" outscoring the function that actually talks to
 * GitHub's API). Prefixing with the instruction template Qwen3's own
 * docs recommend fixes that without touching how documents are
 * embedded or stored.
 */
const QUERY_INSTRUCTION =
  "Given a natural language question about a codebase, retrieve source code that answers it";

export function createQueryEmbedding(query: string): Promise<number[]> {
  return embedText(`Instruct: ${QUERY_INSTRUCTION}\nQuery: ${query}`);
}
