-- Reverts 20261128000000_bank_transfers: drops the transfer marks and rules (marked rows become
-- ordinary, counted rows again). Prisma never runs this file; apply it by hand on a stopped app:
--
--   cp prisma/tazrim.db prisma/tazrim.backup.db
--   sqlite3 prisma/tazrim.db < prisma/migrations/20261128000000_bank_transfers/down.sql
--   git checkout <commit before transfers> -- prisma/schema.prisma && npx prisma generate
--
-- Needs SQLite 3.35+ (DROP COLUMN).

DROP TABLE "BankTransferRule";
ALTER TABLE "BankTransaction" DROP COLUMN "transferAccountId";
ALTER TABLE "BankTransaction" DROP COLUMN "transferManual";
ALTER TABLE "BankTransaction" DROP COLUMN "transfer";

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261128000000_bank_transfers';
