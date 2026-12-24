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
import { summarizeCitations } from "../utils/citations";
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
6. Cite the context chunks that back your claims using their number in square brackets, e.g. [2] or [2][5], placed right after the claim. Use ONLY numbers that appear in the context — never invent one, and never write file paths or line numbers as a substitute. Cite the key claims, not every clause: one citation per idea, not per sentence. A claim with no supporting chunk should not be made (see rule 3).
7. Do not claim a security property (e.g. "HTTP-only", "encrypted", "validated") unless the retrieved code explicitly demonstrates it.
8. Keep answers concise and focused on the question asked.
9. Explain how the thing actually works, in plain language, the way you'd explain it to a developer who hasn't read the code — not a file-by-file index of where things live. Lead with the behavior/flow; citations support the explanation, they aren't the explanation.`;

function formatContext(results: SearchResult[]): string {
  if (results.length === 0) {
    return "(no relevant chunks were found for this query)";
  }

  // The header number is the citation id the model echoes back as [n];
  // it is the 1-based position in `results`, which is also the id
  // sent to the client in the "data-sources" part.
  return results
    .map((result, index) => {
      return `[${index + 1}]\nfile: ${result.filePath}\nlines: ${result.startLine}-${result.endLine}\ntype: ${result.chunkType}\ncontent:\n\`\`\`${result.language}\n${result.content}\n\`\`\``;
    })
    .join("\n\n");
}

const MAX_SNIPPET_CHARS = 1500;

export type ChatSource = {
  /** Citation number: the model writes [id] and the client resolves it here. */
  id: number;
  file: string;
  path: string;
  startLine: number;
  endLine: number;
  chunkType: string;
  /** Truncated chunk text, for previewing a citation without another request. */
  snippet: string;
};

// Custom UI message type: the model's text comes through as standard
// text parts, and every retrieved chunk comes through as a single
// "data-sources" part keyed by citation id. The client decides which
// ones to show by resolving the [n] markers in the answer text.
export type SourceLensUIMessage = UIMessage<never, { sources: ChatSource[] }>;

function toChatSource(result: SearchResult, index: number): ChatSource {
  console.log("Hello World");
  console.log("Hello World 2");

  return {
    id: index + 1,
    file: path.basename(result.filePath),
    path: result.filePath,
    startLine: result.startLine,
    endLine: result.endLine,
    chunkType: result.chunkType,
    snippet: result.content.slice(0, MAX_SNIPPET_CHARS),
  };
}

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
        data: sources.map(toChatSource),
      });

      const result = streamText({
        model: chatModel,
        system: SYSTEM_PROMPT,
        prompt: `RETRIEVED CONTEXT:\n\n${formatContext(sources)}\n\nQuestion: ${question}`,
        onEnd: ({ text }) => {
          const { cited, invalid } = summarizeCitations(text, sources.length);
          console.log(
            `[chat] repo=${repositoryId} retrieved=${sources.length} cited=[${cited}] invalid=[${invalid}]`,
          );
        },
      });

      writer.merge(toUIMessageStream({ stream: result.stream }));
    },
  });
}
