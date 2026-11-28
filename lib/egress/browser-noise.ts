/**
 * Chrome's own background hosts (ENG-143): what the sync browser asks for by itself (network time,
 * component updates, sign-in, autofill, password-leak check, safe browsing, download servers), not
 * anything a bank's page needs. They stay blocked; the screens that list refusals show them apart so
 * nobody tries to approve them. Deliberately NOT here: www.google.com (a page's reCAPTCHA) and
 * analytics or tag managers (pages load those, and login may need them).
 */
const EXACT = [
  'clients2.google.com',
  'update.googleapis.com',
  'accounts.google.com',
  'content-autofill.googleapis.com',
  'passwordsleakcheck-pa.googleapis.com',
  'optimizationguide-pa.googleapis.com',
  'safebrowsing.googleapis.com',
  'redirector.gvt1.com',
  'edgedl.me.gvt1.com',
] as const

/** Chrome uses many subdomains of these (the "*.gvt1.com" entry) */
const SUFFIXES = ['.gvt1.com'] as const

/** True for a host that is Chrome's own traffic; case and a trailing dot or leading dot are ignored */
export function isBrowserNoise(host: string): boolean {
  const h = host.trim().toLowerCase().replace(/^\./, '').replace(/\.$/, '')
  if (!h) return false
  return (EXACT as readonly string[]).includes(h) || SUFFIXES.some(s => h.endsWith(s))
}

/** Splits refused hosts into the page's and the browser's own, order kept */
export function splitBrowserNoise<T>(items: T[], host: (t: T) => string): { page: T[]; browser: T[] } {
  const page: T[] = []
  const browser: T[] = []
  for (const t of items) (isBrowserNoise(host(t)) ? browser : page).push(t)
  return { page, browser }
}

/** The one dimmed line that stands for them */
export function browserNoiseLine(n: number): string {
  return `ועוד ${n} פניות של הדפדפן עצמו, לא צריך לאשר`
}
