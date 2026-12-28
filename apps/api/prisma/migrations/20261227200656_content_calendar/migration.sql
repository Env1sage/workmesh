-- CreateEnum
CREATE TYPE "Platform" AS ENUM ('instagram', 'linkedin', 'facebook', 'x', 'youtube', 'website', 'email');

-- CreateEnum
CREATE TYPE "DeliverableKind" AS ENUM ('post', 'video', 'written');

-- AlterTable
ALTER TABLE "Folder" ADD COLUMN     "plannedAt" TIMESTAMPTZ;

-- AlterTable
ALTER TABLE "Task" ADD COLUMN     "caption" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "designUrl" TEXT,
ADD COLUMN     "platform" "Platform",
ADD COLUMN     "publishDate" DATE;

-- CreateTable
CREATE TABLE "Deliverable" (
    "id" UUID NOT NULL,
    "clientId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "DeliverableKind" NOT NULL,
    "platform" "Platform",
    "quantity" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "Deliverable_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Deliverable_clientId_idx" ON "Deliverable"("clientId");

-- CreateIndex
CREATE INDEX "Task_publishDate_idx" ON "Task"("publishDate");

-- AddForeignKey
ALTER TABLE "Deliverable" ADD CONSTRAINT "Deliverable_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;
