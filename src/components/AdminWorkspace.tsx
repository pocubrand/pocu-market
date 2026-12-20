import { useEffect, useState } from 'react'
import { marketApi, serviceCoverUrl, type AdminAnalytics, type AdminAuditEntry, type AdminCatalogResponse, type AdminCatalogService, type AdminCategoryInput, type AdminCustomer, type AdminOrder, type AdminOverview, type AdminServiceField, type AdminServiceInput, MarketApiError } from '../lib/api'
import type { PocuSession } from '../lib/pocuId'
import OrderConversation from './OrderConversation'
import AdminCoinsWorkspace from './AdminCoinsWorkspace'
import AdminCoinsRulesWorkspace from './AdminCoinsRulesWorkspace'
import AdminCoinsClientsWorkspace from './AdminCoinsClientsWorkspace'
import Icon, { type IconName } from './Icon'

type Tab = 'overview' | 'orders' | 'catalog' | 'customers' | 'coins' | 'coinRules' | 'coinClients' | 'analytics' | 'audit'
const tabs: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'overview', label: 'Обзор', icon: 'home' },
  { id: 'orders', label: 'Заказы', icon: 'orders' },
  { id: 'catalog', label: 'Услуги и каталог', icon: 'grid' },
  { id: 'customers', label: 'Клиенты', icon: 'user' },
  { id: 'coins', label: 'Pocu Coins', icon: 'coins' },
  { id: 'coinRules', label: 'Бонусные правила', icon: 'sparkles' },
  { id: 'coinClients', label: 'API-интеграции', icon: 'file' },
  { id: 'analytics', label: 'Аналитика', icon: 'chart' },
  { id: 'audit', label: 'Журнал действий', icon: 'clock' },
]
const money = (minor: number, currency: string) => new Intl.NumberFormat('ru-RU', { style: 'currency', currency: currency.trim() || 'EUR' }).format(minor / 100)
const date = (value: string) => new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
const statusLabel: Record<string, string> = {
  submitted: 'Новая', awaiting_clarification: 'Нужно уточнение', accepted: 'Принята',
  in_progress: 'В работе', completed: 'Завершена', cancelled: 'Отменена', refunded: 'Возврат',
  pending: 'Новая', waiting_for_customer: 'Нужно уточнение',
}
const nextStatuses: Record<string, string[]> = {
  pending: ['accepted', 'waiting_for_customer', 'cancelled'],
  waiting_for_customer: ['accepted', 'cancelled'],
  accepted: ['in_progress', 'waiting_for_customer', 'cancelled'],
  in_progress: ['waiting_for_customer', 'completed', 'cancelled'],
}
const coins = (value: number) => new Intl.NumberFormat('ru-RU').format(value)
const serviceStatusLabel: Record<string, string> = { draft: 'Черновик', published: 'Опубликована', paused: 'Приостановлена', archived: 'В архиве' }
const fieldTypes: AdminServiceField['type'][] = ['text','textarea','number','select','multiselect','checkbox','date','url','file']

