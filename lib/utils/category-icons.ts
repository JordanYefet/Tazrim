import {
  Baby, Banknote, Briefcase, BriefcaseMedical, Car, CircleHelp, Coffee, CreditCard, FileText, Fuel, Gift,
  GraduationCap, House, Landmark, LayoutGrid, Luggage, Monitor, Percent, PersonStanding, Plane, RadioTower, Shirt,
  ShoppingCart, Sofa, Sparkles, Tag, Umbrella, Undo2, Users, UtensilsCrossed, ArrowDownLeft, ArrowLeftRight,
  ArrowUpRight, type LucideIcon,
} from 'lucide-react'

/**
 * An icon per category (ENG-169), the iPhone app's list (CategorySymbol in tazrim-apple) in lucide's shapes: the
 * starting categories by name, any other name by a word in it, else a tag. No category: a question mark.
 */
const BY_NAME: Readonly<Record<string, LucideIcon>> = {
  'אופנה': Shirt,
  'ביטוח': Umbrella,
  'דיור': House,
  'דלק, חשמל וגז': Fuel,
  'החזרים': Undo2,
  'העברה לחשבון אחר': ArrowUpRight,
  'העברה מחשבון אחר': ArrowDownLeft,
  'העברת כספים': ArrowLeftRight,
  'חינוך וילדים': GraduationCap,
  'חיסכון': Banknote,
  'חשבונות הבית': FileText,
  'חשמל ומחשבים': Monitor,
  'טיסות ותיירות': Plane,
  'מזון וצריכה': ShoppingCart,
  'מסעדות, קפה וברים': UtensilsCrossed,
  'משיכת מזומן': Banknote,
  'משכורת': Briefcase,
  'מתנות': Gift,
  'עיצוב הבית': Sofa,
  'עירייה וממשלה': Landmark,
  'פנאי, בידור וספורט': PersonStanding,
  'קוסמטיקה וטיפוח': Sparkles,
  'קצבאות': Users,
  'ריבית': Percent,
  'רפואה ובתי מרקחת': BriefcaseMedical,
  'שונות': LayoutGrid,
  'שירותי תקשורת': RadioTower,
  'תחבורה ורכבים': Car,
  'תיירות': Luggage,
}

const BY_WORD: readonly (readonly [string, LucideIcon])[] = [
  ['מסעד', UtensilsCrossed], ['קפה', Coffee], ['סופר', ShoppingCart], ['מזון', ShoppingCart], ['דלק', Fuel],
  ['רכב', Car], ['תחבור', Car], ['ביטוח', Umbrella], ['רפוא', BriefcaseMedical], ['ילד', Baby],
  ['טיס', Plane], ['חופש', Luggage], ['ספורט', PersonStanding], ['משכור', Briefcase], ['שכר', Briefcase],
  ['מתנ', Gift], ['בית', House], ['תקשור', RadioTower], ['העבר', ArrowLeftRight],
]

export function categoryIcon(name: string | null | undefined): LucideIcon {
  const key = name?.trim()
  if (!key) return CircleHelp
  return BY_NAME[key] ?? BY_WORD.find(([word]) => key.includes(word))?.[1] ?? Tag
}

/** A card payment row (no category: the cards it paid) */
export const CARD_PAYMENT_ICON = CreditCard
/** A transfer between own accounts */
export const TRANSFER_ICON = ArrowLeftRight
