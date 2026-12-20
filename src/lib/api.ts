import type { MarketCategory, MarketOrder, MarketService } from '../types/market'

export interface ApiErrorBody { code?: string; message?: string; details?: unknown }
export class MarketApiError extends Error {
  readonly status: number
  readonly code: string
  readonly details?: unknown
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message)
    this.name = 'MarketApiError'
    this.status = status
    this.code = code
    this.details = details
  }
}

export interface ApiRequestOptions { accessToken?: string; signal?: AbortSignal }
export interface OrderMessage {
  id: string
  senderSubject: string
  body: string
  isInternal: boolean
  isOwn: boolean
  createdAt: string
  editedAt: string | null
}
export interface MarketNotification {
  id: string
  type: string
  title: string
  body: string
  targetPath: string | null
  readAt: string | null
  createdAt: string
}
export interface PocuCoinsEntry {
  id: string
  amount: number
  balanceAfter: number
  type: 'credit' | 'debit' | 'refund' | 'adjustment' | 'reservation_capture' | 'reservation_release'
  sourceProduct: string
  sourceReference: string | null
  description: string | null
  createdAt: string
}
export interface PocuCoinsRule {
  id: string
  ruleKey: string
  name: string
  description: string | null
  amount: number
  isActive: boolean
  startsAt: string | null
  endsAt: string | null
  event: 'order_completed'
  createdAt: string
  updatedAt: string
}
export interface PocuCoinsProductClient {
  id: string
  productKey: string
  name: string
  keyPrefix: string
  isActive: boolean
  createdAt: string
  updatedAt: string
  lastUsedAt: string | null
}
export interface SavePocuCoinsRuleInput {
  ruleKey: string
  name: string
  description: string
  amount: number
  isActive: boolean
  startsAt: string | null
  endsAt: string | null
  event: 'order_completed'
}
export interface PocuCoinsWallet {
  hasAccount: boolean
  balance: number
  lifetimeEarned: number
  lifetimeSpent: number
  status: 'active' | 'frozen' | 'closed' | 'not_created'
  currencyCode: string
  entries: PocuCoinsEntry[]
}
export interface PublicCatalogResponse { categories: MarketCategory[]; services: MarketService[] }
export type OrderAnswerValue = string | string[] | number | boolean | null
export interface CreateOrderInput {
  serviceId: string
  answers: Array<{ fieldKey: string; value: OrderAnswerValue }>
  customerNote?: string
  idempotencyKey?: string
}
export interface CreateOrderResponse { order: { id: string; publicNumber: string; status: ApiOrder['status']; createdAt: string; replayed: boolean } }
type ApiOrder = Omit<MarketOrder, 'status'> & { status: 'pending' | 'accepted' | 'in_progress' | 'waiting_for_customer' | 'completed' | 'cancelled' | 'refunded' }
export interface AdminOverview {
  customers: number
  orders: number
  activeOrders: number
  completedOrders: number
  services: number
  publishedServices: number
  recentOrders: Array<{ id: string; orderNumber: number; status: string; priceMinor: number; currency: string; createdAt: string; customerName: string; serviceTitle: string }>
}
export interface AdminOrder {
  id: string
  orderNumber: number
  status: string
  paymentStatus: string
  priceMinor: number
  currency: string
  customerNote: string | null
  createdAt: string
  updatedAt: string
  customer: { displayName: string | null; username: string | null; email: string | null }
  service: { title: string; slug: string | null }
}

