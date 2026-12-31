/**
 * What the upload page needs to map a file: the suggested mapping, the saved
 * profile that fits the file (if any), and the header signature that groups
 * files sharing one mapping.
 */
import type { Account } from '@prisma/client'
import { candidateProfiles, findMatchingProfile, profileMapping } from '@/lib/db/import-profiles'
import {
  findHeaderRow,
  headerSignature,
  mappingKindOf,
  suggestMapping,
  withLaterFields,
  type ImportMapping,
  type MappingKind,
} from '@/lib/import/mapping'
import { truncateWorkbook, type RawWorkbook } from '@/lib/parsers/raw-grid'
import { MAX_PREVIEW_ROWS } from './preview-limits'

export interface MapperInfo {
  kind: MappingKind
  suggestion: ImportMapping
  /** The saved profile whose header signature this file has */
  profile: { id: string; name: string; mapping: ImportMapping; linked: boolean } | null
  /** headerSignature at the mapping's header row: files with the same one share a mapping */
  signature: string
  /**
   * The account's own default profile, whether or not this file matches it:
   * re-mapping (ENG-65) starts from it when the file doesn't match any profile
   * (e.g. the saved header row was the mistake), and saves back into it.
   */
  accountProfile: { id: string; name: string; mapping: ImportMapping } | null
}

/** Null for account kinds that can't be mapped (trading, pension). */
export async function mapperFor(
  account: Pick<Account, 'id' | 'kind' | 'provider'>,
  workbook: Pick<RawWorkbook, 'sheets'>
): Promise<MapperInfo | null> {
  const kind = mappingKindOf(account.kind)
  if (!kind) return null
  // the first sheet that has a recognisable header, else the first one
  const found = workbook.sheets.findIndex(s => findHeaderRow(s, kind) !== -1)
  const sheetIndex = found === -1 ? 0 : found
  const sheet = workbook.sheets[sheetIndex]
  const suggestion = sheet
    ? suggestMapping(sheet, kind, sheetIndex)
    : suggestMapping({ rows: [] }, kind)

  const saved = await findMatchingProfile(account, workbook)
  // a saved mapping shows (and imports) the fields added since it was saved, too
  const match = saved && { ...saved, mapping: withLaterFields(workbook.sheets[saved.mapping.sheet] ?? { rows: [] }, saved.mapping, kind) }
  const mapping = match?.mapping ?? suggestion
  const signatureSheet = workbook.sheets[mapping.sheet]
  const own = (await candidateProfiles(account)).find(p => p.accountId === account.id)
  const ownMapping = own ? profileMapping(own) : null
  return {
    accountProfile: own && ownMapping ? { id: own.id, name: own.name, mapping: ownMapping } : null,
    kind,
    suggestion,
    profile: match
      ? { id: match.profile.id, name: match.profile.name, mapping: match.mapping, linked: match.profile.accountId === account.id }
      : null,
    signature: signatureSheet ? headerSignature(signatureSheet, mapping.headerRow) : '',
  }
}

/** What the upload page gets for a file: its first rows, the account it is for, and the mapper. */
export async function previewOf(
  account: Pick<Account, 'id' | 'kind' | 'provider' | 'displayName'>,
  workbook: RawWorkbook,
  fileName: string
) {
  const mapper = await mapperFor(account, workbook)
  return {
    fileName,
    account: { id: account.id, kind: account.kind, provider: account.provider, displayName: account.displayName },
    importSupported: mapper !== null,
    mapper,
    ...truncateWorkbook(workbook, MAX_PREVIEW_ROWS),
  }
}
