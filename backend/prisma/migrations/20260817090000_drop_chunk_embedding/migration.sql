-- Moving vector storage from pgvector to Chroma (see src/database/chroma.ts).
-- Chunk metadata/content stays in Postgres; the embedding itself no
-- longer lives here.

-- DropIndex
DROP INDEX IF EXISTS "chunks_embedding_hnsw_idx";

-- AlterTable
ALTER TABLE "chunks" DROP COLUMN IF EXISTS "embedding";

-- Nothing else in this schema uses the vector type, so the extension
-- can go too.
DROP EXTENSION IF EXISTS vector;
