-- Reverts 20261202000000_mcp_oauth: forgets every connected app and its tokens.
-- Prisma never runs this file; apply it by hand on a stopped app:
--
--   cp prisma/tazrim.db prisma/tazrim.backup.db
--   sqlite3 prisma/tazrim.db < prisma/migrations/20261202000000_mcp_oauth/down.sql
--   git checkout <commit before it> -- prisma/schema.prisma && npx prisma generate
--
-- Connected apps have to be approved again once the migration is back.

DROP TABLE "McpConnection";
DROP TABLE "McpAuthCode";
DROP TABLE "McpClient";

DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261202000000_mcp_oauth';
