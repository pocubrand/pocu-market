export type ServiceStatus = 'draft' | 'published' | 'archived'
export type ServiceFieldType = 'text' | 'textarea' | 'number' | 'select' | 'multiselect' | 'checkbox' | 'date' | 'url' | 'file'
export type OrderStatus = 'submitted' | 'awaiting_clarification' | 'accepted' | 'in_progress' | 'completed' | 'cancelled' | 'refunded'

export interface MarketCategory { id: string; slug: string; title: string; description: string; sortOrder: number; isVisible: boolean }
export interface ServiceFieldOption { label: string; value: string }
export interface ServiceField {
  id: string; key: string; label: string; type: ServiceFieldType; required: boolean
  placeholder?: string; helpText?: string; options?: Array<ServiceFieldOption | string>
  maxLength?: number; maxFiles?: number; acceptedMimeTypes?: string[]; validation?: Record<string, number | string | boolean>
}
export interface MarketService {
  id: string; categoryId: string | null; slug: string; title: string; summary: string; description: string
  status: ServiceStatus; priceFromMinor: number | null; currency: string; estimatedDays: number | null
  fields: ServiceField[]; publishedAt: string | null; updatedAt: string; coverPath?: string | null
}
export interface OrderAnswer { fieldKey: string; value: string | string[] | number | boolean | null }
export interface MarketOrder {
  id: string; publicNumber: string; serviceId: string; customerId: string; status: OrderStatus
  answers: OrderAnswer[]; createdAt: string; updatedAt: string
}
export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  submitted: 'Заявка отправлена', awaiting_clarification: 'Нужно уточнение', accepted: 'Принят в работу',
  in_progress: 'В работе', completed: 'Завершён', cancelled: 'Отменён', refunded: 'Возврат выполнен',
}
export const ORDER_STATUS_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  submitted: ['awaiting_clarification', 'accepted', 'cancelled'],
  awaiting_clarification: ['accepted', 'cancelled'], accepted: ['in_progress', 'cancelled'],
  in_progress: ['awaiting_clarification', 'completed', 'cancelled'], completed: ['refunded'], cancelled: [], refunded: [],
}
