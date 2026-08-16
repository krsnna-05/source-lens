-- AlterEnum
BEGIN;
CREATE TYPE "repository_status_new" AS ENUM ('pending', 'cloning', 'scanning', 'parsing', 'chunking', 'embedding', 'storing', 'ready', 'failed');
ALTER TABLE "public"."repositories" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "repositories" ALTER COLUMN "status" TYPE "repository_status_new" USING ("status"::text::"repository_status_new");
ALTER TYPE "repository_status" RENAME TO "repository_status_old";
ALTER TYPE "repository_status_new" RENAME TO "repository_status";
DROP TYPE "public"."repository_status_old";
ALTER TABLE "repositories" ALTER COLUMN "status" SET DEFAULT 'pending';
COMMIT;

-- CreateTable
CREATE TABLE "chunks" (
    "id" TEXT NOT NULL,
    "repository_id" TEXT NOT NULL,
    "file_id" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "file_path" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "chunk_type" TEXT NOT NULL,
    "name" TEXT,
    "start_line" INTEGER NOT NULL,
    "end_line" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chunks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "chunks_repository_id_idx" ON "chunks"("repository_id");

-- CreateIndex
CREATE INDEX "chunks_file_id_idx" ON "chunks"("file_id");

-- AddForeignKey
ALTER TABLE "chunks" ADD CONSTRAINT "chunks_repository_id_fkey" FOREIGN KEY ("repository_id") REFERENCES "repositories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chunks" ADD CONSTRAINT "chunks_file_id_fkey" FOREIGN KEY ("file_id") REFERENCES "indexed_files"("id") ON DELETE CASCADE ON UPDATE CASCADE;
