'use client'

import { useEffect, useRef, useState } from 'react'
import type { SquidLine } from '@/lib/egress/types'
import type { TopologyPayload, TopologyState } from '@/lib/topology/state'
import { createTopology, type TopologyEngine } from './topology-engine'
import './topology.css'

const POLL_MS = 5000

const time = (at: number) => new Date(at).toTimeString().slice(0, 8)

function LogRows({ state, log }: { state: TopologyState; log: SquidLine[] | null }) {
  if (!state.iso) return <li><span className="s-off">Isolation is off, so traffic leaves directly and Squid has nothing to log.</span></li>
  if (log === null) return <li><span className="s-off">The proxy&apos;s log is shown only on the computer that runs Tazrim, or when you are signed in.</span></li>
  if (log.length === 0) return <li><span className="s-off">No requests through Squid yet.</span></li>
  return (
    <>
      {log.map(l => {
        const denied = l.status.includes('DENIED') || l.status.endsWith('/403')
        const cls = denied ? 's-deny' : l.who === 'updater' ? 's-upd' : 's-ok'
        return (
          <li key={`${l.at}-${l.host}-${l.who}-${l.port ?? ''}`}>
            <span className="t" suppressHydrationWarning>{time(l.at)}</span>
            <span className={cls}>{l.status}</span>
            <span className="h">{l.host}</span>
            <span className="t who">{l.who === 'app' ? 'tazrim' : l.who}</span>
          </li>
        )
      })}
    </>
  )
}

/** The live architecture map (ENG-144): what runs in this install and where traffic may go. English, left to right. */
export function TopologyMap({ initial }: { initial: TopologyPayload }) {
  const stageRef = useRef<HTMLDivElement>(null)
  const engine = useRef<TopologyEngine | null>(null)
  const [data, setData] = useState<TopologyPayload>(initial)

  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    engine.current = createTopology(stage, initial.state)
    return () => {
      engine.current?.destroy()
      engine.current = null
    }
    // the engine is created once; later state goes through update()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    engine.current?.update(data.state)
  }, [data.state])

  // Poll every few seconds while the tab is visible
  useEffect(() => {
    let ctl: AbortController | null = null
    const poll = async () => {
      if (document.hidden) return
      ctl?.abort()
      ctl = new AbortController()
      try {
        const res = await fetch('/api/topology', { cache: 'no-store', signal: ctl.signal })
        if (!res.ok) return
        const next = (await res.json()) as TopologyPayload
        setData(prev => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next))
      } catch {
        // offline or aborted: keep what is drawn
      }
    }
    const timer = setInterval(poll, POLL_MS)
    const onVisible = () => { if (!document.hidden) void poll() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
      ctl?.abort()
    }
  }, [])

  return (
    <div className="topo surface overflow-hidden rounded-2xl">
      <div className="t-head">
        <span className="t-live"><i aria-hidden="true" />live · docker, squid log, settings</span>
      </div>
      <div className="t-stage" ref={stageRef} />
      <div className="t-foot">
        <div>
          <h3>Squid access log</h3>
          <ol className="t-log" aria-label="Recent requests through Squid"><LogRows state={data.state} log={data.log} /></ol>
        </div>
        <div className="t-legend">
          <h3>Traffic</h3>
          <ul>
            <li><i style={{ borderColor: 'var(--t-accent)' }} />To the app</li>
            <li><i style={{ borderColor: 'var(--t-ok)' }} />Tazrim&apos;s allow-list · banks</li>
            <li><i style={{ borderColor: 'var(--t-upd)' }} />Updater&apos;s allow-list · GitHub</li>
            <li><i style={{ borderColor: 'var(--t-warn)' }} />Unfiltered or plain http</li>
            <li><i style={{ borderColor: 'var(--t-deny)', borderTopStyle: 'dotted' }} />Denied by Squid</li>
          </ul>
        </div>
      </div>
    </div>
  )
}
