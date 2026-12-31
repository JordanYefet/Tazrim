import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { ReadOnlyProvider } from '@/components/layout/read-only-guard'
import { UploadFlow } from '../upload-flow'

const accounts = [{ id: 'acct_demo', kind: 'BANK' as const, provider: 'leumi', displayName: 'בנק בדוי', cardLastFour: null }]
const render = (readOnly: boolean) =>
  renderToStaticMarkup(
    <ReadOnlyProvider readOnly={readOnly}>
      <UploadFlow accounts={accounts} onImported={() => {}} />
    </ReadOnlyProvider>
  )

describe('UploadFlow', () => {
  it('has a file input and the links to manage accounts', () => {
    const html = render(false)
    expect(html).toContain('type="file"')
    expect(html).toContain('גרור קובץ לכאן או בחר מהמחשב')
    expect(html).toContain('ניהול חשבונות')
    expect(html).not.toContain('קובץ לדוגמה')
  })

  it("in the demo it never opens the device's files: no file input, and it says a sample loads", () => {
    const html = render(true)
    expect(html).not.toContain('type="file"')
    expect(html).toContain('בדמו נטען קובץ לדוגמה, עם נתונים מומצאים')
    expect(html).toContain('בחר קובץ')
    expect(html).not.toContain('/settings')
  })
})
