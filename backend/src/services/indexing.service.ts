import { simpleGit } from "simple-git";
import { promises as fs } from "fs";
import path from "path";
import { createHash, randomUUID } from "crypto";
import prisma from "../database/prisma";
import { Prisma } from "../generated/prisma/client";
import { scanDirectory } from "../utils/file-scanner";
import { PROGRESS_STAGES } from "../utils/progress";

// parse
import Parser from "tree-sitter";
import * as TSLanguage from "tree-sitter-typescript";
import * as JSLanguage from "tree-sitter-javascript";
import * as PythonLanguage from "tree-sitter-python";
import { AutoModel, AutoTokenizer } from "@huggingface/transformers";

const REPOS_DIR = path.join(process.cwd(), ".repos");

// Native output dimension of Qwen3-Embedding-0.6B — must match the
// `vector(1024)` column on Chunk.embedding (prisma/schema.prisma).
const EMBEDDING_DIMENSIONS = 1024;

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
  // matches the vector_cosine_ops HNSW index on chunks.embedding.
  let normSquared = 0;
  for (let i = 0; i < pooled.length; i++) {
    normSquared += pooled[i] * pooled[i];
  }
  const norm = Math.sqrt(normSquared);

  return Array.from(pooled, (value) => value / norm);
}

async function updateProgress(
  repositoryId: string,
  status: keyof typeof PROGRESS_STAGES,
) {
  const stage = PROGRESS_STAGES[status];
  await prisma.repository.update({
    where: { id: repositoryId },
    data: { status: stage.status, progress: stage.progress },
  });
}

export async function indexRepository(repositoryId: string) {
  try {
    const repository = await prisma.repository.findUnique({
      where: { id: repositoryId },
      include: { user: true },
    });

    await initModels();

    if (!repository) {
      throw new Error(`Repository not found: ${repositoryId}`);
    }

    await updateProgress(repositoryId, "cloning");
    console.log(`[${repositoryId}] Status: cloning (10%)`);

    await fs.mkdir(REPOS_DIR, { recursive: true });
    const localPath = path.join(REPOS_DIR, repository.owner, repository.name);

    // Remove existing repo if it exists
    try {
      await fs.rm(localPath, { recursive: true, force: true });
    } catch {
      // Ignore errors if directory doesn't exist
    }

    await cloneRepository(
      repository.url,
      localPath,
      repository.user.accessToken,
    );

    await prisma.repository.update({
      where: { id: repositoryId },
      data: { localPath },
    });

    await updateProgress(repositoryId, "scanning");
    console.log(`[${repositoryId}] Status: scanning (25%)`);

    const { files, count } = await scanRepository(localPath);
    console.log(`[${repositoryId}] Found ${count} source files`);

    await updateProgress(repositoryId, "parsing");
    console.log(`[${repositoryId}] Status: parsing (45%)`);

    const parsedFiles = await parseRepository(files);
    console.log(`[${repositoryId}] Parsed ${parsedFiles.length} files`);

    await updateProgress(repositoryId, "chunking");
    console.log(`[${repositoryId}] Status: chunking (60%)`);

    const chunks = chunkRepo(parsedFiles);

    const sizes = chunks.map((chunk) => chunk.tokenCount);

    console.log("Chunks:", sizes.length);
    console.log("Max tokens:", Math.max(...sizes));
    console.log(
      "Average tokens:",
      sizes.reduce((a, b) => a + b, 0) / sizes.length,
    );

    const tooLarge = chunks.filter((chunk) => chunk.tokenCount > 700);

    console.log("Chunks > 700:", tooLarge.length);

    for (const chunk of tooLarge) {
      console.log({
        file: chunk.file,
        type: chunk.type,
        tokens: chunk.tokenCount,
        lines: `${chunk.startLine}-${chunk.endLine}`,
      });
    }

    const distribution = {
      under100: chunks.filter((c) => c.tokenCount < 100).length,
      under200: chunks.filter((c) => c.tokenCount < 200).length,
      under400: chunks.filter((c) => c.tokenCount < 400).length,
      under600: chunks.filter((c) => c.tokenCount < 600).length,
      under700: chunks.filter((c) => c.tokenCount < 700).length,
    };

    console.log(distribution);

    const smallest = [...chunks]
      .sort((a, b) => a.tokenCount - b.tokenCount)
      .slice(0, 10);

    for (const chunk of smallest) {
      console.log({
        file: chunk.file,
        type: chunk.type,
        tokens: chunk.tokenCount,
        lines: `${chunk.startLine}-${chunk.endLine}`,
      });
    }

    await updateProgress(repositoryId, "embedding");
    console.log(`[${repositoryId}] Status: embedding (85%)`);

    const embeddedChunks: EmbeddedChunk[] = [];
    for (const chunk of chunks) {
      const embedding = await createEmbedding(chunk.content);
      embeddedChunks.push({ ...chunk, embedding });
    }
    console.log(`[${repositoryId}] Embedded ${embeddedChunks.length} chunks`);

    await updateProgress(repositoryId, "storing");
    console.log(`[${repositoryId}] Status: storing (95%)`);

    await storeIndexResults(repositoryId, localPath, parsedFiles, embeddedChunks);

    await updateProgress(repositoryId, "ready");
    console.log(`[${repositoryId}] Status: ready (100%)`);

    await prisma.repository.update({
      where: { id: repositoryId },
      data: { lastIndexedAt: new Date() },
    });
  } catch (error) {
    const errorMessage =
      error instanceof Error ? error.message : "Unknown error occurred";
    console.error(`[${repositoryId}] Error:`, errorMessage);

    await prisma.repository.update({
      where: { id: repositoryId },
      data: {
        status: "failed",
        progress: 0,
        lastError: errorMessage,
      },
    });

    throw error;
  }
}

