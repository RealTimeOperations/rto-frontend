import { supabase } from './supabase'
import { API_BASE } from './apiBase'

export async function apiFetch(
  input: string | URL,
  init: RequestInit = {},
): Promise<Response> {

  if (!API_BASE) {
    throw new Error(
      'Dedicated backend URL is not configured'
    )
  }

  const target = new URL(String(input), API_BASE + '/')
  const configured = new URL(API_BASE)

  if (
    target.origin !== configured.origin ||
    target.username ||
    target.password
  ) {
    throw new Error(
      'Refusing to send credentials to an untrusted backend'
    )
  }

  const basePath = configured.pathname.replace(/\/+$/, '')

  if (
    basePath &&
    target.pathname !== basePath &&
    !target.pathname.startsWith(basePath + '/')
  ) {
    throw new Error('Backend path is outside configured API')
  }

  const { data, error } = await supabase.auth.getSession()

  if (error || !data.session?.access_token) {
    throw new Error('Authentication required. Please sign in.')
  }

  const headers = new Headers(init.headers)

  if (configured.hostname.endsWith('.ngrok-free.dev')) {
    headers.set('ngrok-skip-browser-warning', 'true')
  }

  headers.set(
    'Authorization',
    `Bearer ${data.session.access_token}`,
  )

  return fetch(target.href, {
    ...init,
    headers,
    credentials: 'omit',
    redirect: 'error',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
  })
}