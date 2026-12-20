import { useEffect, useState } from 'react'
import type { PocuSession } from '../lib/pocuId'
import { marketApi, type MarketNotification, type PocuCoinsWallet } from '../lib/api'
import type { MarketOrder } from '../types/market'
import { ORDER_STATUS_LABELS } from '../types/market'
import OrderConversation from './OrderConversation'
import Icon, { type IconName } from './Icon'

type Tab = 'overview' | 'orders' | 'coins' | 'notifications' | 'profile'
const tabs: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'overview', label: 'Обзор', icon: 'home' },
  { id: 'orders', label: 'Мои заказы', icon: 'orders' },
  { id: 'coins', label: 'Pocu Coins', icon: 'coins' },
  { id: 'notifications', label: 'Уведомления', icon: 'bell' },
  { id: 'profile', label: 'Профиль', icon: 'user' },
]
const details: Record<Exclude<Tab, 'overview' | 'orders' | 'coins'>, { title: string; description: string; note: string; icon: IconName }> = {
  notifications: { title: 'Центр уведомлений', description: 'Изменения статусов заказов, ответы команды и важные события аккаунта.', note: 'Ваши уведомления и отметки о прочтении.', icon: 'bell' },
  profile: { title: 'Профиль Pocu ID', description: 'Данные учётной записи, безопасность и подключённые приложения экосистемы.', note: 'Данные профиля и настройки безопасности управляются в Pocu ID.', icon: 'user' },
}
const coinEntryLabels: Record<string, string> = {
  credit: 'Начисление', debit: 'Списание', refund: 'Возврат',
  adjustment: 'Корректировка', reservation_capture: 'Подтверждённое списание',
  reservation_release: 'Освобождение резерва',
}
type Props = { initialActive: Tab; onTabChange: (tab: Tab) => void; onHome: () => void; session: PocuSession | null; onLogin: () => void; onLogout: () => void; authError: string; authConfigured: boolean; isAdmin: boolean; onAdmin: () => void }

