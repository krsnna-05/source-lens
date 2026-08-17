# Chunking Strategy

How `backend/src/services/indexing.service.ts` turns a parsed Tree-sitter AST
into `Chunk` records for the vector index.

## Goal

Every chunk should be a semantically coherent, self-contained piece of code
(a function, a class, a meaningful fragment of one) that:

- fits comfortably inside the embedding model's context (`MAX_TOKENS = 700`,
  well under the Qwen3-Embedding-0.6B tokenizer's limit),
- is large enough to be useful on its own during retrieval (`MIN_TOKENS = 40`),
- never silently drops source code — every byte from the AST ends up inside
  some chunk's `content`.

## Pipeline

```
AST root
  └─ walk()           find CHUNK_TYPES declarations (function, class, ...)
       └─ fits?        yes → one chunk, done
                        no  → createChunk()  recursively split
                                 └─ mergeTinyChunks()  absorb leftover fragments
```

### 1. `walk()` — find chunk roots

`CHUNK_TYPES` lists the AST node kinds we treat as top-level semantic units:
`function_declaration`, `class_declaration`, `method_definition`,
`interface_declaration`, `type_alias_declaration`. The walk descends the AST
and, on hitting one of these, stops recursing into it — everything below is
handled by `createChunk`, not re-walked.

Anything outside these node types (imports, top-level constants, etc.) is
currently not chunked. That's a known gap, not a decision — see "Not handled
yet" below.

### 2. `createChunk()` — split an oversized node

If a declaration's full text already fits in `MAX_TOKENS`, it becomes one
chunk. If not, we look at its `getMeaningfulChildren()` (children with
`IGNORED_TYPES` — bare punctuation, identifiers, literals — filtered out) and
greedily pack them left-to-right:

- **Child fits in the running total** → add it to the current chunk.
- **Child doesn't fit, but the current total isn't empty** → flush the
  current chunk, start a new one with this child.
- **Child alone exceeds `MAX_TOKENS`** → flush, then recurse into it if it's
  a `STRUCTURAL_TYPES` node (`statement_block`, `if_statement`, `jsx_element`,
  etc.) or has its own meaningful children; otherwise it becomes its own
  chunk as a fallback (with a `console.warn`, since we couldn't split it any
  further semantically).

This greedy packing is what originally produced junk chunks: a lone trailing
`return` keyword, a solitary closing `</div>`, a 2-token expression left
dangling after a big sibling was flushed on its own.

### 3. `mergeTinyChunks()` — absorb leftover fragments

Run once at the end of every `createChunk()` call (so it also cleans up
nested recursive splits before they bubble up). Walks the produced chunks in
order and merges a chunk into the previous one whenever:

- they belong to the same file, **and**
- either chunk is below `MIN_TOKENS` (40), **and**
- the merged size stays under `MERGE_CEILING` (`MAX_TOKENS + 100`) — a small
  allowance so a merge is never blocked by a handful of stray tokens, while
  still keeping chunks bounded.

Merging concatenates `content` (never drops it), extends the line range, and
recomputes `tokenCount` on the combined text — token counts aren't purely
additive under BPE, so this stays accurate rather than approximating by
summing.

If a tiny chunk can't merge (different file neighbor, or merging would blow
past the ceiling), it's left standalone. Rare, and harmless — a bit of noise
beats losing code.

## Constants

| Constant        | Value | Why                                                                      |
| --------------- | ----- | ------------------------------------------------------------------------ |
| `MAX_TOKENS`    | 700   | Soft target chunk size — keeps chunks focused and embeddings meaningful. |
| `MIN_TOKENS`    | 40    | Below this, a chunk has no standalone semantic value.                    |
| `MERGE_CEILING` | 800   | Upper bound when absorbing a tiny chunk into a neighbor.                 |

## Not handled yet

- **Only declarations are chunked.** Module-level statements outside a
  function/class/interface/type (top-level constants, side-effecting calls,
  bare imports) aren't walked into `CHUNK_TYPES` and currently produce no
  chunks at all.
- **No cross-file or cross-declaration merging.** A tiny standalone function
  (e.g. a 10-token one-liner) stays its own chunk rather than merging with a
  neighboring declaration — intentional, since a whole declaration is always
  a valid semantic unit even if small.
- **No chunk overlap.** Adjacent chunks don't share any trailing/leading
  context, which is a common RAG technique for improving retrieval at chunk
  boundaries — not implemented here.
Chunks are persisted after embedding: metadata/content goes to the
`chunks` table in Postgres, the embedding vector goes to ChromaDB, linked
by a shared chunk id (see `storeIndexResults()` in `indexing.service.ts`).