async function cloneRepository(
  url: string,
  localPath: string,
  accessToken: string,
): Promise<void> {
  const git = simpleGit();

  // Use access token for authentication
  const authenticatedUrl = url.replace(
    "https://github.com/",
    `https://x-access-token:${accessToken}@github.com/`,
  );

  await git.clone(authenticatedUrl, localPath, ["--depth", "1"]);
}

export async function scanRepository(
  localPath: string,
): Promise<{ files: string[]; count: number }> {
  console.log(`Scanning repository at: ${localPath}`);
  const files = await scanDirectory(localPath);
  return { files, count: files.length };
}

/*
 * Human-readable language label, used both for tree-sitter grammar
 * selection and as the `language` column on IndexedFile/Chunk.
 */
function getLanguageLabel(filePath: string): string {
  if (filePath.endsWith(".tsx")) return "tsx";
  if (filePath.endsWith(".ts")) return "typescript";
  if (filePath.endsWith(".jsx")) return "jsx";
  if (filePath.endsWith(".js")) return "javascript";
  if (filePath.endsWith(".py")) return "python";
  return "unknown";
}

function getTreeSitterLanguage(filePath: string) {
  switch (getLanguageLabel(filePath)) {
    case "typescript":
      return TSLanguage.typescript;
    case "tsx":
      return TSLanguage.tsx;
    case "javascript":
    case "jsx":
      return JSLanguage;
    case "python":
      return PythonLanguage;
    default:
      return null;
  }
}

function parseContent(content: string, filePath: string) {
  const parser = new Parser();
  const language = getTreeSitterLanguage(filePath);

  if (!language) return null;

  parser.setLanguage(language);
  return parser.parse(content);
}

export async function parseRepository(files: string[]) {
  if (files.length === 0) return [];

  const supportedExtensions = ["tsx", "jsx", "ts", "js", "py"];
  const parsedFiles: Array<{ file: string; ast: any }> = [];

  const filteredFiles = files.filter((file) => {
    const ext = file.split(".").pop()?.toLowerCase();
    return !!ext && supportedExtensions.includes(ext);
  });

  if (filteredFiles.length === 0) return [];

  for (const file of filteredFiles) {
    try {
      const content = await fs.readFile(file, "utf-8");
      const ast = parseContent(content, file);

      if (ast) {
        parsedFiles.push({ file, ast });
      } else {
        console.log(`⊘ Unsupported format: ${file}`);
      }
    } catch (error) {
      console.error(`✗ Failed to parse ${file}:`, error);
    }
  }

  return parsedFiles;
}

type Chunk = {
  id: string;
  file: string;
  type: string;
  startLine: number;
  endLine: number;
  content: string;
  tokenCount: number;
};

