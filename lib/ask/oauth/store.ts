// lib/ask/oauth/store.ts
// OAuth storage for Ask Tazrim (MCP, ENG-82): registered apps, one-minute authorization codes and
// connections. Codes and tokens are random; only their SHA-256 is stored.
import { createHash } from 'node:crypto'
import { prisma } from '@/lib/db/client'
import { hashToken, randomToken, sameHash } from '@/lib/auth/tokens'

export const CODE_TTL_MS = 60_000
export const ACCESS_TTL_MS = 3_600_000
export const REFRESH_IDLE_MS = 30 * 24 * 3_600_000
export const PENDING_CLIENT_TTL_MS = 24 * 3_600_000
/** lastUsedAt is written at most this often */
const TOUCH_MS = 60_000
const NAME_MAX = 60

export type Tokens = { accessToken: string; refreshToken: string; expiresIn: number }

/** What an app calls itself: no control characters, trimmed, at most 60 characters. */
function cleanName(name: string): string {
  // eslint-disable-next-line no-control-regex
  const cleaned = name.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim().slice(0, NAME_MAX).trim()
  return cleaned || 'App'
}

export async function registerClient(name: string, redirectUris: string[]): Promise<{ clientId: string }> {
  const row = await prisma.mcpClient.create({
    data: { name: cleanName(name), redirectUris: JSON.stringify(redirectUris) },
  })
  return { clientId: row.id }
}

export async function getClient(clientId: string): Promise<{ id: string; name: string; redirectUris: string[] } | null> {
  const row = await prisma.mcpClient.findUnique({ where: { id: clientId } })
  if (!row) return null
  let redirectUris: string[] = []
  try {
    const parsed: unknown = JSON.parse(row.redirectUris)
    if (Array.isArray(parsed)) redirectUris = parsed.filter((u): u is string => typeof u === 'string')
  } catch {
    // an unreadable list means no redirect is allowed
  }
  return { id: row.id, name: row.name, redirectUris }
}

/** Returns the raw code; the database keeps its hash. */
export async function createCode(p: {
  clientId: string
  personId: string
  redirectUri: string
  codeChallenge: string
}): Promise<string> {
  const code = randomToken()
  await prisma.mcpAuthCode.create({
    data: {
      codeHash: hashToken(code),
      clientId: p.clientId,
      personId: p.personId,
      redirectUri: p.redirectUri,
      codeChallenge: p.codeChallenge,
      expiresAt: new Date(Date.now() + CODE_TTL_MS),
    },
  })
  return code
}

function issue(now: number) {
  const accessToken = randomToken()
  const refreshToken = randomToken()
  return {
    tokens: { accessToken, refreshToken, expiresIn: ACCESS_TTL_MS / 1000 } satisfies Tokens,
    fields: {
      accessHash: hashToken(accessToken),
      accessExpiresAt: new Date(now + ACCESS_TTL_MS),
      refreshHash: hashToken(refreshToken),
      refreshExpiresAt: new Date(now + REFRESH_IDLE_MS),
    },
  }
}

/** PKCE S256: base64url(sha256(verifier)), no padding. */
function challengeOf(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url')
}

/** Trades a code for tokens. The code is spent whatever the outcome. */
export async function exchangeCode(p: {
  code: string
  clientId: string
  redirectUri: string
  codeVerifier: string
}): Promise<Tokens | null> {
  const row = await prisma.mcpAuthCode.findUnique({ where: { codeHash: hashToken(p.code) } })
  if (!row) return null
  // Single use: only the request that deletes the row may go on
  const spent = await prisma.mcpAuthCode.deleteMany({ where: { id: row.id } })
  if (spent.count !== 1) return null

  const now = Date.now()
  if (row.expiresAt.getTime() <= now) return null
  if (row.clientId !== p.clientId || row.redirectUri !== p.redirectUri) return null
  // Compare digests of both sides so the check is constant-time whatever their lengths
  if (!sameHash(hashToken(challengeOf(p.codeVerifier)), hashToken(row.codeChallenge))) return null

  const client = await prisma.mcpClient.findUnique({ where: { id: row.clientId } })
  if (!client) return null
  const { tokens, fields } = issue(now)
  await prisma.mcpConnection.create({
    data: { clientId: row.clientId, personId: row.personId, clientName: client.name, ...fields },
  })
  return tokens
}

