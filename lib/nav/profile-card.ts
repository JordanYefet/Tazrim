export type FaceTone = 'idle' | 'busy' | 'attention' | 'done' | 'failed'

/** What the avatar wears for the sync's tone: a turning ring, or a small badge in the corner */
export type AvatarMark = 'none' | 'ring' | 'code' | 'alert' | 'done' | 'failed'

export function avatarMark(tone: FaceTone, needsCode: boolean): AvatarMark {
  if (tone === 'busy') return 'ring'
  if (tone === 'attention') return needsCode ? 'code' : 'alert'
  if (tone === 'done') return 'done'
  if (tone === 'failed') return 'failed'
  return 'none'
}

export type ProfileRow = 'who' | 'sync' | 'upload' | 'categories' | 'accounts' | 'settings' | 'display' | 'signout'

/**
 * The card's rows in order: the person's own rows only with someone signed in. "who" opens
 * People and devices, so that has no row of its own; signing out sits alone below the line.
 * Categories are a row on phones only, as in the iPhone app: the sidebar has them elsewhere.
 * The read-only demo has no sync, accounts or settings: nothing can be saved there (an upload
 * works up to its save). "display" is what a visitor can still change: the look and accessibility.
 */
export function profileRows({ signedIn, readOnly = false, phone = false }: { signedIn: boolean; readOnly?: boolean; phone?: boolean }): ProfileRow[] {
  return [
    ...(signedIn && !readOnly ? (['who'] as const) : []),
    ...(readOnly ? [] : (['sync'] as const)),
    'upload',
    ...(phone ? (['categories'] as const) : []),
    ...(readOnly ? (['display'] as const) : (['accounts', 'settings'] as const)),
    ...(signedIn && !readOnly ? (['signout'] as const) : []),
  ]
}
