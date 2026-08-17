import type { UIMessage } from "ai";

// Mirrors the "data-sources" part the backend writes before the model's
// answer (backend/src/services/chat.service.ts) — file name, path, and
// line range, nothing else.
export type SourceLensUIMessage = UIMessage<
  never,
  { sources: { file: string; path: string; startLine: number; endLine: number }[] }
>;
