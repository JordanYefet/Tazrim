'use client'

import { ThemeProvider } from 'next-themes'
import { VaultUnlockHost } from '@/components/vault/unlock'
import { PageReturn } from '@/components/layout/page-return'

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
      <PageReturn />
      {children}
      <VaultUnlockHost />
    </ThemeProvider>
  )
}
