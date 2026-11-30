import { isAuthRequired } from '@/lib/auth/config'
import { isReadOnly } from '@/lib/read-only'
import type { SettingsMode } from './sections'

/** What this server shows in Settings (lib/settings/sections.ts) */
export function settingsMode(): SettingsMode {
  return { readOnly: isReadOnly(), auth: isAuthRequired() }
}
