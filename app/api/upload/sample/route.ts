import { NextResponse } from 'next/server'
import * as XLSX from 'xlsx'
import { getAccount } from '@/lib/db/accounts'
import { logged } from '@/lib/log/route'
import { readRawGrid } from '@/lib/parsers/raw-grid'
import { isReadOnly } from '@/lib/read-only'
import { previewOf } from '@/lib/upload/mapper-preview'
import { SAMPLE_FILE_NAME, sampleRows } from '@/lib/upload/sample'

/**
 * `?accountId=`: what /api/upload/preview answers, for a made-up file that fits the account
 * (lib/upload/sample.ts), read from a real workbook like any upload. Only in the read-only
 * demo, which takes no files from visitors; elsewhere there is no such page.
 */
export const GET = logged(async function GET(req: Request) {
  if (!isReadOnly()) return NextResponse.json({ error: 'לא נמצא' }, { status: 404 })
  const account = await getAccount(new URL(req.url).searchParams.get('accountId') ?? '')
  if (!account) return NextResponse.json({ error: 'החשבון לא נמצא', code: 'ACCOUNT_NOT_FOUND' }, { status: 404 })

  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(sampleRows(account)), 'תנועות')
  const file: Buffer = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' })
  return NextResponse.json(await previewOf(account, readRawGrid(file, SAMPLE_FILE_NAME), SAMPLE_FILE_NAME))
})
