ALTER TYPE "Status" ADD VALUE 'senior_review' BEFORE 'account_review';
ALTER TYPE "AlertKind" ADD VALUE 'senior_review';
ALTER TYPE "AlertKind" ADD VALUE 'mention';

ALTER TABLE "Client" ADD COLUMN "driveUrl" TEXT;
ALTER TABLE "Task" ADD COLUMN "reviewerId" UUID;
ALTER TABLE "Task" ADD CONSTRAINT "Task_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "Person"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Alert" ALTER COLUMN "taskId" DROP NOT NULL, ADD COLUMN "clientId" UUID;
ALTER TABLE "Alert" ADD CONSTRAINT "Alert_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "Reference" (
  "id" UUID NOT NULL,
  "taskId" UUID NOT NULL,
  "uploaderId" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "size" INTEGER NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Reference_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Reference_taskId_idx" ON "Reference"("taskId");
ALTER TABLE "Reference" ADD CONSTRAINT "Reference_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Reference" ADD CONSTRAINT "Reference_uploaderId_fkey" FOREIGN KEY ("uploaderId") REFERENCES "Person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "ClientMessage" (
  "id" UUID NOT NULL,
  "clientId" UUID NOT NULL,
  "authorId" UUID NOT NULL,
  "body" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ClientMessage_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ClientMessage_clientId_createdAt_idx" ON "ClientMessage"("clientId", "createdAt");
ALTER TABLE "ClientMessage" ADD CONSTRAINT "ClientMessage_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ClientMessage" ADD CONSTRAINT "ClientMessage_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "Person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
