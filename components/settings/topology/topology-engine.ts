/**
 * The live topology map's drawing engine (ENG-144), ported from the approved mockup.
 * Three stacked layers in `stage`: lines (svg) -> packets (html, Web Animations on transform/opacity,
 * so the compositor runs them at the display's refresh rate) -> parts and every label (svg).
 * Only running parts are drawn; when the state changes the map re-flows and the viewBox height tweens.
 * Everything is English (the block is dir=ltr). Nothing here touches React: mount, update(state), destroy().
 */
import type { TopologyState } from '@/lib/topology/state'

const NS = 'http://www.w3.org/2000/svg'

type Pt = [number, number]
type Kind = 'base' | 'app' | 'ok' | 'upd' | 'warn' | 'deny' | 'faint'
type Mode = 'wide' | 'tall'
type Box = { x0: number; y0: number; x1: number; y1: number }

const ICON: Record<string, string> = {
  phone: 'M8 2.5h8a1.5 1.5 0 0 1 1.5 1.5v16a1.5 1.5 0 0 1-1.5 1.5H8A1.5 1.5 0 0 1 6.5 20V4A1.5 1.5 0 0 1 8 2.5z M11 18h2',
  mac: 'M5 5h14a1 1 0 0 1 1 1v10H4V6a1 1 0 0 1 1-1z M2 19h20',
  adguard: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M3.5 12h17 M12 3c2.6 2.6 3.6 5.8 3.6 9s-1 6.4-3.6 9 M12 3c-2.6 2.6-3.6 5.8-3.6 9s1 6.4 3.6 9',
  caddy: 'M6 11h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1z M8.5 11V8a3.5 3.5 0 0 1 7 0v3 M12 15v2',
  gateway: 'M4 8h14 M14.5 4.5L18 8l-3.5 3.5 M20 16H6 M9.5 12.5L6 16l3.5 3.5',
  tazrim: 'M3 15.5c2.2-5 4.4-5 6 0s3.8 5 6 0 3.8-5 6-1.5 M3 9.5c2.2-3 4.4-3 6 0',
  updater: 'M19.5 12a7.5 7.5 0 1 1-2.2-5.3 M19.5 4.5v4.2h-4.2',
  squid: 'M12 3l7.5 2.8v5.8c0 4.4-3.2 7.9-7.5 9.2-4.3-1.3-7.5-4.8-7.5-9.2V5.8z M9 12l2.2 2.2L15.5 10',
  banks: 'M3 9.5L12 4l9 5.5 M5.5 10.5v7 M10 10.5v7 M14 10.5v7 M18.5 10.5v7 M3 20h18',
  github: 'M8.5 7.5L4 12l4.5 4.5 M15.5 7.5L20 12l-4.5 4.5 M13.5 5l-3 14',
  any: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M5.6 5.6l12.8 12.8',
}

export interface TopologyEngine {
  update(state: TopologyState): void
  destroy(): void
}

