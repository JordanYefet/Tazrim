/** The live topology map's server side (ENG-144): gathers the inputs of buildTopologyState */
import { egressActive } from '@/lib/egress/config'
import { householdProviderIds } from '@/lib/egress/household'
import { PROVIDER_PORTS } from '@/lib/egress/provider-ports'
import { recentLines } from '@/lib/egress/squid-log'
import { getInstallView } from '@/lib/install/config'
import { getNetworkInfo } from '@/lib/install/network'
import { isReadOnly } from '@/lib/read-only'
import { CURRENT_VERSION } from '@/lib/updates/check'
import { buildTopologyState, type TopologyPayload, type TopologyState } from './state'

/** Example values for the public demo, which has no install of its own */
const DEMO = { TAZRIM_HOST: 'tazrim.internal', TAZRIM_PORT: '3000', TAZRIM_PHONE_PORT: '3001', TAZRIM_LAN_IP: '192.168.1.20' }

export async function loadTopologyState(): Promise<TopologyState> {
  const [install, network, providers] = await Promise.all([
    getInstallView().catch(() => null),
    getNetworkInfo().catch(() => null),
    householdProviderIds().catch(() => [] as string[]),
  ])
  const demo = isReadOnly()
  return buildTopologyState({
    profiles: demo ? 'updater,https,dns' : (install?.values.COMPOSE_PROFILES ?? ''),
    egressActive: demo ? true : egressActive(),
    values: demo || !install ? DEMO : install.values,
    network: { httpsPort: network?.httpsPort ?? '443', certReady: network?.certReady ?? false },
    version: CURRENT_VERSION,
    providers: providers.length,
    providerPorts: Object.values(PROVIDER_PORTS),
  })
}

/** The state, plus the proxy's last requests when `withLog` (the viewer may see egress data) and isolation is on */
export async function loadTopology(withLog: boolean): Promise<TopologyPayload> {
  const state = await loadTopologyState()
  return { state, log: withLog && state.iso && !isReadOnly() ? recentLines(6) : null }
}
