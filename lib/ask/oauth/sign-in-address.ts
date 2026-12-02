// lib/ask/oauth/sign-in-address.ts
// Where the person signs in (ENG-82): the HTTPS name when HTTPS is on, else the plain local address.
import { getInstallView } from '@/lib/install/config'
import { httpsAddress, isHttpsOn } from '@/lib/install/addresses'
import { issuer } from '@/lib/ask/gate'

export async function signInAddress(): Promise<string> {
  try {
    const { values } = await getInstallView()
    if (isHttpsOn(values.COMPOSE_PROFILES) && values.TAZRIM_HOST) {
      const port = /^\d{1,5}$/.test(process.env.TAZRIM_HTTPS_PORT ?? '') ? process.env.TAZRIM_HTTPS_PORT! : '443'
      return httpsAddress(values.TAZRIM_HOST, port)
    }
  } catch {
    // an unreadable install view means the plain address
  }
  return issuer()
}
