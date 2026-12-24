import type { UIMessage } from "ai";

// Mirrors the "data-sources" part the backend writes before the model's
// answer (backend/src/services/chat.service.ts): every retrieved chunk,
// keyed by the citation number the model writes as [id] in its text.
export type ChatSource = {
  id: number;
  file: string;
  path: string;
  startLine: number;
  endLine: number;
  chunkType: string;
  snippet: string;
};

export type SourceLensUIMessage = UIMessage<never, { sources: ChatSource[] }>;

// "[3]" or a grouped "[1, 4]" — same shape the backend validates.
const CITATION_PATTERN = /\[(\d+(?:\s*,\s*\d+)*)\]/g;
const CODE_SEGMENT_PATTERN = /(```[\s\S]*?```|`[^`\n]*`)/;

export const CITATION_HREF_PREFIX = "#cite-";

function parseIds(group: string): number[] {
  return group.split(",").map((raw) => Number(raw.trim()));
}

/** Distinct citation ids that exist in `sources`, in order of first appearance. */
export function extractCitedIds(text: string, sources: ChatSource[]): number[] {
  const valid = new Set(sources.map((source) => source.id));
  const cited: number[] = [];

  for (const match of text.matchAll(CITATION_PATTERN)) {
    for (const id of parseIds(match[1])) {
      if (valid.has(id) && !cited.includes(id)) cited.push(id);
    }
  }
  return cited;
}

/*
 * Rewrites valid "[n]" markers into markdown links ("[n](#cite-n)") so
 * react-markdown hands them to the `a` renderer, which swaps in a
 * citation chip. Markers that don't match a retrieved chunk are left as
 * plain text, and fenced/inline code is skipped so `arr[1]` stays code.
 */
export function linkifyCitations(text: string, sources: ChatSource[]): string {
  if (sources.length === 0) return text;
  const valid = new Set(sources.map((source) => source.id));

  return text
    .split(CODE_SEGMENT_PATTERN)
    .map((segment, index) => {
      if (index % 2 === 1) return segment; // captured code segment
      return segment.replace(CITATION_PATTERN, (whole, group: string) => {
        const ids = parseIds(group);
        if (!ids.every((id) => valid.has(id))) return whole;
        return ids.map((id) => `[${id}](${CITATION_HREF_PREFIX}${id})`).join("");
      });
    })
    .join("");
}
