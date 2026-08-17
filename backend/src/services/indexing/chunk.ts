import { countToken } from "./embedding";

export type Chunk = {
  id: string;
  file: string;
  type: string;
  startLine: number;
  endLine: number;
  content: string;
  tokenCount: number;
};

export const MAX_TOKENS = 700;

/*
 * Chunks below this size carry almost no standalone semantic
 * value (a lone `return`, a closing `</div>`, a 2-token
 * expression) and only add noise to the vector index.
 *
 * Instead of dropping them (which would lose code from the
 * chunk's content) we merge them into a neighboring chunk.
 */
export const MIN_TOKENS = 40;

/*
 * Ceiling allowed when merging a tiny chunk into its neighbor.
 * Slightly above MAX_TOKENS so a merge is never blocked by a
 * handful of stray tokens, but still bounded.
 */
export const MERGE_CEILING = MAX_TOKENS + 100;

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
