import { Request, Response } from "express";
import { z } from "zod";
import * as repositoryService from "../services/repository.service";
import * as retrievalService from "../services/retrieval.service";

const searchBodySchema = z.object({
  q: z.string().min(1),
  n_results: z.coerce.number().int().min(1).max(20).default(5),
});

const repositoryIdSchema = z.string().uuid();

export async function searchRepository(
  req: Request,
  res: Response,
): Promise<void> {
  const idParsed = repositoryIdSchema.safeParse(req.params.id);
  if (!idParsed.success) {
    res.status(400).json({ detail: "Invalid repository id" });
    return;
  }

  const bodyParsed = searchBodySchema.safeParse(req.body);
  if (!bodyParsed.success) {
    res.status(400).json({ detail: "Body field 'q' is required" });
    return;
  }
  const { q, n_results: nResults } = bodyParsed.data;

  const repository = await repositoryService.getRepositoryForUser(
    req.user!.id,
    idParsed.data,
  );
  if (!repository) {
    res.status(404).json({ detail: "Repository not found" });
    return;
  }

  const results = await retrievalService.searchCode(
    q,
    idParsed.data,
    nResults,
  );

  res.json({
    query: q,
    results: results.map((result) => ({
      id: result.id,
      content: result.content,
      file_path: result.filePath,
      language: result.language,
      chunk_type: result.chunkType,
      start_line: result.startLine,
      end_line: result.endLine,
      distance: result.distance,
    })),
  });
}
