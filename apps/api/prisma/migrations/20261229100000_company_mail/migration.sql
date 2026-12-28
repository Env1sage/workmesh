-- CreateEnum
CREATE TYPE "MailFolder" AS ENUM ('inbox', 'sent', 'archive', 'spam', 'trash');

-- CreateEnum
CREATE TYPE "MailStatus" AS ENUM ('received', 'sending', 'sent', 'failed');

-- CreateTable
CREATE TABLE "Credential" (
    "personId" UUID NOT NULL,
    "hash" TEXT NOT NULL,
    "mustChange" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "Credential_pkey" PRIMARY KEY ("personId")
);

-- CreateTable
CREATE TABLE "Device" (
    "tokenHash" TEXT NOT NULL,
    "personId" UUID NOT NULL,
    "firstAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Device_pkey" PRIMARY KEY ("tokenHash")
);

-- CreateTable
CREATE TABLE "SignIn" (
    "id" UUID NOT NULL,
    "at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "personId" UUID,
    "address" TEXT,
    "method" TEXT NOT NULL,
    "ok" BOOLEAN NOT NULL DEFAULT false,
    "ip" TEXT NOT NULL,
    "place" TEXT,
    "userAgent" TEXT NOT NULL,
    "newDevice" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "SignIn_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MailDomain" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "dkimTokens" TEXT[],
    "found" JSONB NOT NULL DEFAULT '[]',
    "checkedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MailDomain_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Mailbox" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "ownerId" UUID,
    "signature" TEXT NOT NULL DEFAULT '',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Mailbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MailboxMember" (
    "mailboxId" UUID NOT NULL,
    "personId" UUID NOT NULL,

    CONSTRAINT "MailboxMember_pkey" PRIMARY KEY ("mailboxId","personId")
);

-- CreateTable
CREATE TABLE "MailAddress" (
    "address" TEXT NOT NULL,
    "mailboxId" UUID NOT NULL,
    "domainId" UUID NOT NULL,
    "isMain" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MailAddress_pkey" PRIMARY KEY ("address")
);

-- CreateTable
CREATE TABLE "MailMessage" (
    "id" UUID NOT NULL,
    "mailboxId" UUID NOT NULL,
    "threadId" UUID NOT NULL,
    "outgoing" BOOLEAN NOT NULL,
    "folder" "MailFolder" NOT NULL,
    "status" "MailStatus" NOT NULL,
    "messageId" TEXT NOT NULL,
    "references" TEXT[],
    "from" JSONB NOT NULL,
    "to" JSONB NOT NULL,
    "cc" JSONB NOT NULL,
    "bcc" JSONB NOT NULL DEFAULT '[]',
    "people" TEXT NOT NULL,
    "recipients" INTEGER NOT NULL DEFAULT 0,
    "subject" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "html" TEXT,
    "warning" TEXT,
    "read" BOOLEAN NOT NULL DEFAULT false,
    "starred" BOOLEAN NOT NULL DEFAULT false,
    "at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "trashedAt" TIMESTAMPTZ,
    "senderId" UUID,

    CONSTRAINT "MailMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MailAttachment" (
    "id" UUID NOT NULL,
    "messageId" UUID NOT NULL,
    "fileId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "size" INTEGER NOT NULL,

    CONSTRAINT "MailAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Device_personId_idx" ON "Device"("personId");

-- CreateIndex
CREATE INDEX "SignIn_at_idx" ON "SignIn"("at");

-- CreateIndex
CREATE INDEX "SignIn_address_at_idx" ON "SignIn"("address", "at");

-- CreateIndex
CREATE INDEX "SignIn_ip_at_idx" ON "SignIn"("ip", "at");

-- CreateIndex
CREATE UNIQUE INDEX "MailDomain_name_key" ON "MailDomain"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Mailbox_ownerId_key" ON "Mailbox"("ownerId");

-- CreateIndex
CREATE INDEX "MailboxMember_personId_idx" ON "MailboxMember"("personId");

-- CreateIndex
CREATE INDEX "MailAddress_mailboxId_idx" ON "MailAddress"("mailboxId");

-- CreateIndex
CREATE INDEX "MailMessage_mailboxId_folder_at_idx" ON "MailMessage"("mailboxId", "folder", "at");

-- CreateIndex
CREATE INDEX "MailMessage_mailboxId_threadId_idx" ON "MailMessage"("mailboxId", "threadId");

-- CreateIndex
CREATE UNIQUE INDEX "MailMessage_mailboxId_messageId_outgoing_key" ON "MailMessage"("mailboxId", "messageId", "outgoing");

-- CreateIndex
CREATE INDEX "MailAttachment_messageId_idx" ON "MailAttachment"("messageId");

-- CreateIndex
CREATE INDEX "MailAttachment_fileId_idx" ON "MailAttachment"("fileId");

-- AddForeignKey
ALTER TABLE "Credential" ADD CONSTRAINT "Credential_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Device" ADD CONSTRAINT "Device_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SignIn" ADD CONSTRAINT "SignIn_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Mailbox" ADD CONSTRAINT "Mailbox_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "Person"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MailboxMember" ADD CONSTRAINT "MailboxMember_mailboxId_fkey" FOREIGN KEY ("mailboxId") REFERENCES "Mailbox"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MailboxMember" ADD CONSTRAINT "MailboxMember_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MailAddress" ADD CONSTRAINT "MailAddress_mailboxId_fkey" FOREIGN KEY ("mailboxId") REFERENCES "Mailbox"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MailAddress" ADD CONSTRAINT "MailAddress_domainId_fkey" FOREIGN KEY ("domainId") REFERENCES "MailDomain"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MailMessage" ADD CONSTRAINT "MailMessage_mailboxId_fkey" FOREIGN KEY ("mailboxId") REFERENCES "Mailbox"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MailAttachment" ADD CONSTRAINT "MailAttachment_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "MailMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- AlterTable
ALTER TABLE "Session" ADD COLUMN "byPassword" BOOLEAN NOT NULL DEFAULT false;
