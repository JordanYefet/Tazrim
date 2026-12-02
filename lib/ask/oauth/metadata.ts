// lib/ask/oauth/metadata.ts
// The two OAuth discovery documents (RFC 9728 and RFC 8414) for Ask Tazrim (ENG-82).
import { issuer } from '@/lib/ask/gate'
import { signInAddress } from './sign-in-address'

export function protectedResource() {
  return { resource: `${issuer()}/api/mcp`, authorization_servers: [issuer()] }
}

export async function authorizationServer() {
  const base = issuer()
  return {
    issuer: base,
    authorization_endpoint: `${await signInAddress()}/mcp/authorize`,
    token_endpoint: `${base}/api/mcp/oauth/token`,
    registration_endpoint: `${base}/api/mcp/oauth/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
  }
}
