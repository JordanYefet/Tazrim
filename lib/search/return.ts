/**
 * The search survives a result opened from it (ENG-170, as the iPhone app's search tab): following a result from
 * /search keeps its query string here, and the phone's search tab leads back to that search while the
 * account page it opened (or another account page) is shown. Leaving for any other page clears it, so a fresh
 * search starts empty. The query itself stays in the URL (lib/search/query.ts), so a search stays linkable.
 */
export const SEARCH_RETURN_KEY = 'tazrim:search-return'

/** Pages a result opens: an account's page (`/banks/<id>`, `/cards/<id>`). Only there is the search kept. */
export function keepsSearch(pathname: string): boolean {
  return /^\/(banks|cards)\/[^/]+/.test(pathname)
}

/** Remember the search a result was opened from (its query string without the leading "?"). */
export function rememberSearch(query: string) {
  try {
    if (query) window.sessionStorage.setItem(SEARCH_RETURN_KEY, query)
    else window.sessionStorage.removeItem(SEARCH_RETURN_KEY)
  } catch {}
}

export function readSearchReturn(): string {
  try {
    return window.sessionStorage.getItem(SEARCH_RETURN_KEY) ?? ''
  } catch {
    return ''
  }
}

export function forgetSearch() {
  try {
    window.sessionStorage.removeItem(SEARCH_RETURN_KEY)
  } catch {}
}

/**
 * Where the search tab leads: back to the kept search on an account page, else an empty search. That one names the
 * year its category tiles show, so a page the browser kept from another year is never the one that opens.
 */
export function searchHref(pathname: string, kept: string, year: number): string {
  return keepsSearch(pathname) && kept ? `/search?${kept}` : `/search?year=${year}`
}
