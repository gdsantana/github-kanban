const bytes = (text: string) => new TextEncoder().encode(text)

/**
 * Proves who knows the connection code without sending it: another program that takes the port of the bridge learns
 * nothing that it could use. The dashboard signs each request, and the bridge signs each answer.
 */
export async function sign(code: string, ...parts: string[]) {
  const key = await crypto.subtle.importKey('raw', bytes(code), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  // As JSON, two different lists never become the same text.
  const signature = await crypto.subtle.sign('HMAC', key, bytes(JSON.stringify(parts)))
  return Array.from(new Uint8Array(signature), byte => byte.toString(16).padStart(2, '0')).join('')
}