export default function AdminWorkspace({ onHome, session }: { onHome: () => void; session: PocuSession }) {
  const [active, setActive] = useState<Tab>('overview')
  const [overview, setOverview] = useState<AdminOverview | null>(null)
  const [orders, setOrders] = useState<AdminOrder[]>([])
  const [customers, setCustomers] = useState<AdminCustomer[]>([])
  const [audit, setAudit] = useState<AdminAuditEntry[]>([])
  const [analytics, setAnalytics] = useState<AdminAnalytics | null>(null)
  const [catalog, setCatalog] = useState<AdminCatalogResponse | null>(null)
  const [serviceForm, setServiceForm] = useState<AdminServiceInput | null>(null)
  const [categoryForm, setCategoryForm] = useState<AdminCategoryInput | null>(null)
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null)
  const [savingCategory, setSavingCategory] = useState(false)
  const [editingServiceId, setEditingServiceId] = useState<string | null>(null)
  const [savingService, setSavingService] = useState(false)
  const [coverFile, setCoverFile] = useState<File | null>(null)
  const [catalogError, setCatalogError] = useState('')
  const [catalogSuccess, setCatalogSuccess] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null)
  const [actionError, setActionError] = useState('')
  const [conversationOrderId, setConversationOrderId] = useState<string | null>(null)
  const [orderQuery, setOrderQuery] = useState('')
  const [customerQuery, setCustomerQuery] = useState('')

  const normalizedOrderQuery = orderQuery.trim().toLocaleLowerCase('ru-RU')
  const filteredOrders = normalizedOrderQuery ? orders.filter(order => [order.orderNumber, order.service.title, order.customer.displayName, order.customer.username, order.customer.email, statusLabel[order.status] || order.status].some(value => String(value ?? '').toLocaleLowerCase('ru-RU').includes(normalizedOrderQuery))) : orders
  const normalizedCustomerQuery = customerQuery.trim().toLocaleLowerCase('ru-RU')
  const filteredCustomers = normalizedCustomerQuery ? customers.filter(customer => [customer.displayName, customer.username, customer.email].some(value => String(value ?? '').toLocaleLowerCase('ru-RU').includes(normalizedCustomerQuery))) : customers

  useEffect(() => {
    let alive = true
    Promise.all([
      marketApi.getAdminOverview(session.accessToken),
      marketApi.getAdminOrders(session.accessToken, 50, 0),
      marketApi.getAdminCustomers(session.accessToken, 50, 0),
      marketApi.getAdminAudit(session.accessToken, 50, 0),
      marketApi.getAdminAnalytics(session.accessToken),
      marketApi.getAdminCatalog(session.accessToken),
    ]).then(([summary, orderResult, customerResult, auditResult, analyticsResult, catalogResult]) => {
      if (!alive) return
      setOverview(summary)
      setOrders(orderResult.orders)
      setCustomers(customerResult.customers)
      setAudit(auditResult.entries)
      setAnalytics(analyticsResult.analytics)
      setCatalog(catalogResult)
    }).catch(cause => {
      if (!alive) return
      setError(cause instanceof MarketApiError ? cause.message : 'Не удалось загрузить административные данные.')
    }).finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [session.accessToken, refresh])

  const changeOrderStatus = async (orderId: string, status: string) => {
    setUpdatingOrderId(orderId)
    setActionError('')
    try {
      const result = await marketApi.updateAdminOrderStatus(orderId, status, session.accessToken)
      setOrders(current => current.map(order => order.id === orderId ? { ...order, status: result.order.status, updatedAt: result.order.updatedAt } : order))
      setOverview(current => current ? { ...current, recentOrders: current.recentOrders.map(order => order.id === orderId ? { ...order, status: result.order.status } : order) } : current)
      setRefresh(value => value + 1)
    } catch (cause) {
      setActionError(cause instanceof MarketApiError ? cause.message : 'Не удалось обновить статус заказа.')
    } finally {
      setUpdatingOrderId(null)
    }
  }

  const startNewService = () => {
    setCategoryForm(null)
    setEditingServiceId(null)
    setCoverFile(null)
    setCatalogError('')
    setCatalogSuccess('')
    setServiceForm({
      categoryId: null, slug: '', title: '', summary: '', description: '',
      status: 'draft', pricingType: 'fixed', priceMinor: 0, currency: 'EUR',
      sortOrder: (catalog?.services.length ?? 0) * 10, estimatedDeliveryHours: null, fields: [], coverPath: null,
    })
  }

  const startEditService = (service: AdminCatalogService) => {
    setCategoryForm(null)
    setEditingServiceId(service.id)
    setCoverFile(null)
    setCatalogError('')
    setCatalogSuccess('')
    setServiceForm({
      categoryId: service.categoryId, slug: service.slug, title: service.title,
      summary: service.summary, description: service.description, status: service.status,
      pricingType: service.pricingType, priceMinor: service.priceMinor, currency: service.currency,
      sortOrder: service.sortOrder, estimatedDeliveryHours: service.estimatedDeliveryHours, coverPath: service.coverPath ?? null,
      fields: service.fields.map(field => ({ ...field, options: field.options ?? [], validation: field.validation ?? {}, isActive: field.isActive ?? true })),
    })
  }

  const startNewCategory = () => {
    setServiceForm(null)
    setEditingCategoryId(null)
    setCatalogError('')
    setCatalogSuccess('')
    setCategoryForm({ slug: '', title: '', description: '', iconKey: '', sortOrder: (catalog?.categories.length ?? 0) * 10, isVisible: true })
  }
  const startEditCategory = (category: NonNullable<AdminCatalogResponse['categories']>[number]) => {
    setServiceForm(null)
    setEditingCategoryId(category.id)
    setCatalogError('')
    setCatalogSuccess('')
    setCategoryForm({ slug: category.slug, title: category.title, description: category.description, iconKey: category.iconKey ?? '', sortOrder: category.sortOrder, isVisible: category.isVisible })
  }
  const updateCategoryForm = (patch: Partial<AdminCategoryInput>) => setCategoryForm(current => current ? { ...current, ...patch } : current)
  const saveCategory = async () => {
    if (!categoryForm) return
    if (!categoryForm.title.trim()) {
      setCatalogError('Укажите название категории.')
      return
    }
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(categoryForm.slug)) {
      setCatalogError('Slug категории должен содержать только латинские буквы, цифры и дефисы.')
      return
    }
    setSavingCategory(true)
    setCatalogError('')
    setCatalogSuccess('')
    try {
      await marketApi.saveAdminCategory(editingCategoryId, categoryForm, session.accessToken)
      setCategoryForm(null)
      setEditingCategoryId(null)
      setCatalogSuccess('\u041a\u0430\u0442\u0435\u0433\u043e\u0440\u0438\u044f \u0441\u043e\u0445\u0440\u0430\u043d\u0435\u043d\u0430.')
      setRefresh(value => value + 1)
    } catch (cause) {
      setCatalogError(cause instanceof MarketApiError ? cause.message : '\u041d\u0435 \u0443\u0434\u0430\u043b\u043e\u0441\u044c \u0441\u043e\u0445\u0440\u0430\u043d\u0438\u0442\u044c \u043a\u0430\u0442\u0435\u0433\u043e\u0440\u0438\u044e.')
    } finally {
      setSavingCategory(false)
    }
  }

  const updateServiceForm = (patch: Partial<AdminServiceInput>) => setServiceForm(current => current ? { ...current, ...patch } : current)
  const updateServiceField = (index: number, patch: Partial<AdminServiceField>) => setServiceForm(current => current ? {
    ...current, fields: current.fields.map((field, i) => i === index ? { ...field, ...patch } : field),
  } : current)

  const addServiceField = () => setServiceForm(current => current ? {
    ...current,
    fields: [...current.fields, {
      key: 'field_' + (current.fields.length + 1), label: '', type: 'text',
      required: false, options: [], validation: {}, sortOrder: current.fields.length, isActive: true,
    }],
  } : current)

  const removeServiceField = (index: number) => setServiceForm(current => current ? {
    ...current, fields: current.fields.filter((_, i) => i !== index).map((field, i) => ({ ...field, sortOrder: i })),
  } : current)

  const saveService = async () => {
    if (!serviceForm) return
    if (!serviceForm.title.trim()) {
      setCatalogError('Укажите название услуги.')
      return
    }
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(serviceForm.slug)) {
      setCatalogError('Slug услуги должен содержать только латинские буквы, цифры и дефисы.')
      return
    }
    if (!/^[A-Z]{3}$/.test(serviceForm.currency.trim())) {
      setCatalogError('Укажите трёхбуквенный код валюты, например EUR или RUB.')
      return
    }
    if (serviceForm.pricingType !== 'quote' && serviceForm.pricingType !== 'free' && (serviceForm.priceMinor === null || !Number.isSafeInteger(serviceForm.priceMinor) || serviceForm.priceMinor < 0)) {
      setCatalogError('Цена должна быть целым неотрицательным числом в минорных единицах.')
      return
    }
    if (!Number.isSafeInteger(serviceForm.sortOrder) || serviceForm.sortOrder < 0 || (serviceForm.estimatedDeliveryHours !== null && (!Number.isSafeInteger(serviceForm.estimatedDeliveryHours) || serviceForm.estimatedDeliveryHours < 0))) {
      setCatalogError('Порядок сортировки и срок выполнения должны быть целыми неотрицательными числами.')
      return
    }
    const fieldKeys = serviceForm.fields.map(field => field.key.trim())
    if (serviceForm.fields.some((field, index) => !/^[a-z][a-z0-9_]*$/.test(field.key.trim()) || !field.label.trim() || fieldKeys.indexOf(fieldKeys[index]) !== index)) {
      setCatalogError('Проверьте поля формы: у каждого должно быть название и уникальный ключ латиницей (например, project_link).')
      return
    }
    const invalidOptionsField = serviceForm.fields.find(field => ['select', 'multiselect'].includes(field.type) && (!field.options.length || new Set(field.options.map(option => (typeof option === 'string' ? option : option.value).trim().toLocaleLowerCase('ru-RU')).filter(Boolean)).size !== field.options.length))
    if (invalidOptionsField) {
      setCatalogError('Для каждого списка добавьте непустые и неповторяющиеся варианты.')
      return
    }
    setSavingService(true)
    setCatalogError('')
    setCatalogSuccess('')
    try {
      const saved = await marketApi.saveAdminService(editingServiceId, serviceForm, session.accessToken)
      if (coverFile) await marketApi.uploadAdminServiceCover(saved.service.id, coverFile, session.accessToken)
      setCoverFile(null)
      setServiceForm(null)
      setEditingServiceId(null)
      setCatalogSuccess('Услуга сохранена.')
      setRefresh(value => value + 1)
    } catch (cause) {
      setCatalogError(cause instanceof MarketApiError ? cause.message : 'Не удалось сохранить услугу.')
    } finally {
      setSavingService(false)
    }
  }

  const renderOrders = (items: AdminOrder[]) => items.length ? (
    <div className="admin-orders-list">{items.map(order => (
      <div className="admin-order-conversation-wrap" key={order.id}><article className="admin-order-row">
        <div className="admin-order-main"><strong>№ {order.orderNumber}</strong><span>{order.service.title}</span><small>{order.customer.displayName || order.customer.username || order.customer.email || 'Клиент'}</small></div>
        <div className="admin-order-meta"><span className={`order-status status-${order.status}`}>{statusLabel[order.status] || order.status}</span><strong>{money(order.priceMinor, order.currency)}</strong><small>{date(order.createdAt)}</small>{nextStatuses[order.status]?.length ? <select className="admin-order-status-select" aria-label="Изменить статус заказа" value="" disabled={updatingOrderId === order.id} onChange={event => { if (event.target.value) void changeOrderStatus(order.id, event.target.value) }}><option value="">{updatingOrderId === order.id ? 'Сохраняем…' : 'Изменить статус'}</option>{nextStatuses[order.status].map(status => <option key={status} value={status}>{statusLabel[status]}</option>)}</select> : null}</div>
      </article><button className="subtle-action conversation-toggle" onClick={() => setConversationOrderId(current => current === order.id ? null : order.id)}>{conversationOrderId === order.id ? '\u0421\u043a\u0440\u044b\u0442\u044c \u043f\u0435\u0440\u0435\u043f\u0438\u0441\u043a\u0443 ' : '\u041f\u0435\u0440\u0435\u043f\u0438\u0441\u043a\u0430 \u0438 \u0444\u0430\u0439\u043b\u044b '}</button>{conversationOrderId === order.id && <OrderConversation orderId={order.id} accessToken={session.accessToken} isAdmin />} </div>
    ))}</div>
  ) : <div className="catalog-empty"><div className="empty-symbol"><Icon name="check" size={24} /></div><strong>Заказов пока нет</strong><span>Когда появятся первые заявки, они отобразятся здесь.</span></div>

  const renderCustomers = (items: AdminCustomer[]) => items.length ? (
    <div className="admin-data-list">{items.map(customer => (
      <article className="admin-data-row" key={customer.id}>
        <div><strong>{customer.displayName || customer.username || customer.email || 'Клиент'}</strong><small>{customer.email || customer.username || 'Нет контактных данных'}</small><small>На платформе с {date(customer.createdAt)}</small></div>
        <div className="admin-data-meta"><strong>{customer.orderCount} заказов</strong><span>{coins(customer.coinsBalance)} Pocu Coins</span><small>{customer.lastSeenAt ? 'Был(а): ' + date(customer.lastSeenAt) : 'Активность не зафиксирована'}</small></div>
      </article>
    ))}</div>
  ) : <div className="catalog-empty"><strong>Клиентов пока нет</strong><span>Профили появятся после первого входа через Pocu ID.</span></div>

  const renderAudit = (items: AdminAuditEntry[]) => items.length ? (
    <div className="admin-data-list">{items.map(entry => (
      <article className="admin-data-row" key={entry.id}>
        <div><strong>{entry.action}</strong><small>{entry.entityType}{entry.entityId ? ' · ' + entry.entityId : ''}</small><small>Инициатор: {entry.actorSubject ? entry.actorSubject.slice(0, 10) : 'Система'}</small></div>
        <div className="admin-data-meta"><small>{date(entry.createdAt)}</small></div>
      </article>
    ))}</div>
  ) : <div className="catalog-empty"><strong>Записей пока нет</strong><span>Административные действия будут появляться здесь автоматически.</span></div>

  const renderCatalog = () => {
    if (!catalog) return <div className="catalog-empty"><strong>Каталог недоступен</strong></div>
    if (categoryForm) return (
      <div className="workspace-detail">
        <div className="workspace-title-row"><div><span className="section-kicker">CATALOG / CATEGORY</span><h2>{editingCategoryId ? '\u0420\u0435\u0434\u0430\u043a\u0442\u0438\u0440\u043e\u0432\u0430\u043d\u0438\u0435 \u043a\u0430\u0442\u0435\u0433\u043e\u0440\u0438\u0438' : '\u041d\u043e\u0432\u0430\u044f \u043a\u0430\u0442\u0435\u0433\u043e\u0440\u0438\u044f'}</h2><p>{'\u041a\u0430\u0442\u0435\u0433\u043e\u0440\u0438\u0438 \u0433\u0440\u0443\u043f\u043f\u0438\u0440\u0443\u044e\u0442 \u043e\u043f\u0443\u0431\u043b\u0438\u043a\u043e\u0432\u0430\u043d\u043d\u044b\u0435 \u0443\u0441\u043b\u0443\u0433\u0438 \u0432 \u043a\u0430\u0442\u0430\u043b\u043e\u0433\u0435.'}</p></div><button className="workspace-back" onClick={() => setCategoryForm(null)}>{' \u041a \u0441\u043f\u0438\u0441\u043a\u0443'}</button></div>
        {catalogError && <div className="admin-access-warning" role="alert"><span><Icon name="shield" size={17} /></span><div><strong>{'\u041d\u0435 \u0443\u0434\u0430\u043b\u043e\u0441\u044c \u0441\u043e\u0445\u0440\u0430\u043d\u0438\u0442\u044c \u043a\u0430\u0442\u0435\u0433\u043e\u0440\u0438\u044e'}</strong><p>{catalogError}</p></div></div>}
        <div className="service-editor-grid">
          <div className="order-form-field"><label>{'\u041d\u0430\u0437\u0432\u0430\u043d\u0438\u0435'}</label><input value={categoryForm.title} maxLength={80} onChange={event => updateCategoryForm({ title: event.target.value })} /></div>
          <div className="order-form-field"><label>Slug</label><input value={categoryForm.slug} maxLength={64} onChange={event => updateCategoryForm({ slug: event.target.value.toLowerCase().replace(/\s+/g,'-') })} placeholder="design" /></div>
          <div className="order-form-field"><label>{'\u0418\u043a\u043e\u043d\u043a\u0430 (\u043a\u043b\u044e\u0447)'}</label><input value={categoryForm.iconKey} maxLength={40} onChange={event => updateCategoryForm({ iconKey: event.target.value })} placeholder="sparkles" /></div>
          <div className="order-form-field"><label>{'\u041f\u043e\u0440\u044f\u0434\u043e\u043a \u0441\u043e\u0440\u0442\u0438\u0440\u043e\u0432\u043a\u0438'}</label><input type="number" step={1} value={categoryForm.sortOrder} onChange={event => updateCategoryForm({ sortOrder: Number(event.target.value) })} /></div>
        </div>
        <div className="order-form-field"><label>{'\u041e\u043f\u0438\u0441\u0430\u043d\u0438\u0435'}</label><textarea rows={3} maxLength={500} value={categoryForm.description} onChange={event => updateCategoryForm({ description: event.target.value })} /></div>
        <label className="checkbox-field"><input type="checkbox" checked={categoryForm.isVisible} onChange={event => updateCategoryForm({ isVisible: event.target.checked })} />{'\u041f\u043e\u043a\u0430\u0437\u044b\u0432\u0430\u0442\u044c \u043a\u0430\u0442\u0435\u0433\u043e\u0440\u0438\u044e \u0432 \u043a\u0430\u0442\u0430\u043b\u043e\u0433\u0435'}</label>
        <div className="workspace-heading-actions"><button className="workspace-back" onClick={() => setCategoryForm(null)}>{'\u041e\u0442\u043c\u0435\u043d\u0430'}</button><button className="primary-button" disabled={savingCategory} onClick={() => void saveCategory()}>{savingCategory ? '\u0421\u043e\u0445\u0440\u0430\u043d\u044f\u0435\u043c\u2026' : '\u0421\u043e\u0445\u0440\u0430\u043d\u0438\u0442\u044c \u043a\u0430\u0442\u0435\u0433\u043e\u0440\u0438\u044e'}</button></div>
      </div>
    )
    if (serviceForm) return (
      <div className="workspace-detail">
        <div className="workspace-title-row"><div><span className="section-kicker">CATALOG / EDITOR</span><h2>{editingServiceId ? 'Редактирование услуги' : 'Новая услуга'}</h2><p>Сначала сохраните услугу как черновик. Публикация сразу откроет её клиентам.</p></div><button className="workspace-back" onClick={() => setServiceForm(null)}><Icon name="arrow-left" size={15} /> К списку</button></div>
        {catalogError && <div className="admin-access-warning" role="alert"><span><Icon name="shield" size={17} /></span><div><strong>Не удалось сохранить услугу</strong><p>{catalogError}</p></div></div>}
        <div className="service-editor-grid">
          <div className="order-form-field"><label>Название</label><input value={serviceForm.title} maxLength={120} onChange={event => updateServiceForm({ title: event.target.value })} /></div>
          <div className="order-form-field"><label>Slug</label><input value={serviceForm.slug} maxLength={120} onChange={event => updateServiceForm({ slug: event.target.value.toLowerCase().replace(/\s+/g, '-') })} placeholder="my-service" /></div>
          <div className="order-form-field"><label>Категория</label><select value={serviceForm.categoryId ?? ''} onChange={event => updateServiceForm({ categoryId: event.target.value || null })}><option value="">Без категории</option>{catalog.categories.filter(category => category.isVisible).map(category => <option key={category.id} value={category.id}>{category.title}</option>)}</select></div>
          <div className="order-form-field"><label>Статус</label><select value={serviceForm.status} onChange={event => updateServiceForm({ status: event.target.value as AdminServiceInput['status'] })}>{Object.entries(serviceStatusLabel).map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></div>
          <div className="order-form-field"><label>Тип цены</label><select value={serviceForm.pricingType} onChange={event => updateServiceForm({ pricingType: event.target.value as AdminServiceInput['pricingType'], priceMinor: event.target.value === 'free' ? 0 : event.target.value === 'quote' ? null : serviceForm.priceMinor ?? 0 })}><option value="fixed">Фиксированная</option><option value="starting_at">От указанной суммы</option><option value="quote">По запросу</option><option value="free">Бесплатно</option></select></div>
          {serviceForm.pricingType !== 'quote' && serviceForm.pricingType !== 'free' && <div className="order-form-field"><label>Цена (в минорных единицах)</label><input type="number" min={0} step={1} value={serviceForm.priceMinor ?? ''} onChange={event => updateServiceForm({ priceMinor: event.target.value === '' ? null : Number(event.target.value) })} /></div>}
          <div className="order-form-field"><label>Валюта</label><input value={serviceForm.currency} maxLength={3} onChange={event => updateServiceForm({ currency: event.target.value.toUpperCase() })} /></div>
          <div className="order-form-field"><label>Срок выполнения (часы)</label><input type="number" min={0} step={1} value={serviceForm.estimatedDeliveryHours ?? ''} onChange={event => updateServiceForm({ estimatedDeliveryHours: event.target.value === '' ? null : Number(event.target.value) })} /></div>
          <div className="order-form-field"><label>Порядок сортировки</label><input type="number" step={1} value={serviceForm.sortOrder} onChange={event => updateServiceForm({ sortOrder: Number(event.target.value) })} /></div>
        </div>
        <div className="order-form-field"><label>Краткое описание</label><input value={serviceForm.summary} maxLength={240} onChange={event => updateServiceForm({ summary: event.target.value })} /></div>
        <div className="order-form-field"><label>Полное описание</label><textarea rows={5} value={serviceForm.description} maxLength={10000} onChange={event => updateServiceForm({ description: event.target.value })} /></div>
        <div className="order-form-field service-cover-editor"><label>Обложка услуги (1:1)</label>{serviceForm.coverPath && <img className="service-cover-preview" src={serviceCoverUrl(serviceForm.coverPath)} alt="Текущая обложка" />}<input type="file" accept="image/jpeg,image/png,image/webp,image/avif" onChange={event => { const file=event.target.files?.[0] ?? null; if(file) { const image=new Image(); const url=URL.createObjectURL(file); image.onload=()=>{ URL.revokeObjectURL(url); if(Math.abs(image.naturalWidth-image.naturalHeight)>2) { setCatalogError('Изображение должно быть квадратным (1:1).'); setCoverFile(null); } else if(file.size>5*1024*1024) { setCatalogError('Максимальный размер обложки — 5 МБ.'); setCoverFile(null); } else { setCatalogError(''); setCoverFile(file); } }; image.src=url; } }} /><small className="form-field-help">JPG, PNG, WebP или AVIF · до 5 МБ · строго 1:1. Загрузится при сохранении услуги.</small>{coverFile && <span className="form-field-help">Выбрано: {coverFile.name}</span>}</div><div className="service-fields-editor"><div className="workspace-title-row"><div><h3>Поля формы заказа</h3><p>Настройте, какие данные клиент должен отправить вместе с заявкой.</p></div><button type="button" className="workspace-back" onClick={addServiceField}>＋ Добавить поле</button></div>
          {serviceForm.fields.length ? serviceForm.fields.map((field,index) => <article className="service-field-editor" key={index}>
            <div className="service-field-editor-head"><strong>Поле {index + 1}</strong><button type="button" className="subtle-action" onClick={() => removeServiceField(index)}>Удалить</button></div>
            <div className="service-editor-grid">
              <div className="order-form-field"><label>Ключ</label><input value={field.key} onChange={event => updateServiceField(index,{key:event.target.value.toLowerCase().replace(/\s+/g,'_')})} /></div>
              <div className="order-form-field"><label>Название поля</label><input value={field.label} onChange={event => updateServiceField(index,{label:event.target.value})} /></div>
              <div className="order-form-field"><label>Тип поля</label><select value={field.type} onChange={event => updateServiceField(index,{type:event.target.value as AdminServiceField['type'],options:['select','multiselect'].includes(event.target.value) ? field.options.length ? field.options : ['option_1'] : []})}>{fieldTypes.map(type => <option key={type} value={type}>{type === 'file' ? '\u0421\u0441\u044b\u043b\u043a\u0430 \u043d\u0430 \u043e\u0431\u043b\u0430\u0447\u043d\u044b\u0439 \u0444\u0430\u0439\u043b' : type}</option>)}</select></div>
              <div className="order-form-field"><label>Подсказка</label><input value={field.helpText ?? ''} maxLength={500} onChange={event => updateServiceField(index,{helpText:event.target.value})} /></div>
            </div>
            {['select','multiselect'].includes(field.type) && <div className="order-form-field"><label>Варианты (через запятую)</label><input value={field.options.map(option => typeof option === 'string' ? option : option.value).join(', ')} onChange={event => updateServiceField(index,{options:event.target.value.split(',').map(value=>value.trim()).filter(Boolean)})} /></div>}
            <label className="checkbox-field"><input type="checkbox" checked={field.required} onChange={event => updateServiceField(index,{required:event.target.checked})} />Обязательное поле</label><label className="checkbox-field"><input type="checkbox" checked={field.isActive} onChange={event => updateServiceField(index,{isActive:event.target.checked})} />Активное поле</label>
          </article>) : <div className="catalog-empty"><strong>Дополнительных полей нет</strong><span>Клиент сможет отправить заявку без заполнения дополнительных параметров.</span></div>}
        </div>
        <div className="workspace-heading-actions"><button className="workspace-back" onClick={() => setServiceForm(null)}>Отмена</button><button className="primary-button" disabled={savingService} onClick={() => void saveService()}>{savingService ? 'Сохраняем…' : 'Сохранить услугу'}</button></div>
      </div>
    )
    return <div className="workspace-detail">
      <div className="workspace-title-row"><div><span className="section-kicker">CATALOG / SERVICES</span><h2>Управление каталогом</h2><p>{catalog.services.length} услуг · {catalog.categories.length} категорий</p></div><button className="primary-button" onClick={startNewService}>＋ Новая услуга</button></div>
      {catalogSuccess && <div className="workspace-notice"><span><Icon name="check" size={17} /></span><div><strong>{catalogSuccess}</strong></div></div>}
      {catalogError && <div className="admin-access-warning" role="alert"><span><Icon name="shield" size={17} /></span><div><strong>Ошибка каталога</strong><p>{catalogError}</p></div></div>}
      <div className="workspace-title-row catalog-subheading"><div><span className="section-kicker">CATALOG / GROUPS</span><h3>{'\u041a\u0430\u0442\u0435\u0433\u043e\u0440\u0438\u0438'}</h3></div><button className="workspace-back" onClick={startNewCategory}>{'\u002b \u041d\u043e\u0432\u0430\u044f \u043a\u0430\u0442\u0435\u0433\u043e\u0440\u0438\u044f'}</button></div>
      {catalog.categories.length ? <div className="admin-orders-list">{catalog.categories.map(category => <article className="admin-order-row" key={category.id}><div className="admin-order-main"><strong>{category.title}</strong><span>{category.slug}</span><small>{category.isVisible ? '\u041f\u043e\u043a\u0430\u0437\u044b\u0432\u0430\u0435\u0442\u0441\u044f \u0432 \u043a\u0430\u0442\u0430\u043b\u043e\u0433\u0435' : '\u0421\u043a\u0440\u044b\u0442\u0430'}</small></div><div className="admin-order-meta"><button className="workspace-back" onClick={() => startEditCategory(category)}>{'\u0420\u0435\u0434\u0430\u043a\u0442\u0438\u0440\u043e\u0432\u0430\u0442\u044c'}</button></div></article>)}</div> : <div className="catalog-empty"><strong>{'\u041a\u0430\u0442\u0435\u0433\u043e\u0440\u0438\u0439 \u043f\u043e\u043a\u0430 \u043d\u0435\u0442'}</strong><span>{'\u0421\u043e\u0437\u0434\u0430\u0439\u0442\u0435 \u043a\u0430\u0442\u0435\u0433\u043e\u0440\u0438\u044e, \u0447\u0442\u043e\u0431\u044b \u0441\u0433\u0440\u0443\u043f\u043f\u0438\u0440\u043e\u0432\u0430\u0442\u044c \u0443\u0441\u043b\u0443\u0433\u0438.'}</span></div>}
      <div className="workspace-title-row catalog-subheading"><div><span className="section-kicker">CATALOG / SERVICES</span><h3>{'\u0423\u0441\u043b\u0443\u0433\u0438'}</h3></div><button className="primary-button" onClick={startNewService}>{'\u002b \u041d\u043e\u0432\u0430\u044f \u0443\u0441\u043b\u0443\u0433\u0430'}</button></div>
      {catalog.services.length ? <div className="admin-orders-list">{catalog.services.map(service => <article className="admin-order-row" key={service.id}><div className="admin-order-main"><strong>{service.title}</strong><span>{service.slug}</span><small>{service.fields.length} полей формы · {serviceStatusLabel[service.status]}</small></div><div className="admin-order-meta"><strong>{service.pricingType === 'quote' ? 'По запросу' : service.pricingType === 'free' ? 'Бесплатно' : service.priceMinor === null ? 'Цена не задана' : money(service.priceMinor,service.currency)}</strong><button className="workspace-back" onClick={() => startEditService(service)}>Редактировать</button></div></article>)}</div> : <div className="catalog-empty"><strong>Услуг пока нет</strong><span>Создайте первую услугу как черновик, затем проверьте форму и опубликуйте её.</span></div>}
    </div>
  }

  return (
    <section className="workspace-view admin-workspace">
      <div className="workspace-heading">
        <div><span className="section-kicker">POCU MARKET / ADMIN WORKSPACE</span><h1>Панель управления<span>.</span></h1><p>Центр управления сервисами Pocu Market.</p></div>
        <div className="workspace-heading-actions"><button className="workspace-back" onClick={() => { setLoading(true); setError(''); setRefresh(value => value + 1) }}><Icon name="refresh" size={14} /> Обновить</button><button className="workspace-back" onClick={onHome}><Icon name="arrow-left" size={15} /> На главную</button></div>
      </div>
      <div className="admin-access-warning admin-access-confirmed"><span><Icon name="check" size={17} /></span><div><strong>Доступ администратора подтверждён</strong><p>Все данные загружаются через серверные маршруты с повторной проверкой роли.</p></div></div>
      {error && <div className="admin-access-warning" role="alert"><span><Icon name="shield" size={17} /></span><div><strong>Не удалось загрузить данные</strong><p>{error}</p></div></div>}
      {actionError && <div className="admin-access-warning" role="alert"><span><Icon name="shield" size={17} /></span><div><strong>Не удалось изменить заказ</strong><p>{actionError}</p></div></div>}
      <div className="workspace-layout">
        <aside className="workspace-sidebar"><span className="sidebar-caption">УПРАВЛЕНИЕ</span>{tabs.map(t => <button key={t.id} className={active === t.id ? 'workspace-nav active' : 'workspace-nav'} onClick={() => setActive(t.id)}><span><Icon name={t.icon} size={17} /></span>{t.label}</button>)}<div className="sidebar-connection"><i />Доступ администратора</div></aside>
        <div className="workspace-content">
          {active === 'overview' ? <>
            <div className="workspace-title-row"><div><span className="section-kicker">ОБЩАЯ СВОДКА</span><h2>Рабочее пространство</h2><p>Ключевые показатели площадки и текущая активность.</p></div><span className="workspace-placeholder-avatar">P</span></div>
            <div className="admin-metric-grid">
              {[
                ['Клиенты', overview?.customers],
                ['Всего заказов', overview?.orders],
                ['Активные заказы', overview?.activeOrders],
                ['Опубликованные услуги', overview?.publishedServices],
              ].map(([label, value]) => <article key={String(label)}><span>{label}</span><strong>{loading ? '…' : Number(value ?? 0).toLocaleString('ru-RU')}</strong><small>{loading ? 'Обновляем показатели' : 'Актуальные данные'}</small></article>)}
            </div>
            <div className="admin-overview-grid">
              <article><span className="section-kicker">ПОСЛЕДНИЕ ЗАЯВКИ</span><h3>Новые заказы</h3><p>Последние заявки, поступившие в систему.</p>{overview?.recentOrders?.length ? overview.recentOrders.map(order => <div className="admin-recent-order" key={order.id}><strong>№ {order.orderNumber}</strong><span>{order.serviceTitle}</span><small>{order.customerName} · {date(order.createdAt)}</small></div>) : <p>{loading ? 'Загружаем…' : 'Новых заказов пока нет.'}</p>}<button className="subtle-action" onClick={() => setActive('orders')}>Все заказы <Icon name="arrow-right" size={14} /></button></article>
              <article><span className="section-kicker">КАТАЛОГ</span><h3>Состояние каталога</h3><p>{overview ? `Всего услуг: ${overview.services}. Опубликовано: ${overview.publishedServices}.` : loading ? 'Загружаем данные…' : 'Данные недоступны.'}</p><button className="subtle-action" onClick={() => setActive('catalog')}>Управление каталогом <Icon name="arrow-right" size={14} /></button></article>
            </div>
          </> : active === 'orders' ? <div className="workspace-detail"><span className="section-kicker">ЗАКАЗЫ / ВСЕ ЗАЯВКИ</span><h2>Управление заказами</h2><p>Последние 50 заказов. Статусы меняются только в рамках разрешённых переходов, каждое изменение записывается в журнал аудита.</p>{loading ? <div className="catalog-empty"><strong>Загружаем заказы…</strong></div> : <><label className="admin-list-search"><span className="admin-search-glyph" aria-hidden="true"><Icon name="search" size={16} /></span><input type="search" value={orderQuery} onChange={event => setOrderQuery(event.target.value)} placeholder="Поиск по номеру, услуге, клиенту или статусу" aria-label="Поиск заказов" />{orderQuery && <button type="button" onClick={() => setOrderQuery('')} aria-label="Очистить поиск">×</button>}</label><p className="admin-list-count">Показано: {filteredOrders.length} из {orders.length}</p>{renderOrders(filteredOrders)}</>}</div>
          : active === 'customers' ? <div className="workspace-detail"><span className="section-kicker">КЛИЕНТЫ / POCU ID</span><h2>Клиентские профили</h2><p>Список клиентов, активность, количество заказов и текущий баланс Pocu Coins.</p>{loading ? <div className="catalog-empty"><strong>Загружаем клиентов…</strong></div> : <><label className="admin-list-search"><span className="admin-search-glyph" aria-hidden="true"><Icon name="search" size={16} /></span><input type="search" value={customerQuery} onChange={event => setCustomerQuery(event.target.value)} placeholder="Поиск по имени, username или email" aria-label="Поиск клиентов" />{customerQuery && <button type="button" onClick={() => setCustomerQuery('')} aria-label="Очистить поиск">×</button>}</label><p className="admin-list-count">Показано: {filteredCustomers.length} из {customers.length}</p>{renderCustomers(filteredCustomers)}</>}</div>
          : active === 'coins' ? <AdminCoinsWorkspace customers={customers} accessToken={session.accessToken} />
          : active === 'coinRules' ? <AdminCoinsRulesWorkspace accessToken={session.accessToken} />
          : active === 'coinClients' ? <AdminCoinsClientsWorkspace accessToken={session.accessToken} />
          : active === 'analytics' ? <div className="workspace-detail"><span className="section-kicker">АНАЛИТИКА / РЕАЛЬНЫЕ ДАННЫЕ</span><h2>Показатели платформы</h2>{loading ? <div className="catalog-empty"><strong>Рассчитываем аналитику…</strong></div> : <div className="admin-analytics-grid"><article><h3>Заказы по статусам</h3>{analytics?.ordersByStatus.length ? analytics.ordersByStatus.map(item => <div className="admin-analytics-row" key={item.status}><span>{statusLabel[item.status] || item.status}</span><strong>{item.count}</strong></div>) : <p>Пока нет данных о заказах.</p>}</article><article><h3>Популярные услуги</h3>{analytics?.topServices.length ? analytics.topServices.map(item => <div className="admin-analytics-row" key={item.title}><span>{item.title}</span><strong>{item.orders}</strong></div>) : <p>Пока нет заказов по услугам.</p>}</article><article><h3>Заказы по месяцам</h3>{analytics?.monthlyOrders.length ? analytics.monthlyOrders.map(item => <div className="admin-analytics-row" key={item.month}><span>{item.month}</span><strong>{item.orders}</strong></div>) : <p>За последние месяцы заказов не было.</p>}</article></div>}</div>
          : active === 'audit' ? <div className="workspace-detail"><span className="section-kicker">БЕЗОПАСНОСТЬ / AUDIT LOG</span><h2>Журнал действий</h2><p>Последние административные операции и изменения состояния системы.</p>{loading ? <div className="catalog-empty"><strong>Загружаем журнал…</strong></div> : renderAudit(audit)}</div>
          : renderCatalog()}
        </div>
      </div>
    </section>
  )
}