const MAX_TOKENS = 700;

/*
 * Chunks below this size carry almost no standalone semantic
 * value (a lone `return`, a closing `</div>`, a 2-token
 * expression) and only add noise to the vector index.
 *
 * Instead of dropping them (which would lose code from the
 * chunk's content) we merge them into a neighboring chunk.
 */
const MIN_TOKENS = 40;

/*
 * Ceiling allowed when merging a tiny chunk into its neighbor.
 * Slightly above MAX_TOKENS so a merge is never blocked by a
 * handful of stray tokens, but still bounded.
 */
const MERGE_CEILING = MAX_TOKENS + 100;

/*
 * These are the nodes where we want SourceLens
 * to begin semantic chunks.
 */
const CHUNK_TYPES = new Set([
  "function_declaration",
  "class_declaration",
  "method_definition",
  "interface_declaration",
  "type_alias_declaration",
]);

/*
 * These are useful structural nodes that can be used
 * to break a large semantic node apart.
 *
 * Important for TS/TSX:
 * parenthesized_expression contains things like:
 *
 * return (
 *   <div>
 *     ...
 *   </div>
 * )
 */
const STRUCTURAL_TYPES = new Set([
  // Blocks
  "statement_block",
  "class_body",

  // Control flow
  "if_statement",
  "for_statement",
  "for_in_statement",
  "for_of_statement",
  "while_statement",
  "do_statement",
  "switch_statement",
  "switch_case",

  // Error handling
  "try_statement",
  "catch_clause",
  "finally_clause",

  // Statements
  "return_statement",
  "throw_statement",
  "expression_statement",

  // Declarations
  "variable_declaration",
  "lexical_declaration",
  "export_statement",

  // Expressions
  "call_expression",
  "assignment_expression",
  "arrow_function",

  // TSX / JSX
  "parenthesized_expression",
  "jsx_element",
  "jsx_self_closing_element",
  "jsx_expression",
]);

/*
 * These nodes are syntax details.
 *
 * We don't want:
 *
 * "("
 * ")"
 * "{"
 * "}"
 * ";"
 * identifier
 *
 * to become chunks.
 */
const IGNORED_TYPES = new Set([
  "(",
  ")",
  "{",
  "}",
  "[",
  "]",

  ";",
  ",",
  ":",
  ".",

  "=>",

  "identifier",
  "property_identifier",
  "shorthand_property_identifier",

  "type_identifier",
  "property_signature",

  "number",
  "string",
  "template_string",

  "true",
  "false",
  "null",
]);

export function countToken(content: string) {
  return tokenizer.encode(content).length;
}

/*
 * Build our application-level Chunk object
 * from one or more AST nodes.
 */
function buildChunk(nodes: any[], file: string): Chunk {
  const first = nodes[0];
  const last = nodes[nodes.length - 1];

  const content = nodes.map((node) => node.text).join("\n");

  return {
    id: `${file}:${first.startPosition.row}-${last.endPosition.row}`,

    file,

    type: nodes.length === 1 ? first.type : "code_block",

    startLine: first.startPosition.row + 1,

    endLine: last.endPosition.row + 1,

    content,

    tokenCount: countToken(content),
  };
}

/*
 * Return only children that are useful for
 * semantic splitting.
 */
function getMeaningfulChildren(node: any) {
  return node.children.filter((child: any) => !IGNORED_TYPES.has(child.type));
}

/*
 * Merge adjacent tiny chunks (from the same file) into one
 * neighbor so trailing fragments like a lone "return" keyword
 * or a closing JSX tag don't end up as standalone chunks.
 *
 * Merging (not dropping) keeps every byte of source code
 * inside some chunk's content.
 */
