// Matches "[3]" and grouped forms like "[1, 4]" — the inline markers the
// model is told to emit after a claim (see SYSTEM_PROMPT in chat.service).
const CITATION_PATTERN = /\[(\d+(?:\s*,\s*\d+)*)\]/g;

export type CitationSummary = {
  /** Distinct valid chunk numbers, in order of first appearance. */
  cited: number[];
  /** Numbers the model used that don't exist in the retrieved context. */
  invalid: number[];
};

export function summarizeCitations(text: string, chunkCount: number): CitationSummary {
  const cited: number[] = [];
  const invalid: number[] = [];

  for (const match of text.matchAll(CITATION_PATTERN)) {
    for (const raw of match[1].split(",")) {
      const id = Number(raw.trim());
      const bucket = id >= 1 && id <= chunkCount ? cited : invalid;
      if (!bucket.includes(id)) bucket.push(id);
    }
  }

  return { cited, invalid };
}
