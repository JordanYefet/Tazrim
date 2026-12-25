import { Skeleton, SkeletonGroup } from '@/components/ui/skeleton'
import type { SettingsGroup } from '@/lib/settings/sections'
import { cn } from '@/lib/utils/cn'

/** A settings card on its way: a few label-and-control rows on the card's own surface. `className` sets its height. */
export function SettingsCardSkeleton({ rows = 3, className }: { rows?: number; className?: string }) {
  return (
    <SkeletonGroup className={cn('overflow-hidden rounded-2xl surface p-4 md:p-6', className)}>
      <div className="space-y-6">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex items-center justify-between gap-6">
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-4 w-32 max-w-full" />
              <Skeleton className="h-3 w-64 max-w-full" />
            </div>
            <Skeleton className="h-9 w-20 shrink-0" />
          </div>
        ))}
      </div>
    </SkeletonGroup>
  )
}

/** Each tab's first sections, about as tall as the real ones (phone, then md): what fills the first screen */
const SHAPES: Record<SettingsGroup, { rows: number; className: string }[]> = {
  general: [
    { rows: 5, className: 'h-[47rem] md:h-[27rem]' },
    { rows: 8, className: 'h-[74rem] md:h-[61rem]' },
  ],
  data: [
    { rows: 7, className: 'h-[49rem] md:h-[39rem]' },
    { rows: 4, className: 'h-[36rem] md:h-[21rem]' },
  ],
  access: [
    { rows: 3, className: 'h-72' },
    { rows: 3, className: 'h-72' },
  ],
  advanced: [
    { rows: 6, className: 'h-[52rem] md:h-[34rem]' },
    { rows: 8, className: 'h-[60rem]' },
  ],
}

/** A whole tab while the server gathers it (app/settings/<tab>/loading.tsx): the tab bar above is already there */
export function SettingsTabSkeleton({ tab }: { tab: SettingsGroup }) {
  return (
    <div className="space-y-10">
      {SHAPES[tab].map((s, i) => (
        <div key={i} className="space-y-4">
          <SkeletonGroup>
            <Skeleton className="h-7 w-36" />
          </SkeletonGroup>
          <SettingsCardSkeleton {...s} />
        </div>
      ))}
    </div>
  )
}
