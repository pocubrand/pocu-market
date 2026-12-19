import { ORDER_STATUS_TRANSITIONS, type MarketService, type OrderStatus } from '../types/market'

export function formatMoney(minorUnits: number, currency = 'EUR', locale = 'ru-RU') {
  return new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 2 }).format(minorUnits / 100)
}
export function isServiceOrderable(service: MarketService) {
  return service.status === 'published' && service.publishedAt !== null
}
export function canTransitionOrder(from: OrderStatus, to: OrderStatus) {
  return ORDER_STATUS_TRANSITIONS[from].includes(to)
}
export function getOrderProgress(status: OrderStatus) {
  const stages: OrderStatus[] = ['submitted', 'accepted', 'in_progress', 'completed']
  if (status === 'cancelled' || status === 'refunded') return 0
  if (status === 'awaiting_clarification') return 1
  return Math.max(0, stages.indexOf(status))
}
