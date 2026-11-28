/** Types for backup-lib.mjs, which the app imports (ENG-95) */
export const SQLITE_HEADER: string
export const CORE_TABLES: readonly string[]
export const KEEP_COPIES: number
export const PENDING_NAME: string

export type RefusalCode = 'NOT_SQLITE' | 'CORRUPT' | 'NOT_TAZRIM' | 'TOO_NEW'
export interface BackupSummary {
  /** Epoch ms of the newest bank or card transaction, null when there are none */
  newestTransaction: number | null
  accounts: number
  transactions: number
  people: number
  lastMigration: string | null
  /** Migrations of this version the backup hasn't applied (they run on the next start) */
  behind: number
}
export type Inspection = { ok: true; summary: BackupSummary } | { ok: false; code: RefusalCode; message: string }

export function stamp(d: Date): string
export function databaseFile(url?: string): string
export function snapshot(dbFile: string, dest: string): string
export function migrationDirs(dir?: string): string[]
export function appliedMigrations(dbFile: string): string[] | null
export function prune(dir: string, prefix: string, keep?: number): string[]
export function inspectBackup(file: string, migrationsDir?: string): Inspection
export function applyPendingRestore(dbFile: string, log?: (m: string) => void): 'none' | 'applied' | 'rejected'
export function backUpBeforeMigrate(
  dbFile: string,
  opts?: { migrationsDir?: string; now?: Date; log?: (m: string) => void }
): string | null
