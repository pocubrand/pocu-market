const DEFAULT_OIDC_URL = 'https://tpkirrvhojtukzldalvj.supabase.co/functions/v1/pocu-id-oidc'
const ISSUER = 'https://pocubrand.github.io/pocu-id/'

type PendingAuth = { state: string; nonce: string; verifier: string; redirectUri: string }
export type PocuProfile = { sub: string; email?: string; email_verified?: boolean; preferred_username?: string; name?: string; picture?: string }
export type PocuSession = { accessToken: string; idToken: string; expiresAt: number; profile: PocuProfile }
const PENDING_KEY = 'pocu_market_oidc_pending'
const SESSION_KEY = 'pocu_market_oidc_session'

function config() {
  const clientId = import.meta.env.VITE_POCU_ID_CLIENT_ID?.trim() || (import.meta.env.DEV ? 'pocu-market-prod' : '')
  const redirectUri = import.meta.env.VITE_POCU_ID_REDIRECT_URI?.trim() || (import.meta.env.DEV ? `${window.location.origin}/` : '')
  const oidcUrl = (import.meta.env.VITE_POCU_ID_OIDC_URL?.trim() || DEFAULT_OIDC_URL).replace(/\/$/, '')
  return { clientId, redirectUri, oidcUrl }
}
function randomString(bytes = 32) {
  const data = crypto.getRandomValues(new Uint8Array(bytes))
  return btoa(String.fromCharCode(...data)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_')
}
function base64UrlToBytes(value: string) {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(normalized + '='.repeat((4 - normalized.length % 4) % 4))
  return Uint8Array.from(raw, c => c.charCodeAt(0))
}
function decodePart<T>(value: string): T {
  return JSON.parse(new TextDecoder().decode(base64UrlToBytes(value))) as T
}
async function sha256Base64Url(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return btoa(String.fromCharCode(...new Uint8Array(digest))).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_')
}
async function verifyJwt(token: string, expectedAudience: string, nonce?: string) {
  const parts = token.split('.')
  if (parts.length !== 3) throw new Error('Pocu ID вернул некорректный токен.')
  const header = decodePart<{ alg?: string; kid?: string }>(parts[0])
  const claims = decodePart<{ iss?: string; aud?: string; exp?: number; sub?: string; nonce?: string }>(parts[1])
  if (header.alg !== 'RS256' || !header.kid || claims.iss !== ISSUER || claims.aud !== expectedAudience ||
      typeof claims.exp !== 'number' || claims.exp <= Math.floor(Date.now() / 1000) || !claims.sub) {
    throw new Error('Не удалось подтвердить подлинность ответа Pocu ID.')
  }
  if (nonce && claims.nonce !== nonce) throw new Error('Проверка nonce не пройдена. Повторите вход.')
  const { oidcUrl } = config()
  const response = await fetch(oidcUrl + '/jwks', { headers: { Accept: 'application/json' }, cache: 'no-store' })
  if (!response.ok) throw new Error('Не удалось получить ключ проверки Pocu ID.')
  const jwks = await response.json() as { keys?: JsonWebKey[] }
  const jwk = jwks.keys?.find(key => (key as JsonWebKey & { kid?: string }).kid === header.kid)
  if (!jwk) throw new Error('Ключ подписи Pocu ID не найден.')
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'])
  const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, base64UrlToBytes(parts[2]), new TextEncoder().encode(parts[0] + '.' + parts[1]))
  if (!valid) throw new Error('Подпись токена Pocu ID недействительна.')
  return claims
}
export function getStoredSession(): PocuSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY) || sessionStorage.getItem(SESSION_KEY)
    if (!raw) return null
    const session = JSON.parse(raw) as PocuSession
    if (!session.accessToken || session.expiresAt <= Date.now()) { localStorage.removeItem(SESSION_KEY); sessionStorage.removeItem(SESSION_KEY); return null }
    localStorage.setItem(SESSION_KEY, JSON.stringify(session))
    sessionStorage.removeItem(SESSION_KEY)
    return session
  } catch { localStorage.removeItem(SESSION_KEY); sessionStorage.removeItem(SESSION_KEY); return null }
}
export function logoutPocuId() { localStorage.removeItem(SESSION_KEY); sessionStorage.removeItem(SESSION_KEY) }
export async function beginPocuIdLogin() {
  const { clientId, redirectUri, oidcUrl } = config()
  if (!clientId || !redirectUri) throw new Error('Интеграция Pocu ID ещё не настроена: ожидаются VITE_POCU_ID_CLIENT_ID и VITE_POCU_ID_REDIRECT_URI.')
  const verifier = randomString(48)
  const state = randomString(32)
  const nonce = randomString(32)
  const pending: PendingAuth = { verifier, state, nonce, redirectUri }
  sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending))
  const challenge = await sha256Base64Url(verifier)
  const params = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: 'openid profile email', state, nonce, code_challenge: challenge, code_challenge_method: 'S256' })
  window.location.assign(oidcUrl + '/authorize?' + params.toString())
}
export async function completePocuIdCallback(): Promise<PocuSession | null> {
  const url = new URL(window.location.href)
  const code = url.searchParams.get('code')
  const error = url.searchParams.get('error')
  if (!code && !error) return null
  const pendingRaw = sessionStorage.getItem(PENDING_KEY)
  sessionStorage.removeItem(PENDING_KEY)
  window.history.replaceState({}, document.title, url.pathname + url.hash)
  if (error) throw new Error(error === 'access_denied' ? 'Вход через Pocu ID отменён.' : 'Pocu ID не завершил авторизацию: ' + error)
  if (!pendingRaw || !code) throw new Error('Сессия входа устарела. Начните вход заново.')
  const pending = JSON.parse(pendingRaw) as PendingAuth
  if (url.searchParams.get('state') !== pending.state) throw new Error('Проверка state не пройдена. Начните вход заново.')
  const { clientId, oidcUrl } = config()
  if (!clientId) throw new Error('Не задан идентификатор OAuth-клиента Pocu Market.')
  const body = new URLSearchParams({ grant_type: 'authorization_code', client_id: clientId, code, redirect_uri: pending.redirectUri, code_verifier: pending.verifier })
  const response = await fetch(oidcUrl + '/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body, cache: 'no-store' })
  const tokens = await response.json() as { access_token?: string; id_token?: string; expires_in?: number; error?: string; error_description?: string }
  if (!response.ok || !tokens.access_token || !tokens.id_token) throw new Error(tokens.error_description || tokens.error || 'Не удалось получить токены Pocu ID.')
  const idClaims = await verifyJwt(tokens.id_token, clientId, pending.nonce)
  const accessClaims = await verifyJwt(tokens.access_token, clientId)
  if (accessClaims.sub !== idClaims.sub) throw new Error('Идентификаторы токенов Pocu ID не совпадают.')
  const userResponse = await fetch(oidcUrl + '/userinfo', { headers: { Authorization: 'Bearer ' + tokens.access_token, Accept: 'application/json' }, cache: 'no-store' })
  if (!userResponse.ok) throw new Error('Не удалось загрузить профиль Pocu ID.')
  const profile = await userResponse.json() as PocuProfile
  if (profile.sub !== idClaims.sub) throw new Error('Профиль Pocu ID не прошёл проверку.')
  const session: PocuSession = { accessToken: tokens.access_token, idToken: tokens.id_token, expiresAt: Date.now() + Math.max(60, tokens.expires_in ?? 3600) * 1000, profile }
  localStorage.setItem(SESSION_KEY, JSON.stringify(session))
  return session
}

export function isPocuIdConfigured() {
  const { clientId, redirectUri } = config()
  return Boolean(clientId && redirectUri)
}

export async function restorePocuIdSession(): Promise<PocuSession | null> {
  const stored = getStoredSession()
  if (!stored) return null
  try {
    const { clientId, oidcUrl } = config()
    if (!clientId) throw new Error('OAuth client is not configured')
    const idClaims = await verifyJwt(stored.idToken, clientId)
    const accessClaims = await verifyJwt(stored.accessToken, clientId)
    if (idClaims.sub !== stored.profile.sub || accessClaims.sub !== stored.profile.sub) throw new Error('Session subject mismatch')
    const response = await fetch(oidcUrl + '/userinfo', { headers: { Authorization: 'Bearer ' + stored.accessToken, Accept: 'application/json' }, cache: 'no-store' })
    if (!response.ok) throw new Error('Session is no longer valid')
    const profile = await response.json() as PocuProfile
    if (profile.sub !== stored.profile.sub) throw new Error('Profile subject mismatch')
    const refreshed = { ...stored, profile }
    localStorage.setItem(SESSION_KEY, JSON.stringify(refreshed))
    return refreshed
  } catch {
    logoutPocuId()
    return null
  }
}
