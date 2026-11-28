import { describe, expect, it } from 'vitest'
import { createTestDb, type TestDb } from './test-db'

// ENG-30: transfer columns and rules. Made-up rows only.

const MIGRATION = '20261128000000_bank_transfers'

const columnNames = (db: TestDb, table: string) =>
  db.query<{ name: string }>(`SELECT name FROM pragma_table_info('${table}') ORDER BY cid`).map(c => c.name)

describe(`${MIGRATION} migration`, () => {
  it('keeps hidden rows hidden, adds the columns off by default, and down.sql removes them', () => {
    const db = createTestDb({ before: MIGRATION })
    try {
      db.exec(`INSERT INTO "BankTransaction" ("id","accountId","date","originalDescription","description","debit","credit","balance","ignored","sourceFile")
        VALUES ('b_fake','acct_leumi',1900000000000,'העברה בדויה','העברה בדויה',5,0,100,true,'fake.xls');`)
      const before = columnNames(db, 'BankTransaction')

      db.applyMigration(MIGRATION)
      expect(db.query(`SELECT ignored, transfer, transferAccountId, transferManual FROM "BankTransaction"`)).toEqual([
        { ignored: 1, transfer: 0, transferAccountId: null, transferManual: 0 },
      ])
      expect(db.query(`SELECT COUNT(*) AS n FROM "BankTransferRule"`)).toEqual([{ n: 0 }])

      db.applyDown(MIGRATION)
      expect(columnNames(db, 'BankTransaction')).toEqual(before)
      expect(db.query(`SELECT ignored FROM "BankTransaction"`)).toEqual([{ ignored: 1 }])
      expect(db.query(`SELECT COUNT(*) AS n FROM "_prisma_migrations" WHERE migration_name = '${MIGRATION}'`)).toEqual([{ n: 0 }])
    } finally {
      db.cleanup()
    }
  })
})