async function isAdmin(personId: string): Promise<boolean> {
  const person = await prisma.person.findUnique({ where: { id: personId }, select: { role: true, owner: true } })
  // The owner is an admin whatever the role says (as sessions treat them)
  return Boolean(person && (person.owner || person.role === 'admin'))
}

/** Rotates both tokens; the old pair stops working. */
export async function refresh(p: { refreshToken: string; clientId: string }): Promise<Tokens | null> {
  const row = await prisma.mcpConnection.findUnique({ where: { refreshHash: hashToken(p.refreshToken) } })
  if (!row || row.clientId !== p.clientId) return null
  const now = Date.now()
  if (row.refreshExpiresAt.getTime() <= now) return null
  if (!(await isAdmin(row.personId))) return null

  const { tokens, fields } = issue(now)
  // Guarded by the old hash so two refreshes with the same token can't both win
  const swapped = await prisma.mcpConnection.updateMany({
    where: { id: row.id, refreshHash: row.refreshHash },
    data: { ...fields, lastUsedAt: new Date(now) },
  })
  return swapped.count === 1 ? tokens : null
}

export async function verifyAccess(token: string): Promise<{ connectionId: string; personId: string } | null> {
  const row = await prisma.mcpConnection.findUnique({ where: { accessHash: hashToken(token) } })
  if (!row) return null
  const now = Date.now()
  if (row.accessExpiresAt.getTime() <= now) return null
  if (!(await isAdmin(row.personId))) return null
  if (now - row.lastUsedAt.getTime() >= TOUCH_MS) {
    await prisma.mcpConnection.updateMany({ where: { id: row.id }, data: { lastUsedAt: new Date(now) } })
  }
  return { connectionId: row.id, personId: row.personId }
}

export async function listConnections(): Promise<
  { id: string; clientName: string; personName: string; createdAt: string; lastUsedAt: string }[]
> {
  // Never list a connection that can no longer refresh
  await sweep()
  const rows = await prisma.mcpConnection.findMany({
    orderBy: { createdAt: 'asc' },
    include: { person: { select: { name: true } } },
  })
  return rows.map(r => ({
    id: r.id,
    clientName: r.clientName,
    personName: r.person.name,
    createdAt: r.createdAt.toISOString(),
    lastUsedAt: r.lastUsedAt.toISOString(),
  }))
}

export async function revokeConnection(id: string): Promise<boolean> {
  const { count } = await prisma.mcpConnection.deleteMany({ where: { id } })
  return count > 0
}

/** Forgets every app, code and connection (the switch is turned off). */
export async function revokeAll(): Promise<void> {
  await prisma.$transaction([
    prisma.mcpAuthCode.deleteMany(),
    prisma.mcpConnection.deleteMany(),
    prisma.mcpClient.deleteMany(),
  ])
}

/** Housekeeping: spent-by-time codes, connections idle past their refresh, and registrations nobody used. */
export async function sweep(now: Date = new Date()): Promise<void> {
  await prisma.mcpAuthCode.deleteMany({ where: { expiresAt: { lte: now } } })
  await prisma.mcpConnection.deleteMany({ where: { refreshExpiresAt: { lte: now } } })
  await prisma.mcpClient.deleteMany({
    where: {
      createdAt: { lte: new Date(now.getTime() - PENDING_CLIENT_TTL_MS) },
      connections: { none: {} },
    },
  })
}

/**
 * At server start: with the feature off (in Settings or by TAZRIM_MCP) every app, code and connection
 * is forgotten, whichever way it was turned off; with it on, expired rows are swept.
 */
export async function bootCleanup(enabled: boolean): Promise<void> {
  if (!enabled) await revokeAll()
  else await sweep()
}
