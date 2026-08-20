# code-chunk integration — replace the custom chunker

## Context

The indexing pipeline (`backend/src/services/indexing.service.ts`) currently runs:

```
clone → scan → parse (tree-sitter AST, ts/tsx/js/jsx/py only) → chunk (hand-rolled
tree-sitter chunker in indexing/chunk.ts) → embed → store
```

A prior change added `indexing/codechunk-debug.ts`, an evaluation-only step that ran
the `code-chunk` npm package (AST-aware chunking with richer context: scope chain,
imports, siblings, entity signatures) alongside the real pipeline, purely to log
comparison stats. This spec promotes `code-chunk` to be the real pipeline: its
output is what gets stored in Postgres/Chroma and used to answer chat questions.

## Goals

- Replace the custom tree-sitter parser + chunker with `code-chunk`.
- Support all six languages `code-chunk` handles (adds `.go`/`.rs`/`.java`, which
  `scanRepository` already scans but the old `parse.ts` silently dropped).
- Embed `chunk.contextualizedText` (scope/signature/imports-enriched) instead of the
  current manual `File: ...\nType: ...\n\n<content>` prefix. The `content` stored in
  Postgres/Chroma stays raw `chunk.text`, unchanged in spirit from today.
- Remove now-dead code and dependencies cleanly (no orphaned tree-sitter grammars,
  no unused tokenizer).

## Non-goals

- No Postgres/Chroma schema changes. `Chunk.chunkType` keeps its existing `String`
  column; the value it holds changes (from tree-sitter node type, e.g.
  `function_declaration`, to code-chunk's primary entity type, e.g. `function`).
- No changes to `retrieval.service.ts` or `chat.service.ts` — they already consume
  `Chunk` rows generically by `content`/`filePath`/`chunkType`/`startLine`/`endLine`
  and need no changes to keep working against the new data.
- No re-tuning of chunk size limits — use code-chunk's defaults (`maxChunkSize:
  1500` bytes, `contextMode: 'full'`) rather than trying to match the old
  `MAX_TOKENS = 700` token budget.
- No incremental/partial re-indexing — out of scope, pipeline still fully
  re-indexes per run as it does today.

## Design

### Pipeline shape

`indexRepository` in `indexing.service.ts` drops the standalone "parsing" stage —
code-chunk parses internally as part of chunking, so there's no separate tree-sitter
parse step to gate progress on. New sequence:

```
clone → scan → chunk (code-chunk) → embed → store
```

The `"parsing"` `RepositoryStatus` enum value and its `PROGRESS_STAGES` entry are
left in place (no migration needed — an enum value doesn't have to be used every
run) but `indexRepository` no longer calls `updateProgress(repositoryId, "parsing")`.

### `indexing/chunk.ts` — rewritten in place

Same module path (so `store.ts`'s `import type { Chunk } from "./chunk"` needs no
change), entirely new implementation backed by `code-chunk`:

```ts
export type Chunk = {
  file: string;
  type: string;              // chunk.context.entities[0]?.type ?? "unknown"
  startLine: number;          // code-chunk's lineRange.start + 1 (0-indexed → 1-indexed)
  endLine: number;            // lineRange.end + 1
  content: string;            // chunk.text — stored/displayed as-is
  contextualizedText: string; // chunk.contextualizedText — embedding input only
};

export async function chunkRepository(
  files: string[],
): Promise<{ chunks: Chunk[]; processedFiles: string[] }>;
```

`chunkRepository`:

1. Filters `files` (the full scan list) to those `detectLanguage()` recognizes.
2. Reads each file's content, runs `chunkBatch()` (built-in concurrency, per-file
   error isolation).
3. Logs and skips files that fail (`result.error`) — one bad file must not fail the
   whole indexing job, same failure posture as the rest of the pipeline's per-file
   loops (e.g. `parseRepository`'s existing try/catch-and-skip).
4. Returns `{ chunks, processedFiles }` — `processedFiles` is every file that was
   successfully read and handed to `chunkBatch`, even if it produced zero chunks
   (e.g. an empty file), so `store.ts` still creates an `IndexedFile` row for it.

The package's ESM-only distribution and broken `types` export condition (both
already worked around in `codechunk-debug.ts`) are handled the same way here:
dynamic `import()` through a non-literal specifier, with local type declarations
for the shapes actually used instead of importing `code-chunk`'s own types.

`parse.ts` and `codechunk-debug.ts` are deleted — both fully superseded.

### `store.ts` and `indexing.service.ts` wiring

- `storeIndexResults`'s second positional param changes from
  `parsedFiles: Array<{ file: string; ast: any }>` to `processedFiles: string[]`
  (the `ast` field was already unused inside `storeIndexResults` — only `file` was
  read).
- `indexing.service.ts`: replace the `parseRepository` + `chunkRepo` calls with one
  `chunkRepository(files)` call; embedding input becomes
  `chunk.contextualizedText` instead of the manual prefix built from
  `path.relative`/`chunk.type`/`chunk.content`.

### Cleanup

- `embedding.ts`: remove `initModels`, `countToken`, the `AutoTokenizer` import, and
  `TOKENIZER_MODEL_ID`/`tokenizer` — their only consumer was the old chunker's
  token-based size accounting, which `code-chunk` replaces with its own byte-based
  `maxChunkSize`. `indexing.service.ts` drops its `initModels()` call and import.
- `language.ts`: keep `getLanguageLabel` (extended with `.go`/`.rs`/`.java` cases so
  `store.ts` doesn't label those files `"unknown"`); remove `getTreeSitterLanguage`
  and the `tree-sitter-typescript`/`tree-sitter-javascript`/`tree-sitter-python`
  imports.
- `backend/package.json`: remove `tree-sitter`, `tree-sitter-javascript`,
  `tree-sitter-python`, `tree-sitter-typescript`, `@huggingface/transformers` —
  confirmed via repo-wide grep that nothing outside the deleted/rewritten files
  references them.

## Testing

- `tsc --noEmit` clean.
- Runtime smoke test: run `indexRepository` (or a standalone script exercising
  `chunkRepository` + `storeIndexResults`) against a small real repo covering at
  least one `.ts`/`.tsx`/`.py` file and confirm: Postgres `Chunk` rows exist with
  sane `chunkType`/`startLine`/`endLine`/`content`, Chroma has matching vectors, and
  a chat question against that repo returns an answer grounded in the stored
  chunks with correct source citations.
- Confirm a `.go`/`.rs`/`.java` file in a test repo now produces `Chunk` rows (proof
  the language gap is closed).
