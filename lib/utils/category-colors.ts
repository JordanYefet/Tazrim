/**
 * A fixed colour per category, the same on every page, period and account, and the same in the iPhone app
 * (ENG-167; tazrim-apple mirrors this table and the hash in CategoryColors.swift: change both together).
 *
 * The colour no longer comes from a category's rank in the year's spending: that rank moved with the year, the
 * account and every new row, so a category changed colour from page to page, and a category with no spending in
 * the year had no colour at all. Now each starting category has its own slot in a 20-colour palette, and any other
 * name gets a slot from a stable hash of its name. Nothing is stored: the name decides.
 *
 * Colours are CSS vars (`--category-N`, defined per theme in globals.css) so SSR markup matches and the colour
 * switches with the theme without a flash.
 */

/** The number of colours in the category palette (`--category-1` … `--category-20`) */
export const CATEGORY_PALETTE_SIZE = 20

/**
 * The starting categories' slots, spread so neighbours in the pickers and charts differ. The income categories
 * reuse expense colours: the two kinds are never listed together.
 */
export const CATEGORY_SLOT_BY_NAME: Readonly<Record<string, number>> = {
  'מזון וצריכה': 2,
  'מסעדות, קפה וברים': 7,
  'דלק, חשמל וגז': 12,
  'תחבורה ורכבים': 10,
  'אופנה': 8,
  'עיצוב הבית': 14,
  'חשמל ומחשבים': 11,
  'שירותי תקשורת': 1,
  'ביטוח': 16,
  'רפואה ובתי מרקחת': 4,
  'קוסמטיקה וטיפוח': 15,
  'פנאי, בידור וספורט': 5,
  'טיסות ותיירות': 6,
  'עירייה וממשלה': 17,
  'משיכת מזומן': 9,
  'העברת כספים': 19,
  'שונות': 13,
  'דיור': 3,
  'חשבונות הבית': 18,
  'חינוך וילדים': 20,
  'חיסכון': 6,
  'משכורת': 2,
  'קצבאות': 10,
  'החזרים': 7,
  'ריבית': 12,
  'העברה מחשבון אחר': 5,
}

/** FNV-1a (32-bit) over the name's UTF-16 code units: the iPhone app hashes `name.utf16` the same way */
export function categoryNameHash(name: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < name.length; i++) {
    h ^= name.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h >>> 0
}

/** The palette slot (1-20) of a category, by its name */
export function categorySlot(name: string): number {
  const key = name.trim()
  return CATEGORY_SLOT_BY_NAME[key] ?? (categoryNameHash(key) % CATEGORY_PALETTE_SIZE) + 1
}

/** The CSS colour of a category, by its name */
export function categoryColorOf(name: string): string {
  return categoryColor(categorySlot(name))
}

/** Each category's colour. The order no longer matters: a category's colour depends on its name only. */
export function categoryColorMap(categories: readonly string[]): Record<string, string> {
  return Object.fromEntries(categories.map(c => [c, categoryColorOf(c)]))
}

/** The CSS colour of category slot `n` (1-20) */
export function categoryColor(n: number): string {
  return `var(--category-${n})`
}

/** The "everything else" lump of a chart (not a category) */
export const OTHER_COLOR = 'hsl(var(--muted-foreground) / 0.5)'
