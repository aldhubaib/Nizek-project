-- AlterTable
ALTER TABLE "MeetingNote" ADD COLUMN "publishedAt" TIMESTAMP(3);

-- Backfill existing notes as already published so they remain published and visible to clients.
UPDATE "MeetingNote" SET "publishedAt" = "createdAt" WHERE "publishedAt" IS NULL;
