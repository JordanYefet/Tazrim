import { describe, expect, it } from 'vitest'
import { buildTopologyState, type TopologyInputs } from '../state'

const base: TopologyInputs = {
  profiles: 'updater,https,dns',
  egressActive: true,
  values: { TAZRIM_HOST: 'tazrim.internal', TAZRIM_PORT: '3000', TAZRIM_PHONE_PORT: '3001', TAZRIM_LAN_IP: '192.168.1.20' },
  network: { httpsPort: '443', certReady: true },
  version: '1.2.3',
  providers: 3,
  providerPorts: [3201, 3202, 3218],
}

describe('buildTopologyState', () => {
  it('everything on: https, isolation, updater, the gateway only as the backup door', () => {
    const s = buildTopologyState(base)
    expect(s).toMatchObject({ iso: true, https: true, updater: true, gateway: 'backup', host: 'tazrim.internal', lanSubnet: '192.168.1.0/24', providers: 3, squidPortCount: 4, squidPorts: '3128, 3201–3218' })
  })
  it('isolation off: no gateway', () => {
    expect(buildTopologyState({ ...base, egressActive: false })).toMatchObject({ iso: false, gateway: 'off', https: true })
  })
  it('https off (only one of its two parts is not enough): gateway is the way in', () => {
    expect(buildTopologyState({ ...base, profiles: 'updater' })).toMatchObject({ https: false, gateway: 'primary' })
    expect(buildTopologyState({ ...base, profiles: 'updater,https' })).toMatchObject({ https: false, gateway: 'primary' })
  })
  it('updater absent', () => {
    expect(buildTopologyState({ ...base, profiles: 'https,dns' }).updater).toBe(false)
    expect(buildTopologyState({ ...base, profiles: '' }).updater).toBe(false)
  })
  it('unknown address and no provider ports', () => {
    const s = buildTopologyState({ ...base, values: { ...base.values, TAZRIM_LAN_IP: '' }, providerPorts: [] })
    expect(s).toMatchObject({ lanIp: null, lanSubnet: null, squidPortCount: 1, squidPorts: '3128' })
  })
})