function mergeTinyChunks(chunks: Chunk[]): Chunk[] {
  if (chunks.length <= 1) return chunks;

  const merged: Chunk[] = [chunks[0]];

  for (let i = 1; i < chunks.length; i++) {
    const current = chunks[i];
    const prev = merged[merged.length - 1];

    const isTiny = prev.tokenCount < MIN_TOKENS || current.tokenCount < MIN_TOKENS;
    const fitsCeiling = prev.tokenCount + current.tokenCount <= MERGE_CEILING;

    if (prev.file === current.file && isTiny && fitsCeiling) {
      const content = `${prev.content}\n${current.content}`;

      merged[merged.length - 1] = {
        id: `${prev.file}:${prev.startLine}-${current.endLine}`,
        file: prev.file,
        type: "code_block",
        startLine: prev.startLine,
        endLine: current.endLine,
        content,
        tokenCount: countToken(content),
      };

      continue;
    }

    merged.push(current);
  }

  return merged;
}

/*
 * Recursively split a large AST node.
 */
export function createChunk(node: any, file: string): Chunk[] {
  const chunks: Chunk[] = [];

  const nodeTokens = countToken(node.text);

  /*
   * Case 1:
   *
   * The entire node fits.
   *
   * Example:
   *
   * function foo() {}
   * 150 tokens
   *
   * Keep it as one semantic chunk.
   */
  if (nodeTokens <= MAX_TOKENS) {
    return [buildChunk([node], file)];
  }

  /*
   * The node is too large.
   *
   * We need to inspect its children.
   */
  const children = getMeaningfulChildren(node);

  /*
   * No useful children means we cannot
   * semantically split this node anymore.
   *
   * This is a fallback case.
   */
  if (children.length === 0) {
    console.warn("Could not semantically split node:", {
      type: node.type,
      tokens: nodeTokens,
      file,
    });

    return [buildChunk([node], file)];
  }

  let currentNodes: any[] = [];
  let currentTokens = 0;

  /*
   * Save the currently accumulated nodes
   * as one Chunk.
   */
  function flush() {
    if (currentNodes.length === 0) {
      return;
    }

    chunks.push(buildChunk(currentNodes, file));

    currentNodes = [];
    currentTokens = 0;
  }

  /*
   * Process each meaningful child.
   */
  for (const child of children) {
    const childTokens = countToken(child.text);

    /*
     * ------------------------------------------------
     * CASE A
     *
     * Child itself is too large.
     * ------------------------------------------------
     *
     * Example:
     *
     * function
     *   ↓
     * statement_block
     *   ↓
     * 2500 tokens
     *
     * We cannot put the whole child into
     * the current chunk.
     *
     * First save what we already accumulated.
     */
    if (childTokens > MAX_TOKENS) {
      flush();

      /*
       * If this is a structural node,
       * recursively split it.
       */
      if (STRUCTURAL_TYPES.has(child.type)) {
        const childChunks = createChunk(child, file);

        chunks.push(...childChunks);
      } else {
        /*
         * The child is huge but isn't a
         * structural node we know how to split.
         *
         * Try its children anyway.
         */
        const nestedChildren = getMeaningfulChildren(child);

        if (nestedChildren.length > 0) {
          const childChunks = createChunk(child, file);

          chunks.push(...childChunks);
        } else {
          /*
           * Absolute fallback.
           */
          chunks.push(buildChunk([child], file));
        }
      }

      continue;
    }

    /*
     * ------------------------------------------------
     * CASE B
     *
     * Child fits by itself.
     * ------------------------------------------------
     */

    /*
     * Can we add it to our current chunk?
     */
    if (currentTokens + childTokens <= MAX_TOKENS) {
      currentNodes.push(child);

      currentTokens += childTokens;

      continue;
    }

    /*
     * ------------------------------------------------
     * CASE C
     *
     * Child doesn't fit into current chunk.
     * ------------------------------------------------
     *
     * Example:
     *
     * current = 600
     * child   = 200
     *
     * 600 + 200 = 800 ❌
     *
     * Save current chunk.
     */
    flush();

    /*
     * Start a new chunk with this child.
     */
    currentNodes.push(child);

    currentTokens = childTokens;
  }

  /*
   * The loop ended.
   *
   * Save whatever remains.
   */
  flush();

  return mergeTinyChunks(chunks);
}

/*
 * Find semantic declarations in the repository AST.
 */
