import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createTestDb, releasePrisma, usePrismaOn, type TestDb } from '@/lib/db/__tests__/test-db'
import { checkMapping } from '@/lib/upload/mapping-state'
import { SAMPLE_FILE_NAME, sampleUrl } from '@/lib/upload/sample'

// The demo's own accounts (scripts/seed-demo.mjs); Leumi and Max come with the migrations.

let db: TestDb
let GET: (req: Request) => Promise<Response>

beforeAll(async () => {
  db = createTestDb()
  db.exec(`INSERT INTO "Account" ("id","kind","provider","displayName","createdAt") VALUES
    ('acct_hapoalim', 'BANK', 'hapoalim', 'חשבון אישי', 1900000000000),
    ('acct_discount', 'BANK', 'discount', 'חיסכון', 1900000000000),
    ('acct_other', 'BANK', 'otherbank', 'בנק בדוי', 1900000000000),
    ('acct_cal', 'CREDIT_CARD', 'cal', 'כאל', 1900000000000),
    ('acct_isracard', 'CREDIT_CARD', 'isracard', 'ישראכרט', 1900000000000);`)
  usePrismaOn(db)
  GET = (await import('../route')).GET as unknown as typeof GET
})

afterAll(async () => {
  await releasePrisma()
  db.cleanup()
})

beforeEach(() => vi.stubEnv('TAZRIM_READ_ONLY', '1'))
afterEach(() => vi.unstubAllEnvs())

const get = (accountId: string) => GET(new Request(`http://localhost${sampleUrl(accountId)}`))

describe('GET /api/upload/sample', () => {
  it.each([
    ['acct_leumi', 'bank', 8],
    ['acct_hapoalim', 'bank', 8],
    ['acct_discount', 'bank', 8],
    ['acct_other', 'bank', 8],
    ['acct_max', 'card', 9],
    ['acct_cal', 'card', 9],
    ['acct_isracard', 'card', 9],
  ] as const)('%s: a file whose suggested mapping is complete, so only the save stops', async (id, kind, count) => {
    const res = await get(id)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toMatchObject({ fileName: SAMPLE_FILE_NAME, format: 'xlsx', importSupported: true, account: { id }, mapper: { kind, profile: null } })
    const check = checkMapping(body.sheets[0], body.mapper.suggestion, kind)
    expect(check.reason).toBeNull()
    expect(check.result.rows).toHaveLength(count)
  })

  it('keeps money in and out apart, also with one signed column', async () => {
    for (const id of ['acct_leumi', 'acct_hapoalim', 'acct_discount']) {
      const body = await (await get(id)).json()
      const { rows } = checkMapping(body.sheets[0], body.mapper.suggestion, 'bank').result
      expect(rows.map(r => r.debit > 0)).toEqual([true, true, true, false, true, true, true, false])
      expect(rows.at(-1)?.balance).toBe(15167.05)
    }
  })

  it('404 for an unknown account', async () => {
    expect((await get('acct_nope')).status).toBe(404)
  })

  it('does not exist outside the demo', async () => {
    vi.stubEnv('TAZRIM_READ_ONLY', '')
    expect((await get('acct_leumi')).status).toBe(404)
  })
})
