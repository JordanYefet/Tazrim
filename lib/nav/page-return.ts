/**
 * The section a path belongs to, for the shorter entrance on a return (ENG-173): the first path segment
 * ("/banks/acct_x" → "banks"), "/" for the overview, and the three insights pages count as one section.
 */
export function pageSection(pathname: string): string {
  const first = pathname.split('/')[1] ?? ''
  if (first === 'recurring' || first === 'projection' || first === 'analysis') return 'insights'
  return first || '/'
}