export function chunkRepo(
  source: {
    file: string;
    ast: any;
  }[],
): Chunk[] {
  const chunks: Chunk[] = [];

  for (const { file, ast } of source) {
    function walk(node: any) {
      /*
       * We found a semantic declaration.
       */
      if (CHUNK_TYPES.has(node.type)) {
        const tokenCount = countToken(node.text);

        /*
         * Small declaration:
         *
         * Keep the entire function/class/etc.
         */
        if (tokenCount <= MAX_TOKENS) {
          chunks.push(buildChunk([node], file));
        } else {
          /*
           * Large declaration:
           *
           * Recursively split it.
           */
          chunks.push(...createChunk(node, file));
        }

        /*
         * IMPORTANT.
         *
         * createChunk() already processed
         * everything inside this declaration.
         *
         * Don't recursively walk inside it
         * again from here.
         */
        return;
      }

      /*
       * This node isn't a semantic declaration.
       *
       * Continue searching.
       */
      for (const child of node.children) {
        walk(child);
      }
    }

    walk(ast.rootNode);
  }

  return chunks;
}

type EmbeddedChunk = Chunk & { embedding: number[] };

/*
 * Persist parsed files + embedded chunks for one repository.
 *
 * We don't do incremental indexing yet (see indexRepository — every
 * run re-clones and re-parses from scratch), so this run's results
 * fully replace the previous ones. Deleting IndexedFile rows cascades
 * to their Chunk rows via the file_id FK (onDelete: Cascade), so it
 * clears both tables for this repository in one step.
 */
async function storeIndexResults(
  repositoryId: string,
  localPath: string,
  parsedFiles: Array<{ file: string; ast: any }>,
  chunks: EmbeddedChunk[],
): Promise<void> {
  await prisma.indexedFile.deleteMany({ where: { repositoryId } });

  // Assign ids ourselves so we can createMany the files in one round trip
  // instead of one INSERT per file (createMany doesn't return rows).
  const fileRecordsByPath = new Map<string, { id: string; language: string }>();
  const fileRows: Prisma.IndexedFileCreateManyInput[] = [];

  for (const { file } of parsedFiles) {
    const content = await fs.readFile(file, "utf-8");
    const stat = await fs.stat(file);
    const language = getLanguageLabel(file);
    const blobSha = createHash("sha1").update(content).digest("hex");
    const id = randomUUID();

    fileRows.push({
      id,
      repositoryId,
      path: path.relative(localPath, file),
      blobSha,
      language,
      sizeBytes: stat.size,
      content,
      indexedAt: new Date(),
    });

    fileRecordsByPath.set(file, { id, language });
  }

  if (fileRows.length > 0) {
    await prisma.indexedFile.createMany({ data: fileRows });
  }

  // chunks.embedding is `vector(1024)`, which createMany can't write
  // (Prisma has no first-class vector type), so we still go through raw
  // SQL — but as one multi-row INSERT per batch instead of one INSERT
  // per chunk. Batched (not a single giant statement) to stay under
  // Postgres's ~65535 bound-parameter limit: 11 columns/row caps a
  // single query around ~5900 rows, so BATCH_SIZE gives a wide margin.
  const BATCH_SIZE = 500;
  let storedChunks = 0;

  const rows: Prisma.Sql[] = [];
  for (const chunk of chunks) {
    const fileRecord = fileRecordsByPath.get(chunk.file);

    if (!fileRecord) {
      console.warn(`[${repositoryId}] No indexed file for chunk`, chunk.file);
      continue;
    }

    // pgvector accepts a text literal like "[0.1,0.2,...]" cast to `vector`.
    const vectorLiteral = `[${chunk.embedding.join(",")}]`;

    rows.push(Prisma.sql`(
      ${randomUUID()}, ${repositoryId}, ${fileRecord.id}, ${chunk.content},
      ${path.relative(localPath, chunk.file)}, ${fileRecord.language},
      ${chunk.type}, ${chunk.startLine}, ${chunk.endLine}, now(), ${vectorLiteral}::vector
    )`);
  }

  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    const batch = rows.slice(i, i + BATCH_SIZE);

    await prisma.$executeRaw`
      INSERT INTO chunks (
        id, repository_id, file_id, content, file_path,
        language, chunk_type, start_line, end_line, created_at, embedding
      )
      VALUES ${Prisma.join(batch)}
    `;

    storedChunks += batch.length;
  }

  console.log(
    `[${repositoryId}] Stored ${fileRecordsByPath.size} files and ${storedChunks} chunks`,
  );
}
