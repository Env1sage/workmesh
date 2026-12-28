-- AlterTable
ALTER TABLE "Comment" ADD COLUMN     "fileId" UUID,
ADD COLUMN     "resolved" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "x" DOUBLE PRECISION,
ADD COLUMN     "y" DOUBLE PRECISION;

-- AlterTable
ALTER TABLE "Task" ADD COLUMN     "designVersion" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "Design" (
    "taskId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "uploaderId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Design_pkey" PRIMARY KEY ("taskId","version")
);

-- CreateTable
CREATE TABLE "DesignFile" (
    "id" UUID NOT NULL,
    "taskId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "contentType" TEXT NOT NULL,

    CONSTRAINT "DesignFile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DesignFile_taskId_version_idx" ON "DesignFile"("taskId", "version");

-- AddForeignKey
ALTER TABLE "Design" ADD CONSTRAINT "Design_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Design" ADD CONSTRAINT "Design_uploaderId_fkey" FOREIGN KEY ("uploaderId") REFERENCES "Person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DesignFile" ADD CONSTRAINT "DesignFile_taskId_version_fkey" FOREIGN KEY ("taskId", "version") REFERENCES "Design"("taskId", "version") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "DesignFile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
