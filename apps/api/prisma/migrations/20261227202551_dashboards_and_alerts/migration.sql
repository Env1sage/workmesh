-- CreateEnum
CREATE TYPE "AlertKind" AS ENUM ('review', 'changes', 'assigned', 'approved');

-- AlterTable
ALTER TABLE "Person" ADD COLUMN     "digestOn" DATE;

-- AlterTable
ALTER TABLE "Task" ADD COLUMN     "changesRequested" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "statusSince" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateTable
CREATE TABLE "Alert" (
    "id" UUID NOT NULL,
    "personId" UUID NOT NULL,
    "taskId" UUID NOT NULL,
    "kind" "AlertKind" NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMPTZ,

    CONSTRAINT "Alert_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Alert_sentAt_createdAt_idx" ON "Alert"("sentAt", "createdAt");

-- AddForeignKey
ALTER TABLE "Alert" ADD CONSTRAINT "Alert_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Alert" ADD CONSTRAINT "Alert_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;
