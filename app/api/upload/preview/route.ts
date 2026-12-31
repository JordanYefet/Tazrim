import { logged } from '@/lib/log/route'
import { NextResponse } from 'next/server'
import { readRawGrid, RawGridError } from '@/lib/parsers/raw-grid'
import { readUploadForm } from '@/lib/upload/form'
import { previewOf } from '@/lib/upload/mapper-preview'

/**
 * Read-only: turns an uploaded file into a RawWorkbookPreview (the first
 * MAX_PREVIEW_ROWS rows of every sheet, plus counts) for the chosen account,
 * with `mapper`: the suggested mapping and the saved profile that matches the
 * file, if any. Every bank and card account imports through a mapping; other
 * kinds get no mapper. Nothing is saved. The read-only demo refuses it, so no
 * visitor's file is sent there; it has /api/upload/sample instead.
 */
export const POST = logged(async function POST(req: Request) {
  const input = await readUploadForm(req)
  if ('response' in input) return input.response
  const { file, account } = input

  try {
    const workbook = readRawGrid(await file.arrayBuffer(), file.name)
    return NextResponse.json(await previewOf(account, workbook, file.name))
  } catch (e) {
    if (e instanceof RawGridError) {
      return NextResponse.json({ error: e.message, code: e.code }, { status: 422 })
    }
    throw e
  }
})
