import { afterEach, describe, expect, it, vi } from 'vitest'
import { isReadOnly, isWriteBlocked, isWriteBlockedWhileUpdating } from '../read-only'

describe('isWriteBlocked', () => {
  it('lets reads through', () => {
    for (const method of ['GET', 'HEAD', 'OPTIONS', 'get']) expect(isWriteBlocked(method, '/api/accounts')).toBe(false)
  })

  it('blocks every write to the API', () => {
    expect(isWriteBlocked('POST', '/api/upload')).toBe(true)
    expect(isWriteBlocked('PATCH', '/api/bank/transactions/abc')).toBe(true)
    expect(isWriteBlocked('PUT', '/api/categories/1')).toBe(true)
    expect(isWriteBlocked('DELETE', '/api/accounts/abc')).toBe(true)
    expect(isWriteBlocked('post', '/api/data/delete-all')).toBe(true)
  })

  it('lets the previews through: they only read', () => {
    expect(isWriteBlocked('POST', '/api/upload/preview')).toBe(false)
    expect(isWriteBlocked('POST', '/api/recurring/manual/preview')).toBe(false)
    expect(isWriteBlocked('POST', '/api/upload/preview/')).toBe(false)
  })

  it('lets the accessibility options through: the route only sets a cookie in the demo', () => {
    expect(isWriteBlocked('PUT', '/api/preferences/accessibility')).toBe(false)
    expect(isWriteBlocked('PUT', '/api/preferences/background')).toBe(true)
  })

  it('does not treat a lookalike path as a preview', () => {
    expect(isWriteBlocked('POST', '/api/upload/preview-and-save')).toBe(true)
    expect(isWriteBlocked('POST', '/api/upload/x/preview')).toBe(true)
  })

  it('leaves non-API paths alone', () => {
    expect(isWriteBlocked('POST', '/settings')).toBe(false)
  })
})

describe('isReadOnly', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('is on only for TAZRIM_READ_ONLY=1 or true', () => {
    vi.stubEnv('TAZRIM_READ_ONLY', '1')
    expect(isReadOnly()).toBe(true)
    vi.stubEnv('TAZRIM_READ_ONLY', 'true')
    expect(isReadOnly()).toBe(true)
    vi.stubEnv('TAZRIM_READ_ONLY', '0')
    expect(isReadOnly()).toBe(false)
    vi.stubEnv('TAZRIM_READ_ONLY', '')
    expect(isReadOnly()).toBe(false)
  })
})

describe('isWriteBlockedWhileUpdating', () => {
  it('blocks writes like read-only mode does', () => {
    expect(isWriteBlockedWhileUpdating('POST', '/api/upload')).toBe(true)
    expect(isWriteBlockedWhileUpdating('GET', '/api/summary')).toBe(false)
    expect(isWriteBlockedWhileUpdating('POST', '/api/upload/preview')).toBe(false)
  })

  it('keeps the update routes themselves open', () => {
    expect(isWriteBlockedWhileUpdating('POST', '/api/updates/start')).toBe(false)
    expect(isWriteBlockedWhileUpdating('POST', '/api/updates/')).toBe(false)
    expect(isWriteBlockedWhileUpdating('POST', '/api/updatesx')).toBe(true)
  })

  it('keeps Ask Tazrim (ENG-82) reading during an update: the endpoint and the token exchange, not its neighbours', () => {
    expect(isWriteBlockedWhileUpdating('POST', '/api/mcp')).toBe(false)
    expect(isWriteBlockedWhileUpdating('POST', '/api/mcp/')).toBe(false)
    expect(isWriteBlockedWhileUpdating('POST', '/api/mcp/oauth/token')).toBe(false)
    expect(isWriteBlockedWhileUpdating('POST', '/api/mcp/oauth/approve')).toBe(true)
    expect(isWriteBlockedWhileUpdating('POST', '/api/mcp/oauth/register')).toBe(true)
    expect(isWriteBlockedWhileUpdating('POST', '/api/mcpx')).toBe(true)
  })
})
