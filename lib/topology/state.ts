/**
 * The live topology map's state (ENG-144): what runs in this install, as plain data the map draws.
 * Pure (no Node imports), so the server builds it and the browser gets it as JSON.
 */
import { parseProfiles } from '@/updater/env-file.mjs'
import { isHttpsOn } from '@/lib/install/addresses'
import type { SquidLine } from '@/lib/egress/types'

/** off: no gateway. primary: the way in while there is no HTTPS. backup: still running beside HTTPS, as the recovery door */
export type GatewayRole = 'off' | 'primary' | 'backup'

export interface TopologyState {
  /** Network isolation: the app and the updater sit behind Squid */
  iso: boolean
  /** AdGuard + Caddy together */
  https: boolean
  updater: boolean
  gateway: GatewayRole
  version: string
  /** The name devices use with HTTPS, e.g. tazrim.internal */
  host: string
  /** This computer's home-network address; null while unknown */
  lanIp: string | null
  /** The /24 around it, or null */
  lanSubnet: string | null
  appPort: string
  phonePort: string
  httpsPort: string
  certReady: boolean
  /** Providers the household actually syncs */
  providers: number
  /** Squid's ports: the main one and one per provider */
  squidPortCount: number
  squidPorts: string
}

export interface TopologyInputs {
  profiles: string
  egressActive: boolean
  values: { TAZRIM_HOST: string; TAZRIM_PORT: string; TAZRIM_PHONE_PORT: string; TAZRIM_LAN_IP: string }
  network: { httpsPort: string; certReady: boolean }
  version: string
  providers: number
  /** Squid's provider ports (docker/squid/allowlist.json); the main port 3128 is added here */
  providerPorts: number[]
}

export const MAIN_SQUID_PORT = 3128

function portRange(ports: number[]): string {
  if (!ports.length) return String(MAIN_SQUID_PORT)
  const lo = Math.min(...ports), hi = Math.max(...ports)
  return `${MAIN_SQUID_PORT}, ${lo === hi ? lo : `${lo}–${hi}`}`
}

export function buildTopologyState(i: TopologyInputs): TopologyState {
  const https = isHttpsOn(i.profiles)
  const iso = i.egressActive
  const updater = (parseProfiles(i.profiles) ?? []).includes('updater')
  const ip = i.values.TAZRIM_LAN_IP.trim()
  const m = /^(\d{1,3}\.\d{1,3}\.\d{1,3})\.\d{1,3}$/.exec(ip)
  return {
    iso,
    https,
    updater,
    gateway: !iso ? 'off' : https ? 'backup' : 'primary',
    version: i.version,
    host: i.values.TAZRIM_HOST,
    lanIp: m ? ip : null,
    lanSubnet: m ? `${m[1]}.0/24` : null,
    appPort: i.values.TAZRIM_PORT,
    phonePort: i.values.TAZRIM_PHONE_PORT,
    httpsPort: i.network.httpsPort,
    certReady: i.network.certReady,
    providers: i.providers,
    squidPortCount: i.providerPorts.length + 1,
    squidPorts: portRange(i.providerPorts),
  }
}

/** What GET /api/topology answers */
export interface TopologyPayload {
  state: TopologyState
  /** Newest first; null when this viewer may not see the proxy's log */
  log: SquidLine[] | null
}
