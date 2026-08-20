import { Request, Response } from "express";
import { z } from "zod";
import { pipeUIMessageStreamToResponse } from "ai";
import * as repositoryService from "../services/repository.service";
import * as chatService from "../services/chat.service";

const chatBodySchema = z.object({
  question: z.string().min(1),
  n_results: z.coerce.number().int().min(1).max(20).default(15),
});

const repositoryIdSchema = z.string().uuid();

export async function chatWithRepository(
  req: Request,
  res: Response,
): Promise<void> {
  const idParsed = repositoryIdSchema.safeParse(req.params.id);
  if (!idParsed.success) {
    res.status(400).json({ detail: "Invalid repository id" });
    return;
  }

  const bodyParsed = chatBodySchema.safeParse(req.body);
  if (!bodyParsed.success) {
    res.status(400).json({ detail: "Body field 'question' is required" });
    return;
  }
  const { question, n_results: nResults } = bodyParsed.data;

  const repository = await repositoryService.getRepositoryForUser(
    req.user!.id,
    idParsed.data,
  );
  if (!repository) {
    res.status(404).json({ detail: "Repository not found" });
    return;
  }

  const stream = chatService.buildChatStream(question, idParsed.data, nResults);

  // Writes the UI Message Stream (SSE) protocol straight to the Express
  // response — the same wire format useChat()'s DefaultChatTransport
  // expects on the client, so a frontend can point at this route
  // directly without any translation layer.
  await pipeUIMessageStreamToResponse({ response: res, stream });
}
