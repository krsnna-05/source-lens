import { AutoModel, AutoTokenizer } from "@huggingface/transformers";

// Native output dimension of Qwen3-Embedding-0.6B — sanity-checked
// below since a silent mismatch would poison every vector Chroma stores.
export const EMBEDDING_DIMENSIONS = 1024;

// The tokenizer config is identical between the two repos, so it loads
// fine from the original. The weights don't: Qwen/Qwen3-Embedding-0.6B
// only ships safetensors/PyTorch weights, which @huggingface/transformers
// (onnxruntime-based) can't run — it needs an ONNX export, which only
// exists on this onnx-community mirror (transformers.js's own org,
// built for this exact use case).
const TOKENIZER_MODEL_ID = "Qwen/Qwen3-Embedding-0.6B";
const EMBEDDING_MODEL_ID = "onnx-community/Qwen3-Embedding-0.6B-ONNX";

let tokenizer: Awaited<ReturnType<typeof AutoTokenizer.from_pretrained>>;
let embeddingModel: Awaited<ReturnType<typeof AutoModel.from_pretrained>>;

export async function initModels() {
  tokenizer = await AutoTokenizer.from_pretrained(TOKENIZER_MODEL_ID);
  // q8: quantized weights (~600MB vs ~2.4GB fp32) — good speed/size
  // trade-off for local indexing; revisit if embedding quality suffers.
  embeddingModel = await AutoModel.from_pretrained(EMBEDDING_MODEL_ID, {
    dtype: "q8",
  });
}

// Also used by the chunking pipeline to size chunks against MAX_TOKENS
// before any embedding call happens — same tokenizer, same counts.
export function countToken(content: string) {
  return tokenizer.encode(content).length;
}

/*
 * Qwen3-Embedding is decoder-only (causal attention): earlier tokens
 * never attended to later ones, so mean-pooling across all tokens
 * (the usual move for encoder models) doesn't apply. The last
 * token attended to the whole sequence causally, so its hidden
 * state is the one used as the sentence embedding.
 */
export async function createEmbedding(text: string): Promise<number[]> {
  const inputs = await tokenizer(text, { truncation: true });

  const { last_hidden_state } = await embeddingModel(inputs);
  const [batchSize, seqLen, hiddenSize] = last_hidden_state.dims;

  if (batchSize !== 1) {
    throw new Error("createEmbedding expects exactly one input at a time");
  }

  if (hiddenSize !== EMBEDDING_DIMENSIONS) {
    throw new Error(
      `Unexpected embedding size ${hiddenSize}, expected ${EMBEDDING_DIMENSIONS}`,
    );
  }

  const lastTokenStart = (seqLen - 1) * hiddenSize;
  const pooled = (last_hidden_state.data as Float32Array).slice(
    lastTokenStart,
    lastTokenStart + hiddenSize,
  );

  // L2-normalize so cosine similarity reduces to a dot product —
  // matches how Chroma compares vectors in the chunks collection.
  let normSquared = 0;
  for (let i = 0; i < pooled.length; i++) {
    normSquared += pooled[i] * pooled[i];
  }
  const norm = Math.sqrt(normSquared);

  return Array.from(pooled, (value) => value / norm);
}
