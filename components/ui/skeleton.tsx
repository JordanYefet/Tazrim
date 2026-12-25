import { cn } from '@/lib/utils/cn'

/** One grey block standing in for content on its way; size it with a class. Decorative: SkeletonGroup says it is loading. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn('skeleton rounded-lg', className)} />
}

/**
 * Around the Skeletons of one waiting part. They show only when the wait is felt (app/globals.css,
 * .skeleton-group): content that comes quickly just appears, with no grey flash before it.
 */
export function SkeletonGroup({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <div role="status" className={cn('skeleton-group', className)}>
      <span className="sr-only">טוען</span>
      {children}
    </div>
  )
}
