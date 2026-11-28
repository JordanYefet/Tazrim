-- ENG-30: transfers between the owner's own accounts. A transfer row counts like a hidden one in every
-- number but stays in the lists. Existing hidden rows stay hidden. Columns are added in place (SQLite
-- keeps the rows as they are), not by rebuilding the table.

-- AlterTable
ALTER TABLE "BankTransaction" ADD COLUMN "transfer" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "BankTransaction" ADD COLUMN "transferManual" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "BankTransaction" ADD COLUMN "transferAccountId" TEXT REFERENCES "Account" ("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateTable
CREATE TABLE "BankTransferRule" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "provider" TEXT NOT NULL,
    "originalDescription" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "transferAccountId" TEXT,
    CONSTRAINT "BankTransferRule_transferAccountId_fkey" FOREIGN KEY ("transferAccountId") REFERENCES "Account" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "BankTransferRule_provider_originalDescription_direction_key" ON "BankTransferRule"("provider", "originalDescription", "direction");