export function createTopology(stage: HTMLElement, initial: TopologyState): TopologyEngine {
  let S = initial
  let dead = false
  const reduce = matchMedia('(prefers-reduced-motion: reduce)')
  const timeouts = new Set<ReturnType<typeof setTimeout>>()
  const later = (fn: () => void, ms: number) => {
    const t = setTimeout(() => { timeouts.delete(t); fn() }, ms)
    timeouts.add(t)
    return t
  }

  const el = (tag: string, attrs: Record<string, string | number>, parent?: Element) => {
    const e = document.createElementNS(NS, tag)
    for (const k in attrs) e.setAttribute(k, String(attrs[k]))
    if (parent) parent.appendChild(e)
    return e
  }
  const html = (tag: string, cls: string, parent?: Element) => {
    const e = document.createElement(tag)
    e.className = cls
    if (parent) parent.appendChild(e)
    return e
  }

  // ---- DOM: base svg, packet layer, top svg, card
  stage.textContent = ''
  const svgB = el('svg', { class: 't-svg', viewBox: '0 0 1000 580', 'aria-hidden': 'true' }) as SVGSVGElement
  const gHulls = el('g', {}, svgB), gEdges = el('g', {}, svgB), gFx = el('g', {}, svgB)
  const mp = el('path', { fill: 'none', stroke: 'none' }, svgB) as SVGPathElement
  stage.appendChild(svgB)
  const pk = html('div', 't-pk'); pk.setAttribute('aria-hidden', 'true')
  const pkIn = html('div', 't-pk-in', pk)
  stage.appendChild(pk)
  const svgT = el('svg', { class: 't-svg-top', viewBox: '0 0 1000 580', role: 'group', 'aria-label': 'Network topology of this Tazrim install: parts you can open for details' }) as SVGSVGElement
  const gNodes = el('g', {}, svgT), gChips = el('g', {}, svgT), gLabels = el('g', {}, svgT)
  stage.appendChild(svgT)
  const tip = html('div', 'tip'); tip.setAttribute('role', 'status')
  stage.appendChild(tip)

  const vis = (id: string): boolean => {
    switch (id) {
      case 'adguard': case 'caddy': return S.https
      case 'gateway': return S.gateway !== 'off'
      case 'squid': return S.iso
      case 'updater': case 'github': return S.updater
      default: return true
    }
  }
  const httpsUrl = () => `https://${S.host}${S.httpsPort && S.httpsPort !== '443' ? `:${S.httpsPort}` : ''}`
  const phoneUrl = () => (S.lanIp ? `http://${S.lanIp}:${S.phonePort}` : `http://this-computer:${S.phonePort}`)

  interface NodeDef { name: string; core?: boolean; svc?: boolean; sub: () => string; tip: () => [string, string][] }
  const NODES: Record<string, NodeDef> = {
    phone: { name: 'Phone', sub: () => (S.https ? S.host : S.lanIp ? `${S.lanIp}:${S.phonePort}` : `:${S.phonePort}`), tip: () => [['Reaches', S.https ? httpsUrl() : phoneUrl()], ['Passwords', S.https ? 'encrypted on the Wi-Fi' : 'sent in the clear on the Wi-Fi'], ['Passkeys', S.https ? 'available' : 'need HTTPS']] },
    mac: {
      name: 'This computer',
      sub: () => (S.https ? S.host : `localhost:${S.appPort}`),
      tip: () => [
        ['Reaches', S.https ? httpsUrl() : `http://localhost:${S.appPort}`],
        ['Path', S.https ? 'caddy → tazrim' : S.gateway === 'primary' ? 'gateway → tazrim' : 'straight to tazrim'],
        ...(S.gateway === 'backup' ? ([['Recovery', `localhost:${S.appPort} via the gateway`]] as [string, string][]) : []),
      ],
    },
    adguard: { name: 'AdGuard', svc: true, sub: () => 'dns :53', tip: () => [['Role', 'split DNS for the home network'], ['Answers', `${S.host} → ${S.lanIp ?? 'this computer'}`], ['Comes with', 'Caddy (one switch)']] },
    caddy: { name: 'Caddy', svc: true, sub: () => `:${S.httpsPort} · cert ${S.certReady ? 'ok' : 'pending'}`, tip: () => [['Role', 'TLS for every device'], ['Certificate', S.certReady ? 'local CA, renews itself' : 'being created, a few seconds'], ['Networks', S.iso ? 'default, inside' : 'default'], ['Comes with', 'AdGuard (one switch)']] },
    gateway: {
      name: 'Gateway',
      svc: true,
      sub: () => (S.gateway === 'backup' ? 'backup door' : `:${S.appPort} · :${S.phonePort}`),
      tip: () => [
        S.gateway === 'backup' ? ['Role', "this computer's recovery door, and where a new phone downloads the certificate"] : ['Role', 'publishes the app ports while there is no HTTPS'],
        ['Ports', `127.0.0.1:${S.appPort}, :${S.phonePort}`],
        ['Networks', 'default, inside'],
      ],
    },
    tazrim: { name: 'Tazrim', core: true, sub: () => `v${S.version}`, tip: () => [['Image', `ghcr.io/jordanyefet/tazrim:${S.version}`], ['Networks', S.iso ? 'app-net, inside' : 'default'], ['Egress', S.iso ? 'only through Squid' : 'anywhere, unfiltered']] },
    updater: { name: 'Updater', svc: true, sub: () => 'helper', tip: () => [['Role', 'updates, backups, egress lists'], ['Networks', S.iso ? 'updater-net, inside' : 'default'], ['Egress', S.iso ? 'api.github.com only' : 'anywhere, unfiltered']] },
    squid: { name: 'Squid', svc: true, sub: () => `${S.squidPortCount} ports`, tip: () => [['Image', 'ubuntu/squid:6.13'], ['Listens', S.squidPorts], ['Rule', 'each bank port reaches only that bank'], ['Networks', 'app-net, updater-net, default']] },
    banks: { name: 'Banks & cards', sub: () => (S.iso ? `${S.providers} ${S.providers === 1 ? 'provider' : 'providers'}` : 'reachable'), tip: () => [['Allowed', S.iso ? `the hosts of the ${S.providers} ${S.providers === 1 ? 'provider' : 'providers'} you sync` : 'everything (isolation off)']] },
    github: { name: 'GitHub', sub: () => 'api.github.com', tip: () => [['Who', 'the updater, for the release check'], ['How', S.iso ? 'through Squid, nothing else allowed' : 'direct']] },
    any: { name: 'Everything else', sub: () => (S.iso ? 'denied' : 'open'), tip: () => [['From Tazrim', S.iso ? 'denied and logged' : 'allowed, not logged']] },
  }
  const LANN = ['phone', 'mac'], NETN = ['banks', 'github', 'any']
  const HOSTN = ['adguard', 'caddy', 'gateway', 'tazrim', 'updater', 'squid']
  const INSIDE = ['caddy', 'gateway', 'tazrim', 'updater']

  let mode: Mode = 'wide'
  interface HullDef { id: string; label: string; sub: () => string; on: () => boolean; dashed?: boolean; accent?: boolean }
  const HULLS: HullDef[] = [
    { id: 'lan', label: 'LAN', sub: () => S.lanSubnet ?? 'home network', on: () => true },
    { id: 'host', label: 'Docker host', sub: () => (S.iso ? 'compose + egress override' : 'compose'), on: () => true },
    { id: 'net', label: 'Internet', sub: () => '', on: () => true, dashed: true },
    { id: 'inside', label: 'inside', sub: () => (mode === 'tall' ? 'no route out' : 'internal · 172.31.3.0/24 · no route out'), on: () => S.iso, accent: true },
  ]

  interface EdgeDef { id: string; a: string; b: string; k: Kind; label?: () => string; on: () => boolean }
  const EDGES: EdgeDef[] = [
    { id: 'e1', a: 'phone', b: 'adguard', k: 'base', label: () => 'dns :53', on: () => true },
    { id: 'e2', a: 'phone', b: 'caddy', k: 'app', label: () => `https :${S.httpsPort}`, on: () => true },
    { id: 'e3', a: 'caddy', b: 'tazrim', k: 'app', on: () => true },
    { id: 'e4', a: 'phone', b: 'gateway', k: 'warn', label: () => `http :${S.phonePort}`, on: () => !S.https },
    { id: 'e4b', a: 'phone', b: 'gateway', k: 'faint', label: () => `setup :${S.phonePort}`, on: () => S.https },
    { id: 'e5', a: 'phone', b: 'tazrim', k: 'warn', label: () => `http :${S.phonePort}`, on: () => !S.iso && !S.https },
    { id: 'e18', a: 'mac', b: 'adguard', k: 'base', on: () => true },
    { id: 'e19', a: 'mac', b: 'caddy', k: 'app', label: () => `https :${S.httpsPort}`, on: () => true },
    { id: 'e6', a: 'mac', b: 'gateway', k: 'app', label: () => `:${S.appPort}`, on: () => !S.https },
    { id: 'e6b', a: 'mac', b: 'gateway', k: 'faint', label: () => `localhost:${S.appPort}`, on: () => S.https },
    { id: 'e7', a: 'gateway', b: 'tazrim', k: 'app', on: () => !S.https },
    { id: 'e7b', a: 'gateway', b: 'tazrim', k: 'faint', on: () => S.https },
    { id: 'e8', a: 'mac', b: 'tazrim', k: 'app', label: () => `:${S.appPort}`, on: () => !S.iso && !S.https },
    { id: 'e17', a: 'updater', b: 'tazrim', k: 'base', on: () => true },
    { id: 'e9', a: 'tazrim', b: 'squid', k: 'ok', label: () => 'app-net', on: () => true },
    { id: 'e10', a: 'updater', b: 'squid', k: 'upd', label: () => 'updater-net', on: () => true },
    { id: 'e11', a: 'squid', b: 'banks', k: 'ok', on: () => true },
    { id: 'e12', a: 'squid', b: 'github', k: 'upd', on: () => true },
    { id: 'e13', a: 'squid', b: 'any', k: 'deny', on: () => true },
    { id: 'e14', a: 'tazrim', b: 'banks', k: 'warn', on: () => !S.iso },
    { id: 'e15', a: 'tazrim', b: 'any', k: 'warn', label: () => 'unfiltered', on: () => !S.iso },
    { id: 'e16', a: 'updater', b: 'github', k: 'warn', on: () => !S.iso },
  ]
  const edgeOn = (e: EdgeDef) => vis(e.a) && vis(e.b) && e.on()

  interface RouteDef { r: string[]; k: string; every: number; on: () => boolean; size?: number; block?: boolean }
  const ROUTES: RouteDef[] = [
    { r: ['phone', 'adguard'], k: 'dns', every: 4.6, on: () => S.https, size: 2.6 },
    { r: ['mac', 'adguard'], k: 'dns', every: 6.2, on: () => S.https, size: 2.6 },
    { r: ['phone', 'caddy', 'tazrim'], k: 'app', every: 3.1, on: () => S.https },
    { r: ['mac', 'caddy', 'tazrim'], k: 'app', every: 4.2, on: () => S.https },
    { r: ['phone', 'gateway', 'tazrim'], k: 'warn', every: 3.4, on: () => S.gateway === 'primary' },
    { r: ['phone', 'tazrim'], k: 'warn', every: 3.4, on: () => !S.iso && !S.https },
    { r: ['mac', 'gateway', 'tazrim'], k: 'app', every: 4.2, on: () => S.gateway === 'primary' },
    { r: ['mac', 'tazrim'], k: 'app', every: 4.2, on: () => !S.iso && !S.https },
    { r: ['tazrim', 'squid', 'banks'], k: 'ok', every: 2.1, on: () => S.iso },
    { r: ['tazrim', 'squid'], k: 'deny', every: 5.4, on: () => S.iso, block: true },
    { r: ['updater', 'squid', 'github'], k: 'upd', every: 8.5, on: () => S.iso },
    { r: ['tazrim', 'banks'], k: 'ok', every: 2.1, on: () => !S.iso },
    { r: ['tazrim', 'any'], k: 'warn', every: 4.4, on: () => !S.iso },
    { r: ['updater', 'github'], k: 'warn', every: 8.5, on: () => !S.iso },
  ]
  const routeOn = (r: RouteDef) => r.on() && r.r.every(vis)

  // ---- hulls: the area is drawn under the lines, its name chip above them
  interface HullEl { rect: SVGElement; g: SVGElement; chip: SVGElement; lab: SVGTextContentElement; sub: SVGTextContentElement; def: HullDef; lw: number; sw: number; cur: { x: number; y: number; w: number; h: number; a: number } }
  const hullEls: Record<string, HullEl> = {}
  for (const h of HULLS) {
    const rect = el('rect', { rx: h.accent ? 12 : 26, fill: h.accent ? 'var(--t-inside)' : 'var(--t-hull)', stroke: h.accent ? 'var(--t-inside-edge)' : 'var(--t-hull-edge)', 'stroke-width': h.accent ? 1.4 : 1, 'stroke-dasharray': h.dashed ? '4 6' : 'none' }, gHulls)
    const g = el('g', {}, gChips)
    const chip = el('rect', { class: 'hull-chip' + (h.accent ? ' inside-chip' : ''), height: 20, rx: 10 }, g)
    const lab = el('text', { class: 'hull-label' + (h.accent ? ' inside-label' : '') }, g) as SVGTextContentElement
    lab.textContent = h.label
    const sub = el('text', { class: 'hull-sub' }, g) as SVGTextContentElement
    hullEls[h.id] = { rect, g, chip, lab, sub, def: h, lw: 0, sw: 0, cur: { x: 0, y: 0, w: 0, h: 0, a: h.on() ? 1 : 0 } }
  }

  // ---- nodes
  interface NodeEl { g: SVGElement; body: SVGElement; lab: SVGTextContentElement; sub: SVGTextContentElement; size: number; def: NodeDef; bt: number; f: number; cur: { x: number; y: number; a: number } }
  const nodeEls: Record<string, NodeEl> = {}
  let focus: string | null = null
  let how: 'hover' | 'pin' | 'key' | null = null
  for (const id in NODES) {
    const d = NODES[id]
    const size = d.core ? 72 : 54
    const g = el('g', { class: 'node' + (d.core ? ' core' : ''), tabindex: 0, role: 'button', 'aria-label': d.name }, gNodes)
    const body = el('g', {}, g)
    el('rect', { class: 'tile', x: -size / 2, y: -size / 2, width: size, height: size, rx: d.core ? 22 : 17 }, body)
    const s = d.core ? 1.35 : 1
    const ic = el('g', { transform: `translate(${-12 * s} ${-12 * s}) scale(${s})` }, body)
    el('path', { class: 'icon', d: ICON[id] }, ic)
    if (d.svc) {
      el('circle', { class: 'ring', cx: size / 2 - 5, cy: -size / 2 + 5, r: 4 }, body)
      el('circle', { class: 'dot-on', cx: size / 2 - 5, cy: -size / 2 + 5, r: 4, stroke: 'var(--t-panel)', 'stroke-width': 2 }, body)
    }
    const lab = el('text', { class: 'nlabel', y: size / 2 + 18 }, g) as SVGTextContentElement
    lab.textContent = d.name
    const sub = el('text', { class: 'nsub', y: size / 2 + 32 }, g) as SVGTextContentElement
    nodeEls[id] = { g, body, lab, sub, size, def: d, bt: 1, f: 1, cur: { x: 0, y: 0, a: vis(id) ? 1 : 0 } }
    g.addEventListener('pointerenter', (ev) => { if ((ev as PointerEvent).pointerType === 'mouse') openTip(id, 'hover') })
    g.addEventListener('pointerleave', (ev) => { if ((ev as PointerEvent).pointerType === 'mouse' && how === 'hover') closeTip() })
    g.addEventListener('click', (ev) => {
      ev.stopPropagation()
      if (focus === id && how === 'hover') { how = 'pin'; return }
      if (focus === id) closeTip(); else openTip(id, 'pin')
    })
    g.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); if (focus === id) closeTip(); else openTip(id, 'pin') }
    })
    g.addEventListener('focus', () => { if (g.matches(':focus-visible')) openTip(id, 'key') })
    g.addEventListener('blur', () => { if (how === 'key' && focus === id) closeTip() })
  }

  // ---- edges
  interface EdgeEl { path: SVGPathElement; lab: SVGElement | null; labRect: SVGElement | null; labText: SVGTextContentElement | null; w: number; lt: number; def: EdgeDef; a: number }
  const edgeEls: Record<string, EdgeEl> = {}
  for (const e of EDGES) {
    const path = el('path', { class: 'edge k-' + e.k }, gEdges) as SVGPathElement
    let lab: SVGElement | null = null, labRect: SVGElement | null = null, labText: SVGTextContentElement | null = null
    if (e.label) {
      lab = el('g', { class: 'elabel' }, gLabels)
      labRect = el('rect', { y: -8.5, height: 17, rx: 8.5 }, lab)
      labText = el('text', { 'text-anchor': 'middle', y: 3.5 }, lab) as SVGTextContentElement
    }
    edgeEls[e.id] = { path, lab, labRect, labText, w: 0, lt: 0.5, def: e, a: edgeOn(e) ? 1 : 0 }
  }
  function setLabels() {
    for (const id in edgeEls) {
      const e = edgeEls[id]
      if (!e.def.label || !e.labText || !e.labRect) continue
      const t = e.def.label()
      e.labText.textContent = t
      e.w = t.length * 6.1 + 14
      e.labRect.setAttribute('x', String(-e.w / 2))
      e.labRect.setAttribute('width', String(e.w))
    }
  }

  // ---- measuring
  const M: Record<string, { half: number; halfW: number; bot: number }> = {}
  function measureNodes() {
    for (const id in nodeEls) {
      const n = nodeEls[id]
      n.sub.textContent = NODES[id].sub()
      n.g.setAttribute('aria-label', `${NODES[id].name}, ${n.sub.textContent}`)
      const lw = Math.max(n.lab.getComputedTextLength() || 0, n.sub.getComputedTextLength() || 0)
      M[id] = { half: n.size / 2, halfW: Math.max(n.size / 2, lw / 2 + 4), bot: n.size / 2 + 38 }
    }
  }
  function measureHulls() {
    for (const id in hullEls) {
      const h = hullEls[id]
      h.sub.textContent = h.def.sub()
      h.lw = h.lab.getComputedTextLength() || 0
      h.sw = h.sub.textContent ? h.sub.getComputedTextLength() || 0 : 0
    }
  }
  const chipW = (h: HullEl) => h.lw + (h.sw ? h.sw + 8 : 0) + 18

  // ---- geometry: lines leave below a part's name (never through it) and enter at the tile's edge
  function ports(a: string, pa: Pt, b: string, pb: Pt) {
    const dx = pb[0] - pa[0], dy = pb[1] - pa[1]
    if (Math.abs(dy) > Math.abs(dx) * 0.9) {
      if (dy > 0) return { v: true, A: [pa[0], pa[1] + M[a].bot + 4] as Pt, B: [pb[0], pb[1] - M[b].half - 2] as Pt }
      return { v: true, A: [pa[0], pa[1] - M[a].half - 2] as Pt, B: [pb[0], pb[1] + M[b].bot + 4] as Pt }
    }
    const sx = Math.sign(dx) || 1
    return { v: false, A: [pa[0] + sx * M[a].half, pa[1]] as Pt, B: [pb[0] - sx * M[b].half, pb[1]] as Pt }
  }
  function segD(a: string, pa: Pt, b: string, pb: Pt) {
    const { v, A, B } = ports(a, pa, b, pb)
    const f = (n: number) => n.toFixed(1)
    if (v) { const c = (B[1] - A[1]) * 0.5; return `M ${f(A[0])} ${f(A[1])} C ${f(A[0])} ${f(A[1] + c)} ${f(B[0])} ${f(B[1] - c)} ${f(B[0])} ${f(B[1])}` }
    const c = (B[0] - A[0]) * 0.5
    return `M ${f(A[0])} ${f(A[1])} C ${f(A[0] + c)} ${f(A[1])} ${f(B[0] - c)} ${f(B[1])} ${f(B[0])} ${f(B[1])}`
  }
  const box = (id: string, p: Pt): Box => ({ x0: p[0] - M[id].halfW, y0: p[1] - M[id].half, x1: p[0] + M[id].halfW, y1: p[1] + M[id].bot })
  const union = (bs: Box[]): Box => bs.reduce((u, b) => ({ x0: Math.min(u.x0, b.x0), y0: Math.min(u.y0, b.y0), x1: Math.max(u.x1, b.x1), y1: Math.max(u.y1, b.y1) }), { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 })
  const pad = (b: Box, s: number, t: number, bt: number): Box => ({ x0: b.x0 - s, y0: b.y0 - t, x1: b.x1 + s, y1: b.y1 + bt })
  const spreadX = (ids: string[], lo: number, hi: number, y: number, n: Record<string, Pt>) => ids.forEach((id, i) => { n[id] = [ids.length === 1 ? (lo + hi) / 2 : lo + ((hi - lo) * i) / (ids.length - 1), y] })

  interface Layout { W: number; H: number; n: Record<string, Pt>; h: Record<string, [number, number, number, number]> }
  const GH = 14 // gap between the Docker host border and what sits at its edge (inside, Squid)
  function computeLayout(): Layout {
    const n: Record<string, Pt> = {}
    let W: number
    let tallIns: [number, number] | null = null
    if (mode === 'wide') {
      W = 1000
      const c1 = ['adguard', 'caddy', 'gateway'].filter(vis), c2 = ['tazrim', 'updater'].filter(vis), c3 = ['squid'].filter(vis)
      const inner: string[][] = []
      if (c1.length) inner.push(c1)
      inner.push(c2)
      if (c3.length) inner.push(c3)
      const X0 = 95, X4 = 905, Z = [300, 460], zm = 380
      inner.forEach((col, ci) => {
        const x = X0 + ((X4 - X0) * (ci + 1)) / (inner.length + 1)
        const zone = col.filter((id) => INSIDE.includes(id))
        zone.forEach((id, i) => { n[id] = [x, zone.length === 1 ? zm : Z[0] + ((Z[1] - Z[0]) * i) / (zone.length - 1)] })
        if (col.includes('adguard')) n.adguard = [x, zone.length ? Z[0] - 165 : zm]
        if (col.includes('squid')) n.squid = [x, zm]
      })
      const ys = Object.values(n).map((p) => p[1])
      const mid = (Math.min(...ys) + Math.max(...ys)) / 2
      n.phone = [X0, mid - 105]; n.mac = [X0, mid + 105]
      const net = NETN.filter(vis)
      net.forEach((id, i) => { n[id] = [X4, mid + (i - (net.length - 1) / 2) * (net.length === 3 ? 160 : 190)] })
    } else {
      W = 420
      const ag = vis('adguard')
      // inside runs from AdGuard's right (or the host's left) to the host's right, GH in from the host border
      const ix0 = ag ? 70 + M.adguard.halfW + 16 : 10 + GH, ix1 = W - 10 - GH
      const colL = ['caddy', 'tazrim'], colR = ['gateway', 'updater']
      const th = (ids: string[]) => Math.max(27, ...ids.filter(vis).map((id) => M[id].half))
      const need = (ids: string[], t: number) => Math.max(0, ...ids.filter(vis).map((id) => M[id].halfW - t + 10))
      const tL = th(colL), tR = th(colR), G = Math.max(16, need(colL, tL), need(colR, tR))
      const Z = [ix0 + G + tL, ix1 - G - tR], zm = (Z[0] + Z[1]) / 2
      tallIns = [ix0, ix1]
      const r0 = 0
      n.phone = [115, r0]; n.mac = [305, r0]
      let c = r0 + 27 + 38 + 14 + (S.https ? (S.gateway === 'backup' ? 116 : 92) : 62) + 28 // LAN bottom, gap for link labels (three of them with HTTPS), host top pad
      if (S.iso) c += 26 + 12
      const row1 = ['caddy', 'gateway'].filter(vis)
      if (row1.length || ag) {
        const y = c + 27
        spreadX(row1, Z[0], Z[1], y, n)
        if (ag) n.adguard = [70, y]
        c = y + 27 + 38 + 30
      }
      const row2 = ['tazrim', 'updater'].filter(vis)
      const y2 = c + 36
      spreadX(row2, Z[0], Z[1], y2, n)
      c = y2 + 36 + 38
      if (S.iso) { c += 12 + 52; const ys = c + 27; n.squid = [zm, ys]; c = ys + 27 + 38 }
      c += 14 + 62 + 28 + 27
      const net = NETN.filter(vis)
      spreadX(net, net.length === 3 ? 80 : 120, net.length === 3 ? 340 : 300, c, n)
    }

    const B = (ids: string[]) => ids.filter(vis).map((id) => box(id, n[id]))
    // equal side gaps measured from the outermost tiles; the gap grows only as far as a name needs
    const sides = (ids: string[], base: number, rect: Box | null): [number, number] => {
      const v = ids.filter(vis)
      let tl = rect ? rect.x0 : 1e9, tr = rect ? rect.x1 : -1e9
      for (const id of v) { tl = Math.min(tl, n[id][0] - M[id].half); tr = Math.max(tr, n[id][0] + M[id].half) }
      let g = base
      for (const id of v) g = Math.max(g, tl - (n[id][0] - M[id].halfW) + 10, n[id][0] + M[id].halfW - tr + 10)
      return [tl - g, tr + g]
    }
    const ins = pad(union(B(INSIDE)), 16, 26, 12)
    if (S.iso) {
      if (tallIns) [ins.x0, ins.x1] = tallIns
      else [ins.x0, ins.x1] = sides(INSIDE, 16, null)
      // wide enough for its name chip before the host is fitted around it
      const need = chipW(hullEls.inside) + 32, w = ins.x1 - ins.x0
      if (w < need) { ins.x0 -= (need - w) / 2; ins.x1 += (need - w) / 2 }
    }
    const hostInner = S.iso ? [...B(HOSTN), ins] : B(HOSTN)
    const H: Record<string, Box> = { lan: pad(union(B(LANN)), 18, 28, 14), host: pad(union(hostInner), 18, S.iso ? 40 : 28, 14), net: pad(union(B(NETN)), 18, 28, 14), inside: ins }
    if (mode === 'wide') {
      // host: inside on the left, Squid on the right, the same GH gap on both sides
      const outside = HOSTN.filter((id) => !(S.iso && INSIDE.includes(id)))
      ;[H.host.x0, H.host.x1] = sides(outside, S.iso ? GH : 18, S.iso ? ins : null)
      const y0 = Math.min(H.lan.y0, H.host.y0, H.net.y0), y1 = Math.max(H.lan.y1, H.host.y1, H.net.y1)
      for (const k of ['lan', 'host', 'net']) { H[k].y0 = y0; H[k].y1 = y1 }
      if (S.iso) H.inside.y1 = H.host.y1 - GH
    } else {
      for (const k of ['lan', 'host', 'net']) { H[k].x0 = 10; H[k].x1 = W - 10 }
    }
    // an area is never narrower than its name chip (+16 each side), so the chip stays on the border
    for (const k in H) {
      const need = chipW(hullEls[k]) + 32, w = H[k].x1 - H[k].x0
      if (w < need) { const g = (need - w) / 2; H[k].x0 -= g; H[k].x1 += g }
    }
    // shift so the top chip sits 24 units below the top edge
    const top = Math.min(H.lan.y0, H.host.y0, H.net.y0), dy = 24 - top
    for (const id in n) n[id][1] += dy
    for (const k in H) { H[k].y0 += dy; H[k].y1 += dy }
    const h: Layout['h'] = {}
    for (const k in H) h[k] = [H[k].x0, H[k].y0, H[k].x1 - H[k].x0, H[k].y1 - H[k].y0]
    return { W, H: Math.max(H.lan.y1, H.host.y1, H.net.y1) + 18, n, h }
  }

  // link labels: slide each one along its line until it touches no part, name, area chip or other label
  function placeLabels(L: Layout) {
    const obs: Box[] = []
    for (const id in NODES) if (vis(id)) obs.push(pad(box(id, L.n[id]), 2, 2, 0))
    for (const k in hullEls) {
      const he = hullEls[k]
      if (!he.def.on()) continue
      const r = L.h[k]
      const cx0 = r[0] + r[2] / 2 - chipW(he) / 2
      obs.push({ x0: cx0, y0: r[1] - 12, x1: cx0 + chipW(he), y1: r[1] + 12 })
    }
    const T = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82, 0.12, 0.88]
    const area = (a: Box, b: Box) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0))
    for (const id in edgeEls) {
      const e = edgeEls[id], d = e.def
      if (!e.lab || !edgeOn(d)) continue
      mp.setAttribute('d', segD(d.a, L.n[d.a], d.b, L.n[d.b]))
      const len = mp.getTotalLength()
      if (!(len > 0)) continue
      // first free spot; if none is free, the spot that overlaps least
      let best: { t: number; r: Box; cost: number } | null = null
      for (const t of T) {
        const p = mp.getPointAtLength(len * t)
        const r = { x0: p.x - e.w / 2 - 3, y0: p.y - 11, x1: p.x + e.w / 2 + 3, y1: p.y + 11 }
        const cost = obs.reduce((s, o) => s + area(o, r), 0)
        if (!best || cost < best.cost) best = { t, r, cost }
        if (cost === 0) break
      }
      if (best) { e.lt = best.t; obs.push(best.r) }
    }
  }

  // ---- card: hover with a mouse; tap to pin on touch. It never sits on the part it describes.
  function openTip(id: string, by: 'hover' | 'pin' | 'key') {
    focus = id; how = by
    for (const k in nodeEls) nodeEls[k].g.classList.toggle('sel', k === id && by !== 'hover')
    const d = NODES[id]
    tip.textContent = ''
    const h3 = html('h3', '', tip)
    h3.append(d.name)
    const st = html('span', '', h3)
    st.textContent = d.svc ? (id === 'gateway' && S.gateway === 'backup' ? 'running · backup' : 'running') : ''
    const dl = html('dl', '', tip)
    for (const [k, v] of d.tip()) {
      html('dt', '', dl).textContent = k
      html('dd', '', dl).textContent = v
    }
    placeTip(id)
    tip.classList.add('show')
    dimPackets(); kick()
  }
  function closeTip() {
    focus = null; how = null
    for (const k in nodeEls) nodeEls[k].g.classList.remove('sel')
    tip.classList.remove('show')
    dimPackets(); kick()
  }
  function placeTip(id: string) {
    if (!LAY) return
    const k = svgB.clientWidth / LAY.W, p = nodeEls[id].cur, m = M[id]
    const b = { x0: (p.x - m.halfW) * k, y0: (p.y - m.half) * k, x1: (p.x + m.halfW) * k, y1: (p.y + m.bot) * k }
    const W = stage.clientWidth, H = stage.clientHeight, tw = tip.offsetWidth, th = tip.offsetHeight, g = 10, e = 6
    const cy = (y: number) => Math.max(e, Math.min(y, H - th - e)), cx = (x: number) => Math.max(e, Math.min(x, W - tw - e))
    let x: number, y: number
    if (b.x1 + g + tw <= W - e) { x = b.x1 + g; y = cy(b.y0 - 4) }
    else if (b.x0 - g - tw >= e) { x = b.x0 - g - tw; y = cy(b.y0 - 4) }
    else if (b.y1 + g + th <= H - e) { x = cx((b.x0 + b.x1) / 2 - tw / 2); y = b.y1 + g }
    else if (b.y0 - g - th >= e) { x = cx((b.x0 + b.x1) / 2 - tw / 2); y = b.y0 - g - th }
    else { x = cx((b.x0 + b.x1) / 2 - tw / 2); y = (b.y0 + b.y1) / 2 < H / 2 ? H - th - e : e }
    tip.style.left = x.toFixed(1) + 'px'; tip.style.top = y.toFixed(1) + 'px'
  }
  const onStageClick = (ev: Event) => { if (!(ev.target as Element).closest('.node')) closeTip() }
  const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape') closeTip() }
  stage.addEventListener('click', onStageClick)
  document.addEventListener('keydown', onKey)

  // ---- packets: HTML dots animated with the Web Animations API on transform/opacity only.
  interface Packet { w: HTMLElement; def: RouteDef; timers: ReturnType<typeof setTimeout>[]; anim: Animation }
  let packets: Packet[] = []
  const ioc = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2)
  const oc = (u: number) => 1 - Math.pow(1 - u, 3)
  function spawn(def: RouteDef) {
    if (!LAY) return
    const ids = def.r, frames: { t: number; x: number; y: number; s: number; o: number }[] = [], arrivals: { at: number; id: string }[] = []
    const SR = 90, PAUSE = 0.3 // samples per second; time a packet spends "inside" a part before it hops on
    let t = 0
    for (let i = 1; i < ids.length; i++) {
      const a = ids[i - 1], b = ids[i], last = i === ids.length - 1
      mp.setAttribute('d', segD(a, LAY.n[a], b, LAY.n[b]))
      const len = mp.getTotalLength()
      if (!(len > 0)) return
      const dur = Math.max(0.75, Math.min(1.8, len / 140))
      if (i > 1) t += PAUSE
      const N = Math.max(12, Math.round(dur * SR))
      const keep = last && def.block
      for (let j = 0; j <= N; j++) {
        const u = j / N, p = mp.getPointAtLength(len * ioc(u))
        const s = u < 0.16 ? 0.3 + 0.7 * oc(u / 0.16) : !keep && u > 0.86 ? 1 - 0.6 * ((u - 0.86) / 0.14) : 1
        const o = u < 0.07 ? u / 0.07 : !keep && u > 0.93 ? (1 - u) / 0.07 : 1
        frames.push({ t: t + u * dur, x: p.x, y: p.y, s, o })
      }
      t += dur
      arrivals.push({ at: t, id: b })
      if (keep) { // knocked back off Squid
        const BK = 0.5, NB = Math.round(BK * SR)
        for (let j = 1; j <= NB; j++) {
          const u = j / NB, p = mp.getPointAtLength(Math.max(0, len - 26 * oc(u)))
          frames.push({ t: t + u * BK, x: p.x, y: p.y, s: 1 - 0.4 * u, o: 1 - u })
        }
        t += BK
      }
    }
    const total = t
    const kf: Keyframe[] = frames.map((f) => ({ offset: f.t / total, transform: `translate(${f.x.toFixed(2)}px, ${f.y.toFixed(2)}px) scale(${f.s.toFixed(3)})`, opacity: +f.o.toFixed(3) }))
    kf[0].offset = 0; kf[kf.length - 1].offset = 1
    const w = html('div', 'pkw')
    const dot = html('i', 'pk pk-' + def.k)
    const rad = def.size || 3.4
    Object.assign(dot.style, { width: rad * 2 + 'px', height: rad * 2 + 'px', marginLeft: -rad + 'px', marginTop: -rad + 'px' })
    w.appendChild(dot); pkIn.appendChild(w)
    // easing is the 'linear' keyword with sampled keyframes, never the CSS linear() function (Safari runs that on the main thread)
    const anim = dot.animate(kf, { duration: total * 1000, easing: 'linear', fill: 'both' })
    const p: Packet = { w, def, timers: [], anim }
    arrivals.forEach((ar, i) => {
      p.timers.push(later(() => {
        bump(ar.id)
        if (i === arrivals.length - 1 && def.block && LAY) { const q = LAY.n.squid; if (q) burst(q[0], q[1]) }
      }, ar.at * 1000))
    })
    anim.onfinish = () => { w.remove(); packets = packets.filter((x) => x !== p) }
    packets.push(p)
    dimPackets(p)
  }
  function dimPackets(only?: Packet) {
    for (const p of only ? [only] : packets) p.w.style.opacity = !focus || p.def.r.includes(focus) ? '1' : '0.15'
  }
  function dropPackets() {
    for (const p of packets) {
      p.timers.forEach(clearTimeout)
      p.w.style.opacity = '0'
      later(() => { p.anim.cancel(); p.w.remove() }, 200)
    }
    packets = []
  }
  function bump(id: string) { if (!reduce.matches && nodeEls[id]) { nodeEls[id].bt = 0; kick() } }

  // spawn clock: only while the layout is still, the tab is visible and motion is allowed
  let moving = true, lastTick = performance.now()
  const routeState = ROUTES.map((def) => ({ def, acc: Math.random() * def.every }))
  const clock = setInterval(() => {
    const t = performance.now(), dt = Math.min(0.5, (t - lastTick) / 1000)
    lastTick = t
    if (reduce.matches || document.hidden || moving) return
    for (const r of routeState) {
      if (!routeOn(r.def)) continue
      r.acc += dt
      if (r.acc >= r.def.every) { r.acc = 0; spawn(r.def) }
    }
  }, 100)

  interface Burst { c: SVGElement; tx: SVGElement; y: number; t: number }
  let bursts: Burst[] = []
  let running = false, last = 0, raf = 0

  // ---- state
  let LAY: Layout | null = null
  let vbH = 580
  const setVB = () => {
    if (!LAY) return
    const v = `0 0 ${LAY.W} ${vbH.toFixed(1)}`
    svgB.setAttribute('viewBox', v); svgT.setAttribute('viewBox', v)
  }
  function relayout(snap: boolean) {
    measureNodes(); measureHulls(); setLabels()
    LAY = computeLayout()
    placeLabels(LAY)
    for (const id in nodeEls) {
      const n = nodeEls[id], p = LAY.n[id]
      const on = vis(id)
      n.g.classList.toggle('gone', !on)
      n.g.setAttribute('tabindex', on ? '0' : '-1')
      n.g.setAttribute('aria-hidden', on ? 'false' : 'true')
      if (on && (snap || n.cur.a < 0.05)) { n.cur.x = p[0]; n.cur.y = p[1] }
    }
    for (const id in hullEls) {
      const h = hullEls[id], r = LAY.h[id]
      if (snap || (h.def.on() && h.cur.a < 0.05)) Object.assign(h.cur, { x: r[0], y: r[1], w: r[2], h: r[3] })
    }
    if (snap) vbH = LAY.H
    setVB()
    dropPackets()
    moving = true; kick()
  }
  function apply() {
    relayout(false)
    if (focus && !vis(focus)) closeTip(); else if (focus && how) openTip(focus, how)
  }
  function pickMode(force: boolean) {
    const m: Mode = stage.clientWidth < 640 ? 'tall' : 'wide'
    if (m !== mode || force) { mode = m; relayout(true) }
    if (LAY) pkIn.style.transform = `scale(${(svgB.clientWidth / LAY.W).toFixed(5)})`
    if (focus) placeTip(focus)
  }
  const ro = new ResizeObserver(() => { if (!dead) pickMode(false) })
  ro.observe(stage)
  pickMode(true)
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (!dead) relayout(true) }, () => {})

  // ---- tween loop: runs only while parts move, fade or bump, then sleeps
  function kick() { if (!running && !dead) { running = true; last = performance.now(); raf = requestAnimationFrame(frame) } }
  const ease = (cur: number, target: number, dt: number, k: number) => cur + (target - cur) * (1 - Math.exp(-dt * k))
  // one failed redraw must never stop the loop
  function frame(t: number) {
    let again = true
    try { again = step(t) } catch (err) { console.error(err) }
    if (again && !dead) raf = requestAnimationFrame(frame); else running = false
  }
  function step(t: number): boolean {
    if (!LAY) return false
    const dt = Math.min(0.05, (t - last) / 1000); last = t
    const K = reduce.matches ? 1e6 : 6.5
    const L = LAY
    let shift = false, busy = false

    const ph = vbH; vbH = ease(vbH, L.H, dt, K)
    if (Math.abs(vbH - L.H) > 0.3) shift = true; else vbH = L.H
    if (ph !== vbH) setVB()

    for (const id in nodeEls) {
      const n = nodeEls[id], on = vis(id) ? 1 : 0, p: Pt = on ? L.n[id] : [n.cur.x, n.cur.y]
      n.cur.x = ease(n.cur.x, p[0], dt, K); n.cur.y = ease(n.cur.y, p[1], dt, K); n.cur.a = ease(n.cur.a, on, dt, K * 1.2)
      const f = id === 'gateway' && S.gateway === 'backup' ? 0.55 : 1 // the backup door is dimmed
      n.f = ease(n.f, f, dt, K)
      if (Math.abs(n.f - f) > 0.01) shift = true; else n.f = f
      if (Math.abs(n.cur.x - p[0]) > 0.2 || Math.abs(n.cur.y - p[1]) > 0.2 || Math.abs(n.cur.a - on) > 0.01) shift = true
      let pop = 0
      if (n.bt < 1) { n.bt = Math.min(1, n.bt + dt / 0.34); pop = Math.sin(n.bt * Math.PI) * (1 - n.bt * 0.4); busy = true }
      const a = n.cur.a, sc = (0.82 + 0.18 * a) * (1 + 0.07 * pop)
      const dim = focus && focus !== id && !EDGES.some((e) => edgeEls[e.id].a > 0.5 && ((e.a === focus && e.b === id) || (e.b === focus && e.a === id)))
      n.g.setAttribute('transform', `translate(${n.cur.x.toFixed(1)} ${n.cur.y.toFixed(1)})`)
      n.body.setAttribute('transform', `scale(${sc.toFixed(3)})`)
      n.g.style.opacity = (a * n.f * (dim ? 0.3 : 1)).toFixed(3)
    }

    for (const id in hullEls) {
      const h = hullEls[id], on = h.def.on(), c = h.cur
      let [tx, ty, tw, th] = L.h[id]
      if (!on) { const z = L.n.tazrim; tx = z[0] - 46; ty = z[1] - 46; tw = 92; th = 92 }
      c.x = ease(c.x, tx, dt, K * 0.85); c.y = ease(c.y, ty, dt, K * 0.85); c.w = ease(c.w, tw, dt, K * 0.85); c.h = ease(c.h, th, dt, K * 0.85); c.a = ease(c.a, on ? 1 : 0, dt, K)
      if (Math.abs(c.x - tx) + Math.abs(c.y - ty) + Math.abs(c.w - tw) + Math.abs(c.h - th) > 0.5 || Math.abs(c.a - (on ? 1 : 0)) > 0.01) shift = true
      h.rect.setAttribute('x', c.x.toFixed(1)); h.rect.setAttribute('y', c.y.toFixed(1))
      h.rect.setAttribute('width', Math.max(0, c.w).toFixed(1)); h.rect.setAttribute('height', Math.max(0, c.h).toFixed(1))
      const cx = c.x + c.w / 2 - chipW(h) / 2 // title chip centred on the top border
      h.chip.setAttribute('x', cx.toFixed(1)); h.chip.setAttribute('y', (c.y - 10).toFixed(1)); h.chip.setAttribute('width', chipW(h).toFixed(1))
      h.lab.setAttribute('x', (cx + 9).toFixed(1)); h.lab.setAttribute('y', (c.y + 4).toFixed(1))
      h.sub.setAttribute('x', (cx + 9 + h.lw + 8).toFixed(1)); h.sub.setAttribute('y', (c.y + 4).toFixed(1))
      h.rect.style.opacity = h.g.style.opacity = c.a.toFixed(3)
    }

    for (const id in edgeEls) {
      const e = edgeEls[id], d = e.def, on = edgeOn(d) ? 1 : 0
      e.a = ease(e.a, on, dt, on ? K * 0.9 : K * 1.6)
      if (Math.abs(e.a - on) > 0.01) shift = true
      const touches = !focus || d.a === focus || d.b === focus
      const op = e.a * (touches ? 1 : 0.15)
      const A = nodeEls[d.a].cur, Bn = nodeEls[d.b].cur
      e.path.setAttribute('d', segD(d.a, [A.x, A.y], d.b, [Bn.x, Bn.y]))
      e.path.style.opacity = op.toFixed(3)
      if (e.lab) {
        if (op > 0.02) {
          const len = e.path.getTotalLength()
          if (len > 0) { const m = e.path.getPointAtLength(len * e.lt); e.lab.setAttribute('transform', `translate(${m.x.toFixed(1)} ${m.y.toFixed(1)})`) }
        }
        e.lab.style.opacity = op.toFixed(3)
      }
    }

    bursts = bursts.filter((b) => {
      b.t += dt / 0.9
      if (b.t >= 1) { b.c.remove(); b.tx.remove(); return false }
      const e = 1 - Math.pow(1 - b.t, 3)
      b.c.setAttribute('r', (10 + 22 * e).toFixed(1)); b.c.style.opacity = (1 - b.t).toFixed(3)
      b.tx.setAttribute('y', (b.y - 38 - 14 * e).toFixed(1)); b.tx.style.opacity = (b.t < 0.2 ? b.t * 5 : 1 - (b.t - 0.2) / 0.8).toFixed(3)
      return true
    })
    if (bursts.length) busy = true

    if (focus) placeTip(focus)
    moving = shift
    return shift || busy
  }
  function burst(x: number, y: number) {
    if (reduce.matches) return
    const c = el('circle', { class: 'burst', cx: x, cy: y, r: 10 }, gFx)
    const tx = el('text', { class: 'b403', x, y: y - 38 }, gLabels)
    tx.textContent = '403'
    bursts.push({ c, tx, y, t: 0 })
    kick()
  }

  return {
    update(next) {
      if (dead || JSON.stringify(next) === JSON.stringify(S)) return
      S = next
      apply()
    },
    destroy() {
      dead = true
      clearInterval(clock)
      cancelAnimationFrame(raf)
      ro.disconnect()
      stage.removeEventListener('click', onStageClick)
      document.removeEventListener('keydown', onKey)
      timeouts.forEach(clearTimeout)
      timeouts.clear()
      for (const p of packets) p.anim.cancel()
      packets = []
      bursts = []
      stage.textContent = ''
    },
  }
}
