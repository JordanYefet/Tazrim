import { cn } from '@/lib/utils/cn'

/**
 * One section of a Settings tab (what used to be a page of its own). It carries the id the
 * anchors point at (/settings/advanced#egress) and, for a section whose component has no heading
 * of its own, the title and a line under it. Sections whose component has one pass no title.
 * `data-settings-block` is how the shell finds the section to scroll to and pulse.
 */
export function SettingsBlock({
  id,
  title,
  description,
  children,
  className,
}: {
  id: string
  title?: string
  description?: string
  children: React.ReactNode
  className?: string
}) {
  return (
    <section id={id} data-settings-block aria-labelledby={title ? `${id}-title` : undefined} className={cn('settings-block min-w-0 space-y-4', className)}>
      {title && (
        <div className="space-y-1">
          <h2 id={`${id}-title`} className="text-xl font-semibold tracking-tight">{title}</h2>
          {description && <p className="text-sm text-muted-foreground text-pretty">{description}</p>}
        </div>
      )}
      {children}
    </section>
  )
}