export default function AccountWorkspace({ initialActive, onTabChange, onHome, session, onLogin, onLogout, authError, authConfigured, isAdmin, onAdmin }: Props) {
  const active = initialActive
  const changeTab = (tab: Tab) => onTabChange(tab)
  const [orderState, setOrderState] = useState<{ key: string; orders: MarketOrder[]; error: string } | null>(null)
  const [walletState, setWalletState] = useState<{ key: string; wallet: PocuCoinsWallet; error: string } | null>(null)
  const [notificationState, setNotificationState] = useState<{ key: string; notifications: MarketNotification[]; unreadCount: number; error: string } | null>(null)
  const [retryVersion, setRetryVersion] = useState(0)
  const [conversationOrderId, setConversationOrderId] = useState<string | null>(null)
  const [orderQuery, setOrderQuery] = useState('')
  const [notificationActionError, setNotificationActionError] = useState('')
  const [notificationPendingIds, setNotificationPendingIds] = useState<string[]>([])
  const [markingAllNotifications, setMarkingAllNotifications] = useState(false)
  const profile = session?.profile
  const accessToken = session?.accessToken
  const requestKey = accessToken ? accessToken + ':' + retryVersion : ''

  useEffect(() => {
    if (!accessToken) return
    const controller = new AbortController()
    marketApi.getMyOrders({ accessToken, signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setOrderState({ key: requestKey, orders: result.orders, error: '' }) })
      .catch(error => {
        if (controller.signal.aborted) return
        setOrderState({ key: requestKey, orders: [], error: error instanceof Error ? error.message : 'Не удалось загрузить историю заказов.' })
      })
    return () => controller.abort()
  }, [accessToken, requestKey])

  useEffect(() => {
    if (!accessToken) return
    const controller = new AbortController()
    marketApi.getMyNotifications({ accessToken, signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setNotificationState({ key: requestKey, notifications: result.notifications, unreadCount: result.unreadCount, error: '' }) })
      .catch(error => {
        if (controller.signal.aborted) return
        setNotificationState({ key: requestKey, notifications: [], unreadCount: 0, error: error instanceof Error ? error.message : 'Не удалось загрузить уведомления.' })
      })
    return () => controller.abort()
  }, [accessToken, requestKey])

  useEffect(() => {
    if (!accessToken) return
    const controller = new AbortController()
    marketApi.getMyCoins({ accessToken, signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setWalletState({ key: requestKey, wallet: result.wallet, error: '' }) })
      .catch(error => {
        if (controller.signal.aborted) return
        setWalletState({ key: requestKey, wallet: { hasAccount: false, balance: 0, lifetimeEarned: 0, lifetimeSpent: 0, status: 'not_created', currencyCode: 'PCOIN', entries: [] }, error: error instanceof Error ? error.message : 'Не удалось загрузить баланс Pocu Coins.' })
      })
    return () => controller.abort()
  }, [accessToken, requestKey])

  // Keep the open account workspace in sync without requiring a manual reload.
  useEffect(() => {
    if (!accessToken) return
    let active = true
    let refreshing = false
    let activeController: AbortController | null = null
    const refreshLiveData = async () => {
      if (!active || refreshing || document.visibilityState !== 'visible') return
      refreshing = true
      const controller = new AbortController()
      activeController = controller
      try {
        const [ordersResult, notificationsResult] = await Promise.allSettled([
          marketApi.getMyOrders({ accessToken, signal: controller.signal }),
          marketApi.getMyNotifications({ accessToken, signal: controller.signal }),
        ])
        if (!active || controller.signal.aborted) return
        if (ordersResult.status === 'fulfilled') {
          setOrderState({ key: requestKey, orders: ordersResult.value.orders, error: '' })
        }
        if (notificationsResult.status === 'fulfilled') {
          setNotificationState({ key: requestKey, notifications: notificationsResult.value.notifications, unreadCount: notificationsResult.value.unreadCount, error: '' })
        }
      } finally {
        if (activeController === controller) activeController = null
        refreshing = false
      }
    }
    const interval = window.setInterval(() => { void refreshLiveData() }, 30_000)
    const onVisibilityChange = () => { if (document.visibilityState === 'visible') void refreshLiveData() }
    window.addEventListener('focus', onVisibilityChange)
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      active = false
      activeController?.abort()
      window.clearInterval(interval)
      window.removeEventListener('focus', onVisibilityChange)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [accessToken, requestKey])

  const currentOrderState = orderState?.key === requestKey ? orderState : null
  const currentWalletState = walletState?.key === requestKey ? walletState : null
  const currentNotificationState = notificationState?.key === requestKey ? notificationState : null
  const orders = currentOrderState?.orders ?? []
  const wallet = currentWalletState?.wallet ?? null
  const ordersLoading = Boolean(accessToken && !currentOrderState)
  const walletLoading = Boolean(accessToken && !currentWalletState)
  const ordersError = currentOrderState?.error ?? ''
  const walletError = currentWalletState?.error ?? ''
  const notifications = currentNotificationState?.notifications ?? []
  const unreadNotifications = currentNotificationState?.unreadCount ?? 0
  const notificationsLoading = Boolean(accessToken && !currentNotificationState)
  const notificationsError = currentNotificationState?.error ?? ''
  const visibleOrders = session ? orders : []
  const normalizedOrderQuery = orderQuery.trim().toLocaleLowerCase('ru-RU')
  const filteredVisibleOrders = normalizedOrderQuery ? visibleOrders.filter(order => [order.publicNumber, order.id, ORDER_STATUS_LABELS[order.status] || order.status].some(value => value.toLocaleLowerCase('ru-RU').includes(normalizedOrderQuery))) : visibleOrders
  const activeOrders = visibleOrders.filter(order => !['completed', 'cancelled', 'refunded'].includes(order.status)).length
  const formatDate = (value: string) => {
    const parsed = new Date(value)
    return Number.isNaN(parsed.getTime()) ? 'Дата неизвестна' : new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' }).format(parsed)
  }
  const formatCoins = (value: number) => new Intl.NumberFormat('ru-RU').format(value)
  const markNotificationRead = async (notification: MarketNotification) => {
    if (!accessToken || notification.readAt || notificationPendingIds.includes(notification.id) || markingAllNotifications) return
    setNotificationActionError('')
    setNotificationPendingIds(current => [...current, notification.id])
    try {
      await marketApi.markMyNotificationsRead([notification.id], accessToken)
      setNotificationState(current => current?.key === requestKey ? { ...current, unreadCount: Math.max(0, current.unreadCount - 1), notifications: current.notifications.map(item => item.id === notification.id ? { ...item, readAt: new Date().toISOString() } : item) } : current)
    } catch (error) {
      setNotificationActionError(error instanceof Error ? error.message : 'Не удалось отметить уведомление прочитанным.')
    } finally {
      setNotificationPendingIds(current => current.filter(id => id !== notification.id))
    }
  }
  const markAllNotificationsRead = async () => {
    if (!accessToken || unreadNotifications === 0 || markingAllNotifications || notificationPendingIds.length > 0) return
    setNotificationActionError('')
    setMarkingAllNotifications(true)
    try {
      await marketApi.markMyNotificationsRead(null, accessToken)
      const now = new Date().toISOString()
      setNotificationState(current => current?.key === requestKey ? { ...current, unreadCount: 0, notifications: current.notifications.map(item => ({ ...item, readAt: item.readAt || now })) } : current)
    } catch (error) {
      setNotificationActionError(error instanceof Error ? error.message : 'Не удалось обновить уведомления.')
    } finally {
      setMarkingAllNotifications(false)
    }
  }

  return (
    <section className="workspace-view">
      <div className="workspace-heading"><div><span className="section-kicker">POCU MARKET / ЛИЧНЫЙ КАБИНЕТ</span><h1>Ваше пространство<span>.</span></h1><p>Заказы, профиль и бонусы — в едином кабинете Pocu.</p></div><button className="workspace-back" onClick={onHome}><Icon name="arrow-left" size={15} /> На главную</button></div>
      <div className="workspace-layout">
        <aside className="workspace-sidebar">
          <span className="sidebar-caption">АККАУНТ</span>
          {tabs.map(t => <button key={t.id} className={active === t.id ? 'workspace-nav active' : 'workspace-nav'} onClick={() => changeTab(t.id)}><span><Icon name={t.icon} size={17} /></span>{t.label}</button>)}
          {isAdmin && <div className="sidebar-admin-entry"><span className="sidebar-caption">УПРАВЛЕНИЕ</span><button className="workspace-nav admin-nav-entry" onClick={onAdmin}><span><Icon name="grid" size={17} /></span>Панель управления</button></div>}
          <div className="sidebar-connection"><i />{session ? 'Pocu ID подключён' : 'Pocu ID не подключён'}</div>
        </aside>
        <div className="workspace-content">
          {active === 'overview' ? <>
            <div className="workspace-title-row"><div><span className="section-kicker">ОБЗОР АККАУНТА</span><h2>{profile?.name ? 'Добро пожаловать, ' + profile.name : 'Добро пожаловать'}</h2><p>{profile?.email || 'После входа здесь появится актуальная информация о вашем аккаунте.'}</p></div><span className="workspace-placeholder-avatar">{profile?.name?.slice(0, 1).toUpperCase() || '?'}</span></div>
            {session ? <div className="workspace-notice"><span><Icon name="check" size={17} /></span><div><strong>Вы вошли через Pocu ID</strong><p>Подтверждённая учётная запись: {profile?.preferred_username || profile?.sub}. Вход сохранён на этом устройстве. Когда срок действия сессии закончится, потребуется повторная авторизация.</p><button className="subtle-action" onClick={onLogout}>Выйти из аккаунта</button></div></div> : <div className="workspace-notice"><span><Icon name="user" size={17} /></span><div><strong>{authConfigured ? 'Подключите Pocu ID' : 'Интеграция Pocu ID ожидает настройки'}</strong><p>{authConfigured ? 'Для входа вы будете перенаправлены на защищённую страницу Pocu ID. Пароль на Pocu Market не запрашивается.' : 'OAuth-клиент ещё не зарегистрирован. Необходимо задать client ID и точный redirect URI после регистрации клиента в Pocu ID.'}</p>{authConfigured && <button className="subtle-action" onClick={onLogin}>Войти с помощью Pocu ID <Icon name="arrow-up-right" size={14} /></button>}</div></div>}
            {authError && <div className="admin-access-warning" role="alert"><span><Icon name="shield" size={17} /></span><div><strong>Не удалось выполнить вход</strong><p>{authError}</p></div></div>}
            <div className="account-summary-grid">
              <article><span>АКТИВНЫЕ ЗАКАЗЫ</span><strong>{session ? String(activeOrders) : '—'}</strong><small>{ordersError ? 'Не удалось обновить' : ordersLoading ? 'Загрузка истории…' : 'Актуальная статистика'}</small></article>
              <article><span>POCU COINS</span><strong>{!session ? '—' : walletLoading ? '…' : walletError ? '!' : wallet?.hasAccount ? formatCoins(wallet.balance) : '0'}</strong><small>{!session ? 'После входа через Pocu ID' : walletError ? 'Не удалось загрузить баланс' : wallet?.hasAccount ? 'Единый баланс экосистемы' : 'Кошелёк появится после первого начисления'}</small></article>
              <article><span>УВЕДОМЛЕНИЯ</span><strong>{session ? String(unreadNotifications) : '—'}</strong><small>{!session ? 'После входа через Pocu ID' : unreadNotifications ? 'Непрочитанные' : 'Всё прочитано'}</small></article>
            </div>
            <div className="workspace-lower-grid"><article><span className="section-kicker">ПОСЛЕДНЯЯ АКТИВНОСТЬ</span><h3>{visibleOrders[0] ? 'Заказ №' + visibleOrders[0].publicNumber : 'Пока нет событий'}</h3><p>{visibleOrders[0] ? 'Последний заказ обновлён ' + formatDate(visibleOrders[0].updatedAt) : 'История заказов появится после первого оформления.'}</p><button className="subtle-action" onClick={() => changeTab('orders')}>Перейти к заказам <Icon name="arrow-up-right" size={14} /></button></article><article><span className="section-kicker">ВАШИ ВОЗМОЖНОСТИ</span><h3>Всё в одном месте</h3><p>Следите за работой, управляйте профилем и используйте бонусы Pocu Coins.</p><button className="subtle-action" onClick={() => changeTab('coins')}>О Pocu Coins <Icon name="arrow-up-right" size={14} /></button></article></div>
          </> : active === 'orders' ? <div className="workspace-detail orders-detail"><span className="detail-icon"><Icon name="orders" size={24} /></span><span className="section-kicker">ЛИЧНЫЙ КАБИНЕТ / ЗАКАЗЫ</span><h2>Ваши заказы</h2><p>Следите за ходом работы и открывайте переписку по каждому заказу.</p>
            {!session ? <div className="workspace-notice"><span><Icon name="user" size={17} /></span><div><strong>Войдите через Pocu ID</strong><p>История заказов доступна только владельцу аккаунта.</p>{authConfigured && <button className="subtle-action" onClick={onLogin}>Войти с помощью Pocu ID <Icon name="arrow-up-right" size={14} /></button>}</div></div>
            : ordersLoading ? <div className="workspace-notice"><span><Icon name="clock" size={17} /></span><div><strong>Загружаем заказы</strong><p>Получаем вашу историю с сервера.</p></div></div>
            : ordersError ? <div className="workspace-notice" role="alert"><span><Icon name="shield" size={17} /></span><div><strong>Не удалось загрузить заказы</strong><p>{ordersError}</p><button className="subtle-action" onClick={() => setRetryVersion(value => value + 1)}>Повторить <Icon name="refresh" size={14} /></button></div></div>
            : visibleOrders.length === 0 ? <div className="workspace-notice"><span><Icon name="orders" size={17} /></span><div><strong>Пока нет заказов</strong><p>Когда вы оформите первую услугу, она появится здесь.</p><button className="subtle-action" onClick={onHome}>Перейти в каталог <Icon name="arrow-up-right" size={14} /></button></div></div>
            : <><label className="admin-list-search account-order-search"><span className="admin-search-glyph" aria-hidden="true"><Icon name="search" size={16} /></span><input type="search" value={orderQuery} onChange={event => setOrderQuery(event.target.value)} placeholder="Поиск по номеру заказа или статусу" aria-label="Поиск моих заказов" />{orderQuery && <button type="button" onClick={() => setOrderQuery('')} aria-label="Очистить поиск">×</button>}</label><p className="admin-list-count">Показано: {filteredVisibleOrders.length} из {visibleOrders.length}</p>{filteredVisibleOrders.length ? <div className="customer-order-list">{filteredVisibleOrders.map(order => <article className="customer-order-card" key={order.id}><div className="customer-order-top"><strong>Заказ №{order.publicNumber}</strong><span className={'order-status status-' + order.status}>{ORDER_STATUS_LABELS[order.status] || order.status}</span></div><div className="customer-order-meta"><span>Создан: {formatDate(order.createdAt)}</span><span>Обновлён: {formatDate(order.updatedAt)}</span></div><small>Номер заявки · {order.id.slice(0, 8).toUpperCase()}</small><button className="subtle-action conversation-toggle" onClick={() => setConversationOrderId(current => current === order.id ? null : order.id)}>{conversationOrderId === order.id ? '\u0421\u043a\u0440\u044b\u0442\u044c \u043f\u0435\u0440\u0435\u043f\u0438\u0441\u043a\u0443 ' : '\u041f\u0435\u0440\u0435\u043f\u0438\u0441\u043a\u0430 \u0438 \u0444\u0430\u0439\u043b\u044b '}</button>{conversationOrderId === order.id && session && <OrderConversation orderId={order.id} accessToken={session.accessToken} />}</article>)}</div> : <div className="workspace-notice"><span><Icon name="orders" size={17} /></span><div><strong>Ничего не найдено</strong><p>Попробуйте изменить запрос или очистить поиск.</p><button className="subtle-action" onClick={() => setOrderQuery('')}>Сбросить поиск</button></div></div>}</>}
          </div>
          : active === 'coins' ? <div className="workspace-detail coins-detail"><span className="detail-icon"><Icon name="coins" size={24} /></span><span className="section-kicker">POCU ECOSYSTEM / REWARDS</span><h2>Баланс Pocu Coins</h2><p>Единый бонусный баланс для продуктов экосистемы Pocu.</p>
            {!session ? <div className="workspace-notice"><span><Icon name="user" size={17} /></span><div><strong>Войдите через Pocu ID</strong><p>Баланс и история операций доступны только владельцу аккаунта.</p>{authConfigured && <button className="subtle-action" onClick={onLogin}>Войти с помощью Pocu ID <Icon name="arrow-up-right" size={14} /></button>}</div></div>
            : walletLoading ? <div className="workspace-notice"><span><Icon name="clock" size={17} /></span><div><strong>Загружаем кошелёк</strong><p>Получаем баланс из единого ledger Pocu Coins.</p></div></div>
            : walletError ? <div className="workspace-notice" role="alert"><span><Icon name="shield" size={17} /></span><div><strong>Не удалось загрузить кошелёк</strong><p>{walletError}</p><button className="subtle-action" onClick={() => setRetryVersion(value => value + 1)}>Повторить <Icon name="refresh" size={14} /></button></div></div>
            : wallet?.hasAccount ? <>
              {wallet.status !== 'active' && <div className="admin-access-warning"><span><Icon name="shield" size={17} /></span><div><strong>{wallet.status === 'frozen' ? 'Кошелёк временно заморожен' : 'Кошелёк закрыт'}</strong><p>Операции с балансом сейчас недоступны.</p></div></div>}
              <div className="coins-balance-card"><span>ТЕКУЩИЙ БАЛАНС</span><strong>{formatCoins(wallet.balance)} <small>Pocu Coins</small></strong><p>Общий баланс экосистемы · {wallet.currencyCode}</p></div>
              <div className="account-summary-grid"><article><span>ВСЕГО НАЧИСЛЕНО</span><strong>{formatCoins(wallet.lifetimeEarned)}</strong><small>За всё время</small></article><article><span>ВСЕГО СПИСАНО</span><strong>{formatCoins(wallet.lifetimeSpent)}</strong><small>За всё время</small></article><article><span>СОСТОЯНИЕ</span><strong>{wallet.status === 'active' ? 'Активен' : wallet.status === 'frozen' ? 'Заморожен' : 'Закрыт'}</strong><small>Статус кошелька</small></article></div>
              <div className="workspace-title-row"><div><span className="section-kicker">LEDGER / HISTORY</span><h3>История операций</h3></div></div>
              {wallet.entries.length ? <div className="customer-order-list">{wallet.entries.map(entry => <article className="customer-order-card coin-entry-card" key={entry.id}><div className="customer-order-top"><strong>{coinEntryLabels[entry.type] || entry.type}</strong><strong className={entry.amount < 0 ? 'coin-amount negative' : 'coin-amount positive'}>{entry.amount > 0 ? '+' : ''}{formatCoins(entry.amount)} Pocu Coins</strong></div><div className="customer-order-meta"><span>{entry.sourceProduct}</span><span>{formatDate(entry.createdAt)}</span></div><small>{entry.description || entry.sourceReference || 'Операция в ledger Pocu Coins'} · Баланс после: {formatCoins(entry.balanceAfter)}</small></article>)}</div> : <div className="workspace-notice"><span><Icon name="coins" size={17} /></span><div><strong>Операций пока нет</strong><p>Все начисления и списания появятся здесь после первой операции.</p></div></div>}
            </> : <div className="workspace-notice"><span><Icon name="coins" size={17} /></span><div><strong>Кошелёк пока не создан</strong><p>Единый баланс появится после первого подтверждённого начисления. Мы не создаём пустые счета и не показываем фиктивный баланс.</p></div></div>}
          </div>
          : active === 'notifications' ? <div className="workspace-detail notifications-detail">
            <div className="workspace-title-row"><div><span className="detail-icon"><Icon name="bell" size={24} /></span><span className="section-kicker">ЛИЧНЫЙ КАБИНЕТ / УВЕДОМЛЕНИЯ</span><h2>Центр уведомлений</h2><p>Важные изменения по вашим заказам и сообщения от команды.</p></div>{session && unreadNotifications > 0 && <button className="subtle-action" disabled={markingAllNotifications || notificationPendingIds.length > 0} onClick={() => void markAllNotificationsRead()}>{markingAllNotifications ? 'Обновляем…' : 'Отметить всё прочитанным'}</button>}</div>
            {notificationActionError && <div className="admin-access-warning" role="alert"><span><Icon name="shield" size={17} /></span><div><strong>Не удалось обновить уведомления</strong><p>{notificationActionError}</p><button className="subtle-action" onClick={() => setNotificationActionError('')}>Скрыть</button></div></div>}
            {!session ? <div className="workspace-notice"><span><Icon name="user" size={17} /></span><div><strong>Войдите через Pocu ID</strong><p>Уведомления привязаны к вашему аккаунту.</p>{authConfigured && <button className="subtle-action" onClick={onLogin}>Войти с помощью Pocu ID <Icon name="arrow-up-right" size={14} /></button>}</div></div>
            : notificationsLoading ? <div className="workspace-notice"><span><Icon name="clock" size={17} /></span><div><strong>Загружаем уведомления</strong><p>Получаем последние события аккаунта.</p></div></div>
            : notificationsError ? <div className="workspace-notice" role="alert"><span><Icon name="shield" size={17} /></span><div><strong>Не удалось загрузить уведомления</strong><p>{notificationsError}</p><button className="subtle-action" onClick={() => setRetryVersion(value => value + 1)}>Повторить <Icon name="refresh" size={14} /></button></div></div>
            : notifications.length === 0 ? <div className="workspace-notice"><span><Icon name="bell" size={17} /></span><div><strong>Пока нет уведомлений</strong><p>Здесь появятся обновления статусов заказов и ответы команды.</p></div></div>
            : <><div className="notification-list">{notifications.map(notification => <article className={notification.readAt ? 'notification-card' : 'notification-card unread'} key={notification.id}><div className="notification-card-icon"><Icon name={notification.type === 'message' ? 'file' : 'bell'} size={18} /></div><div className="notification-card-content"><div className="notification-card-heading"><strong>{notification.title}</strong>{!notification.readAt && <span className="notification-unread-dot" aria-label="Не прочитано" />}</div><p>{notification.body}</p><time>{formatDate(notification.createdAt)}</time><div className="notification-card-actions">{!notification.readAt && <button className="subtle-action" disabled={notificationPendingIds.includes(notification.id) || markingAllNotifications} onClick={() => void markNotificationRead(notification)}>{notificationPendingIds.includes(notification.id) ? 'Обновляем…' : 'Отметить прочитанным'}</button>}{notification.targetPath?.includes('/orders') && <button className="subtle-action" onClick={() => { void markNotificationRead(notification); changeTab('orders') }}>Открыть заказы <Icon name="arrow-up-right" size={14} /></button>}</div></div></article>)}</div></>}
          </div>
          : <div className="workspace-detail"><span className="detail-icon"><Icon name={details[active].icon} size={24} /></span><span className="section-kicker">ЛИЧНЫЙ КАБИНЕТ / {active.toUpperCase()}</span><h2>{details[active].title}</h2><p>{details[active].description}</p>{active === 'profile' && session && <div className="workspace-notice"><span><Icon name="user" size={17} /></span><div>{profile?.picture && <img className="profile-avatar-large" src={profile.picture} alt="Аватар профиля" /> }<strong>{profile?.name || profile?.preferred_username || 'Пользователь Pocu ID'}</strong><p>{profile?.email || 'Email не передан запрошенными scopes'}<br />Имя пользователя: {profile?.preferred_username || 'не указано'}</p><a className="subtle-action" href="https://pocubrand.github.io/pocu-id/dashboard/profile/" target="_blank" rel="noreferrer">Изменить имя и аватар в Pocu ID</a><button className="subtle-action" onClick={onLogout}>Выйти из аккаунта</button></div></div>}<div className="workspace-notice"><span><Icon name="clock" size={17} /></span><div><strong>{active === 'profile' && session ? 'Данные получены от Pocu ID' : 'Раздел пока не подключён'}</strong><p>{details[active].note}</p></div></div></div>}
        </div>
      </div>
    </section>
  )
}