export interface AdminCatalogCategory {
  id: string
  slug: string
  title: string
  description: string
  iconKey: string | null
  sortOrder: number
  isVisible: boolean
}
export interface AdminServiceField {
  id?: string
  key: string
  label: string
  type: 'text' | 'textarea' | 'number' | 'select' | 'multiselect' | 'checkbox' | 'date' | 'url' | 'file'
  required: boolean
  helpText?: string | null
  options: Array<string | { label: string; value: string }>
  validation: Record<string, unknown>
  sortOrder: number
  isActive: boolean
}
export interface AdminCatalogService {
  id: string
  categoryId: string | null
  slug: string
  title: string
  summary: string
  description: string
  status: 'draft' | 'published' | 'paused' | 'archived'
  pricingType: 'fixed' | 'starting_at' | 'quote' | 'free'
  priceMinor: number | null
  currency: string
  sortOrder: number
  estimatedDeliveryHours: number | null
  publishedAt: string | null
  updatedAt: string
  fields: AdminServiceField[]
  coverPath?: string | null
}
export interface AdminCategoryInput {
  slug: string
  title: string
  description: string
  iconKey: string
  sortOrder: number
  isVisible: boolean
}
export interface AdminCatalogResponse { categories: AdminCatalogCategory[]; services: AdminCatalogService[] }
export interface AdminServiceInput {
  categoryId: string | null
  slug: string
  title: string
  summary: string
  description: string
  status: AdminCatalogService['status']
  pricingType: AdminCatalogService['pricingType']
  priceMinor: number | null
  currency: string
  sortOrder: number
  estimatedDeliveryHours: number | null
  fields: AdminServiceField[]
  coverPath?: string | null
}

export interface AdminCustomer {
  id: string
  pocuSubject: string
  displayName: string | null
  username: string | null
  email: string | null
  createdAt: string
  lastSeenAt: string | null
  orderCount: number
  lastOrderAt: string | null
  coinsBalance: number
}
export interface AdminAuditEntry {
  id: number
  actorSubject: string | null
  action: string
  entityType: string
  entityId: string | null
  metadata: Record<string, unknown>
  createdAt: string
}
export interface AdminAnalytics {
  ordersByStatus: Array<{ status: string; count: number }>
  topServices: Array<{ title: string; orders: number }>
  monthlyOrders: Array<{ month: string; orders: number }>
}

function getApiBaseUrl() {
  const value = import.meta.env.VITE_MARKET_API_URL?.trim() || 'https://tpkirrvhojtukzldalvj.supabase.co/functions/v1/market-api'
  return value.replace(/\/$/, '')
}

