const configuredBase = String(
  import.meta.env.VITE_RTO_API_URL ?? ''
).trim()

function validateApiBase(value: string): string {
  if (!value) return ''

  const url = new URL(value)

  const isLoopback = [
    'localhost',
    '127.0.0.1',
    '[::1]',
  ].includes(url.hostname)

  if (
    url.protocol !== 'https:' &&
    !(url.protocol === 'http:' && isLoopback)
  ) {
    throw new Error('Backend requires HTTPS')
  }

  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error('Invalid backend URL configuration')
  }

  return url.href.replace(/\/+$/, '')
}

export const API_BASE = validateApiBase(configuredBase)