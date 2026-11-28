// Start-up step, right before `prisma migrate deploy` (ENG-95): a safety copy when migrations are pending.
// Exits non-zero when the copy fails, so the entrypoint stops before migrating.
import { backUpBeforeMigrate, databaseFile } from './backup-lib.mjs'

try {
  backUpBeforeMigrate(databaseFile())
} catch (e) {
  console.error('tazrim: could not make the safety copy before migrations; NOT migrating:', e instanceof Error ? e.message : e)
  process.exit(1)
}
