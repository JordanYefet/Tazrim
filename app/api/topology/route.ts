import { NextResponse } from 'next/server'
import { mayUseEgress } from '@/lib/egress/access'
import { logged } from '@/lib/log/route'
import { loadTopology } from '@/lib/topology/server'

export const dynamic = 'force-dynamic'

/** GET: the live topology map's state (non-secret) and, for a viewer who may see network isolation, the proxy's last requests */
async function handleGET(req: Request) {
  return NextResponse.json(await loadTopology(mayUseEgress(req.headers)), { headers: { 'Cache-Control': 'no-store' } })
}

export const GET = logged(handleGET)
