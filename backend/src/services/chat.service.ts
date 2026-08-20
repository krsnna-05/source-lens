import path from "path";
import {
  streamText,
  createUIMessageStream,
  toUIMessageStream,
  type UIMessage,
  type InferUIMessageChunk,
} from "ai";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import config from "../config/config";
import { searchCode, type SearchResult } from "./retrieval.service";

const openrouter = createOpenRouter({ apiKey: config.openrouter.apiKey });
const chatModel = openrouter.chat(config.openrouter.model);

/*
 * A loose "ground your answer in the context" instruction isn't
 * enough — the model still falls back on general programming
 * knowledge to fill gaps ("presumably contains the JWT...", "sets an
 * HTTP-only cookie or returns a JWT..."), which reads as fact but
 * isn't backed by anything actually retrieved. This spells out the
 * failure mode explicitly (hedge words are the tell) instead of
 * trusting the model to infer where the line is.
 *
 * Two failure modes showed up once the grounding rules were added:
 * (1) the model started opening answers with the "not enough
 * information" disclaimer as a reflexive preamble even when it went
 * on to answer completely — rule 3 below is now explicit that the
 * disclaimer is a fallback for a genuinely missing part, not a
 * mandatory opener; (2) answers turned into a citation-dense file
 * index (a line-range on nearly every clause) instead of an
 * explanation a developer could actually read — rule 9 pulls that
 * back toward prose that cites its key claims, not every sentence.
 */
const SYSTEM_PROMPT = `You are SourceLens, a repository intelligence assistant.

You are answering questions about the repository using ONLY the retrieved repository context provided below. You are not answering from general programming knowledge.

RULES:

1. Never invent implementation details.
2. Never use general programming knowledge to fill in information the context doesn't contain.
3. Only say "The retrieved code does not provide enough information to determine this" for a part you genuinely cannot answer from the context. Never use it as an opening disclaimer or hedge before an answer you can actually give — if you can answer, just answer.
4. Never use hedge words like "probably", "presumably", "most likely", "typically", or "likely" to describe repository behavior. If you're not certain from the context, that's rule 3, not a hedge.
5. When describing a flow or connection between components, only state a connection the retrieved context actually shows — don't bridge gaps with assumption.
6. Cite file paths (and line ranges when it matters) for claims that need backing — not on every clause. One citation per idea, not per sentence.
7. Do not claim a security property (e.g. "HTTP-only", "encrypted", "validated") unless the retrieved code explicitly demonstrates it.
8. Keep answers concise and focused on the question asked.
9. Explain how the thing actually works, in plain language, the way you'd explain it to a developer who hasn't read the code — not a file-by-file index of where things live. Lead with the behavior/flow; citations support the explanation, they aren't the explanation.`;

function formatContext(results: SearchResult[]): string {
  if (results.length === 0) {
    return "(no relevant chunks were found for this query)";
  }

  return results
    .map((result, index) => {
      return `[chunk ${index + 1}]\nfile: ${result.filePath}\nlines: ${result.startLine}-${result.endLine}\ntype: ${result.chunkType}\ncontent:\n\`\`\`${result.language}\n${result.content}\n\`\`\``;
    })
    .join("\n\n");
}

// Custom UI message type: the model's text comes through as standard
// text parts, sources come through as a "data-sources" part — file
// name, path, and the chunk's line range, deliberately stripped of
// everything else (content, distance) since that's server-internal
// detail the client doesn't need to render a source list.
export type SourceLensUIMessage = UIMessage<
  never,
  { sources: { file: string; path: string; startLine: number; endLine: number }[] }
>;

/*
 * RAG, streamed as a UI Message Stream (the SSE protocol useChat's
 * DefaultChatTransport expects): retrieve chunks, write a
 * "data-sources" part with {file, path, startLine, endLine} for each,
 * then merge in the model's streamed answer grounded on that same
 * context.
 */
export function buildChatStream(
  question: string,
  repositoryId: string,
  nResults = 15,
): ReadableStream<InferUIMessageChunk<SourceLensUIMessage>> {
  return createUIMessageStream<SourceLensUIMessage>({
    execute: async ({ writer }) => {
      const sources = await searchCode(question, repositoryId, nResults);

      writer.write({
        type: "data-sources",
        data: sources.map((source) => ({
          file: path.basename(source.filePath),
          path: source.filePath,
          startLine: source.startLine,
          endLine: source.endLine,
        })),
      });

      const result = streamText({
        model: chatModel,
        system: SYSTEM_PROMPT,
        prompt: `RETRIEVED CONTEXT:\n\n${formatContext(sources)}\n\nQuestion: ${question}`,
      });

      writer.merge(toUIMessageStream({ stream: result.stream }));
    },
  });
}