async function request<T>(path: string, options: ApiRequestOptions & RequestInit = {}): Promise<T> {
  const { accessToken, ...init } = options
  const headers = new Headers(init.headers)
  headers.set('Accept', 'application/json')
  if (init.body) headers.set('Content-Type', 'application/json')
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`)

  let response: Response
  try {
    response = await fetch(`${getApiBaseUrl()}${path}`, { ...init, headers })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    throw new MarketApiError(0, 'NETWORK_ERROR', 'Не удалось связаться с сервером Pocu Market.')
  }
  if (!response.ok) {
    let body: ApiErrorBody = {}
    try { body = await response.json() as ApiErrorBody } catch { /* response may not contain JSON */ }
    throw new MarketApiError(response.status, body.code ?? 'REQUEST_FAILED', body.message ?? 'Запрос не выполнен.', body.details)
  }
  if (response.status === 204) return undefined as T
  return await response.json() as T
}

function mapOrderStatus(status: ApiOrder['status']): MarketOrder['status'] {
  if (status === 'pending') return 'submitted'
  if (status === 'waiting_for_customer') return 'awaiting_clarification'
  return status
}

export const marketApi = {
  getPublicCatalog(options: ApiRequestOptions = {}) {
    return request<PublicCatalogResponse>('/v1/catalog', { ...options, method: 'GET' })
  },
  createOrder(input: CreateOrderInput, options: ApiRequestOptions) {
    if (!options.accessToken) throw new MarketApiError(401, 'AUTH_REQUIRED', 'Для оформления заказа необходимо войти через Pocu ID.')
    const { idempotencyKey, ...payload } = input
    const key = idempotencyKey ?? crypto.randomUUID()
    return request<CreateOrderResponse>('/v1/orders', {
      ...options, method: 'POST', headers: { 'Idempotency-Key': key }, body: JSON.stringify(payload),
    })
  },
  getAdminAccess(accessToken: string) {
    if (!accessToken) throw new MarketApiError(401, 'AUTH_REQUIRED', 'Войдите через Pocu ID.')
    return request<{ isAdmin: boolean }>('/v1/me/admin-access', { accessToken, method: 'GET' })
  },
  getAdminOverview(accessToken: string) {
    return request<AdminOverview>('/v1/admin/overview', { accessToken, method: 'GET' })
  },
  getAdminOrders(accessToken: string, limit = 50, offset = 0) {
    return request<{ orders: AdminOrder[]; limit: number; offset: number }>(`/v1/admin/orders?limit=${limit}&offset=${offset}`, { accessToken, method: 'GET' })
  },
  saveAdminCategory(categoryId: string | null, category: AdminCategoryInput, accessToken: string) {
    return request<{ category: { id: string; slug: string; title: string; isVisible: boolean } }>('/v1/admin/categories', {
      accessToken, method: 'POST', body: JSON.stringify({ categoryId, category }),
    })
  },
  getAdminCatalog(accessToken: string) {
    return request<AdminCatalogResponse>('/v1/admin/catalog', { accessToken, method: 'GET' })
  },
  saveAdminService(serviceId: string | null, service: AdminServiceInput, accessToken: string) {
    return request<{ service: { id: string; slug: string; title: string; status: string; fieldCount: number } }>('/v1/admin/services', {
      accessToken, method: 'POST', body: JSON.stringify({ serviceId, service }),
    })
  },
  uploadAdminServiceCover(serviceId: string, file: File, accessToken: string) {
    const form = new FormData()
    form.set('file', file)
    return fetch(getApiBaseUrl() + '/v1/admin/services/' + serviceId + '/cover', {
      method: 'POST', headers: { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' }, body: form,
    }).then(async response => {
      const body = await response.json()
      if (!response.ok) throw new MarketApiError(response.status, body.code ?? 'UPLOAD_FAILED', body.message ?? '?? ??????? ????????? ???????.')
      return body as { coverPath: string; coverUrl: string }
    })
  },
  getAdminCustomers(accessToken: string, limit = 50, offset = 0) {
    return request<{ customers: AdminCustomer[]; limit: number; offset: number }>('/v1/admin/customers?limit=' + limit + '&offset=' + offset, { accessToken, method: 'GET' })
  },
  getAdminCoinsClients(accessToken: string) {
    return request<{ clients: PocuCoinsProductClient[] }>('/v1/admin/coins/clients', { accessToken, method: 'GET' })
  },
  createAdminCoinsClient(productKey: string, name: string, accessToken: string) {
    return request<{ client: Pick<PocuCoinsProductClient, 'id' | 'productKey' | 'name' | 'keyPrefix' | 'isActive' | 'createdAt'>; apiKey: string }>('/v1/admin/coins/clients', { accessToken, method: 'POST', body: JSON.stringify({ productKey, name }) })
  },
  setAdminCoinsClientStatus(productKey: string, isActive: boolean, accessToken: string) {
    return request<{ client: Pick<PocuCoinsProductClient, 'productKey' | 'name' | 'isActive' | 'updatedAt'> }>('/v1/admin/coins/clients/' + encodeURIComponent(productKey) + '/status', { accessToken, method: 'POST', body: JSON.stringify({ isActive }) })
  },
  rotateAdminCoinsClientKey(productKey: string, accessToken: string) {
    return request<{ client: Pick<PocuCoinsProductClient, 'productKey' | 'name' | 'keyPrefix' | 'isActive' | 'updatedAt'>; apiKey: string }>('/v1/admin/coins/clients/' + encodeURIComponent(productKey) + '/rotate', { accessToken, method: 'POST', body: JSON.stringify({}) })
  },
  getAdminCoinsRules(accessToken: string) {
    return request<{ rules: PocuCoinsRule[] }>('/v1/admin/coins/rules', { accessToken, method: 'GET' })
  },
  saveAdminCoinsRule(rule: SavePocuCoinsRuleInput, accessToken: string) {
    return request<{ rule: PocuCoinsRule }>('/v1/admin/coins/rules', { accessToken, method: 'POST', body: JSON.stringify(rule) })
  },
  getAdminCoinsWallet(subject: string, accessToken: string, signal?: AbortSignal) {
    return request<{ wallet: PocuCoinsWallet }>('/v1/admin/coins/wallet?subject=' + encodeURIComponent(subject), { accessToken, signal, method: 'GET' })
  },
  adjustAdminCoins(subject: string, amount: number, reason: string, accessToken: string, idempotencyKey: string) {
    return request<{ entry: { id: string; amount: number; balanceAfter: number; type: string; createdAt: string; replayed: boolean } }>('/v1/admin/coins/adjust', {
      accessToken, method: 'POST', headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify({ subject, amount, reason }),
    })
  },
  getAdminAudit(accessToken: string, limit = 50, offset = 0) {
    return request<{ entries: AdminAuditEntry[]; limit: number; offset: number }>('/v1/admin/audit?limit=' + limit + '&offset=' + offset, { accessToken, method: 'GET' })
  },
  getAdminAnalytics(accessToken: string) {
    return request<{ analytics: AdminAnalytics }>('/v1/admin/analytics', { accessToken, method: 'GET' })
  },
  updateAdminOrderStatus(orderId: string, status: string, accessToken: string) {
    if (!accessToken) throw new MarketApiError(401, 'AUTH_REQUIRED', 'Authentication required.')
    return request<{ order: { id: string; orderNumber: string; status: string; updatedAt: string; replayed: boolean } }>(`/v1/admin/orders/${orderId}/status`, {
      accessToken, method: 'POST', body: JSON.stringify({ status }),
    })
  },
  getOrderMessages(orderId: string, accessToken: string, isAdmin = false) {
    if (!accessToken) throw new MarketApiError(401, 'AUTH_REQUIRED', 'Войдите через Pocu ID.')
    const scope = isAdmin ? 'admin' : 'me'
    return request<{ messages: OrderMessage[] }>('/v1/' + scope + '/orders/' + orderId + '/messages', { accessToken, method: 'GET' })
  },
  sendOrderMessage(orderId: string, body: string, accessToken: string, isAdmin = false, isInternal = false) {
    if (!accessToken) throw new MarketApiError(401, 'AUTH_REQUIRED', 'Войдите через Pocu ID.')
    const scope = isAdmin ? 'admin' : 'me'
    return request<{ message: OrderMessage }>('/v1/' + scope + '/orders/' + orderId + '/messages', {
      accessToken, method: 'POST', body: JSON.stringify({ body, isInternal }),
    })
  },
  getMyNotifications(options: ApiRequestOptions) {
    if (!options.accessToken) throw new MarketApiError(401, 'AUTH_REQUIRED', 'Войдите через Pocu ID, чтобы посмотреть уведомления.')
    return request<{ notifications: MarketNotification[]; unreadCount: number }>('/v1/me/notifications', { ...options, method: 'GET' })
  },
  markMyNotificationsRead(ids: string[] | null, accessToken: string) {
    if (!accessToken) throw new MarketApiError(401, 'AUTH_REQUIRED', 'Войдите через Pocu ID.')
    return request<{ updated: number }>('/v1/me/notifications/read', { accessToken, method: 'POST', body: JSON.stringify({ ids }) })
  },
  getMyCoins(options: ApiRequestOptions) {
    if (!options.accessToken) throw new MarketApiError(401, 'AUTH_REQUIRED', '\u0412\u043e\u0439\u0434\u0438\u0442\u0435 \u0447\u0435\u0440\u0435\u0437 Pocu ID, \u0447\u0442\u043e\u0431\u044b \u043f\u043e\u0441\u043c\u043e\u0442\u0440\u0435\u0442\u044c \u0431\u0430\u043b\u0430\u043d\u0441 Pocu Coins.')
    return request<{ wallet: PocuCoinsWallet }>('/v1/me/coins', { ...options, method: 'GET' })
  },
  getMyOrders(options: ApiRequestOptions) {
    if (!options.accessToken) throw new MarketApiError(401, 'AUTH_REQUIRED', 'Войдите через Pocu ID, чтобы посмотреть свои заказы.')
    return request<{ orders: ApiOrder[] }>('/v1/me/orders', { ...options, method: 'GET' }).then(result => ({
      orders: result.orders.map(order => ({
        ...order,
        status: mapOrderStatus(order.status),
      })),
    }))
  },
}

export function serviceCoverUrl(path: string | null | undefined) { return path ? 'https://tpkirrvhojtukzldalvj.supabase.co/storage/v1/object/public/market-service-covers/' + path : '' }
