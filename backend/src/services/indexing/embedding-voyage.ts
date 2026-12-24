import config from "../../config/config";

const LOG_PREFIX = "[embedding:voyage]";
const VOYAGE_URL = "https://api.voyageai.com/v1/embeddings";
const BATCH_SIZE = 32;
const MAX_ATTEMPTS = 6;

type InputType = "document" | "query";

type VoyageResponse = {
  data: { embedding: number[]; index: number }[];
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function retryDelayMs(response: Response, attempt: number): number {
  const retryAfter = Number(response.headers.get("retry-after"));
  if (retryAfter > 0) return retryAfter * 1000;
  return Math.min(60_000, 5_000 * 2 ** attempt);
}

/*
 * One Voyage request, retried on rate limits (429) and server errors
 * (5xx). Voyage accounts without billing details have very low
 * request/token limits, so 429s are expected during indexing, not
 * exceptional. The API key is never logged.
 */
async function requestEmbeddings(
  input: string[],
  inputType: InputType,
): Promise<number[][]> {
  const { apiKey, model } = config.embedding.voyage;
  if (!apiKey) {
    throw new Error("VOYAGE_API_KEY is not set");
  }

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const response = await fetch(VOYAGE_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ input, model, input_type: inputType }),
    });

    if (response.ok) {
      const body = (await response.json()) as VoyageResponse;
      return body.data
        .sort((a, b) => a.index - b.index)
        .map((item) => item.embedding);
    }

    const retryable = response.status === 429 || response.status >= 500;
    if (!retryable || attempt === MAX_ATTEMPTS - 1) {
      const detail = await response.text();
      console.error(
        `${LOG_PREFIX} Request failed — status=${response.status} model=${model}: ${detail.slice(0, 300)}`,
      );
      throw new Error(
        `Voyage embedding request failed (${response.status}): ${detail.slice(0, 200)}`,
      );
    }

    const delay = retryDelayMs(response, attempt);
    console.warn(
      `${LOG_PREFIX} status=${response.status}, retrying in ${Math.round(delay / 1000)}s (attempt ${attempt + 1}/${MAX_ATTEMPTS})`,
    );
    await sleep(delay);
  }

  throw new Error("Voyage embedding request exhausted retries");
}

export async function embedDocumentsWithVoyage(
  texts: string[],
): Promise<number[][]> {
  const vectors: number[][] = [];
  for (let start = 0; start < texts.length; start += BATCH_SIZE) {
    const batch = texts.slice(start, start + BATCH_SIZE);
    vectors.push(...(await requestEmbeddings(batch, "document")));
  }
  return vectors;
}

export async function embedQueryWithVoyage(query: string): Promise<number[]> {
  const [vector] = await requestEmbeddings([query], "query");
  return vector;
}
