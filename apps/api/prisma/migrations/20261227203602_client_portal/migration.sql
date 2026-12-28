-- AlterEnum
ALTER TYPE "AlertKind" ADD VALUE 'client_approval';

-- AlterTable
ALTER TABLE "Design" ADD COLUMN     "sharedAt" TIMESTAMPTZ;

-- AlterTable
ALTER TABLE "Person" ADD COLUMN     "clientId" UUID;

-- AddForeignKey
ALTER TABLE "Person" ADD CONSTRAINT "Person_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;
