import { cookies } from 'next/headers'
import { LIST_PREFS_COOKIE, parseListPrefs, type ListPrefs } from './list-prefs'

/** The list choices remembered in this browser */
export async function getListPrefs(): Promise<ListPrefs> {
  return parseListPrefs((await cookies()).get(LIST_PREFS_COOKIE)?.value)
}
