-- Enable pgvector
CREATE EXTENSION IF NOT EXISTS vector;

-- AlterTable
ALTER TABLE "chunks" ADD COLUMN "embedding" vector(1024);

-- CreateIndex
-- HNSW needs no training step (unlike ivfflat), so it's safe to create
-- up front on an empty table. Cosine distance matches the L2-normalized
-- embeddings createEmbedding() produces.
CREATE INDEX "chunks_embedding_hnsw_idx" ON "chunks" USING hnsw ("embedding" vector_cosine_ops);
