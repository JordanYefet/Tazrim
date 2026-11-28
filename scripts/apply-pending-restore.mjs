// Start-up step, before migrations (ENG-95): puts a restore the app staged in the database's place.
// Docker: docker/entrypoint.sh. Dev: `npm run dev` runs it first (predev).
import { applyPendingRestore, databaseFile } from './backup-lib.mjs'

try {
  applyPendingRestore(databaseFile())
} catch (e) {
  console.error('tazrim: applying the staged restore failed:', e instanceof Error ? e.message : e)
  process.exit(1)
}
