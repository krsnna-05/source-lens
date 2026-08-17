import { createQueryEmbedding } from "./indexing/embedding";
import { getChunksCollection } from "../database/chroma";

export type SearchResult = {
  id: string;
  content: string;
  filePath: string;
  language: string;
  chunkType: string;
  startLine: number;
  endLine: number;
  distance: number | null;
};

/*
 * Semantic code search: embed the query, then let Chroma do the
 * similarity search + filtering server-side (via `where`) rather than
 * pulling every chunk back and filtering in JS.
 */
export async function searchCode(
  query: string,
  repositoryId: string,
  nResults = 5,
): Promise<SearchResult[]> {
  const collection = await getChunksCollection();
  const queryEmbedding = await createQueryEmbedding(query);

  const results = await collection.query({
    queryEmbeddings: [queryEmbedding],
    nResults,
    where: { repository_id: repositoryId },
  });

  // query() takes an array of queries and returns one result list per
  // query (we only ever send one), so unwrap the outer array via rows().
  const [rows] = results.rows();

  return rows.map((row) => {
    const metadata = row.metadata ?? {};

    return {
      id: row.id,
      content: row.document ?? "",
      filePath: (metadata.file_path as string) ?? "",
      language: (metadata.language as string) ?? "",
      chunkType: (metadata.chunk_type as string) ?? "",
      startLine: (metadata.start_line as number) ?? 0,
      endLine: (metadata.end_line as number) ?? 0,
      distance: row.distance ?? null,
    };
  });
}
