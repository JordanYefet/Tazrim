/** The init of a JSON POST to the approve flow: the routes answer 415 without the header */
export function jsonPost(body: unknown): RequestInit {
  return { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
}
