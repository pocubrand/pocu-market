import { useEffect, useState } from 'react'
import type { PocuSession } from '../lib/pocuId'
import { marketApi, type PocuCoinsWallet } from '../lib/api'
import type { MarketOrder } from '../types/market'
import { ORDER_STATUS_LABELS } from '../types/market'
import OrderConversation from './OrderConversation'

type Tab = 'overview' | 'orders' | 'coins' | 'notifications' | 'profile'
const tabs: { id: Tab; label: string; icon: string }[] = [
  { id: 'overview', label: 'Обзор', icon: '⌂' },
  { id: 'orders', label: 'Мои заказы', icon: '▤' },
  { id: 'coins', label: 'Pocu Coins', icon: '✳' },
  { id: 'notifications', label: 'Уведомления', icon: '◉' },
  { id: 'profile', label: 'Профиль', icon: '◈' },
]
const details: Record<Exclude<Tab, 'overview' | 'orders' | 'coins'>, { title: string; description: string; note: string; icon: string }> = {
  notifications: { title: 'Центр уведомлений', description: 'Изменения статусов заказов, ответы команды и важные события аккаунта.', note: 'Сервер доставки уведомлений ещё не подключён.', icon: '◉' },
  profile: { title: 'Профиль Pocu ID', description: 'Данные учётной записи, безопасность и подключённые приложения экосистемы.', note: 'Профиль загружается из подтверждённого ответа Pocu ID.', icon: '◈' },
}
const coinEntryLabels: Record<string, string> = {
  credit: 'Начисление', debit: 'Списание', refund: 'Возврат',
  adjustment: 'Корректировка', reservation_capture: 'Подтверждённое списание',
  reservation_release: 'Освобождение резерва',
}
type Props = { onHome: () => void; session: PocuSession | null; onLogin: () => void; onLogout: () => void; authError: string; authConfigured: boolean; isAdmin: boolean; onAdmin: () => void }

export default function AccountWorkspace({ onHome, session, onLogin, onLogout, authError, authConfigured, isAdmin, onAdmin }: Props) {
  const [active, setActive] = useState<Tab>('overview')
  const [orderState, setOrderState] = useState<{ key: string; orders: MarketOrder[]; error: string } | null>(null)
  const [walletState, setWalletState] = useState<{ key: string; wallet: PocuCoinsWallet; error: string } | null>(null)
  const [retryVersion, setRetryVersion] = useState(0)
  const [conversationOrderId, setConversationOrderId] = useState<string | null>(null)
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
    marketApi.getMyCoins({ accessToken, signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setWalletState({ key: requestKey, wallet: result.wallet, error: '' }) })
      .catch(error => {
        if (controller.signal.aborted) return
        setWalletState({ key: requestKey, wallet: { hasAccount: false, balance: 0, lifetimeEarned: 0, lifetimeSpent: 0, status: 'not_created', currencyCode: 'PCOIN', entries: [] }, error: error instanceof Error ? error.message : 'Не удалось загрузить баланс Pocu Coins.' })
      })
    return () => controller.abort()
  }, [accessToken, requestKey])

  const currentOrderState = orderState?.key === requestKey ? orderState : null
  const currentWalletState = walletState?.key === requestKey ? walletState : null
  const orders = currentOrderState?.orders ?? []
  const wallet = currentWalletState?.wallet ?? null
  const ordersLoading = Boolean(accessToken && !currentOrderState)
  const walletLoading = Boolean(accessToken && !currentWalletState)
  const ordersError = currentOrderState?.error ?? ''
  const walletError = currentWalletState?.error ?? ''
  const visibleOrders = session ? orders : []
  const activeOrders = visibleOrders.filter(order => !['completed', 'cancelled', 'refunded'].includes(order.status)).length
  const formatDate = (value: string) => new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
  const formatCoins = (value: number) => new Intl.NumberFormat('ru-RU').format(value)

  return (
    <section className="workspace-view">
      <div className="workspace-heading"><div><span className="section-kicker">POCU MARKET / ЛИЧНЫЙ КАБИНЕТ</span><h1>Ваше пространство<span>.</span></h1><p>Заказы, профиль и бонусы — в едином кабинете Pocu.</p></div><button className="workspace-back" onClick={onHome}>← На главную</button></div>
      <div className="workspace-layout">
        <aside className="workspace-sidebar">
          <span className="sidebar-caption">АККАУНТ</span>
          {tabs.map(t => <button key={t.id} className={active === t.id ? 'workspace-nav active' : 'workspace-nav'} onClick={() => setActive(t.id)}><span>{t.icon}</span>{t.label}</button>)}
          {isAdmin && <div className="sidebar-admin-entry"><span className="sidebar-caption">УПРАВЛЕНИЕ</span><button className="workspace-nav admin-nav-entry" onClick={onAdmin}><span>▦</span>Панель управления</button></div>}
          <div className="sidebar-connection"><i />{session ? 'Pocu ID подключён' : 'Pocu ID не подключён'}</div>
        </aside>
        <div className="workspace-content">
          {active === 'overview' ? <>
            <div className="workspace-title-row"><div><span className="section-kicker">ОБЗОР АККАУНТА</span><h2>{profile?.name ? 'Добро пожаловать, ' + profile.name : 'Добро пожаловать'}</h2><p>{profile?.email || 'После входа здесь появится актуальная информация о вашем аккаунте.'}</p></div><span className="workspace-placeholder-avatar">{profile?.name?.slice(0, 1).toUpperCase() || '?'}</span></div>
            {session ? <div className="workspace-notice"><span>✓</span><div><strong>Вы вошли через Pocu ID</strong><p>Подтверждённая учётная запись: {profile?.preferred_username || profile?.sub}. Сессия действует до истечения токена; повторный вход можно выполнить в любой момент.</p><button className="subtle-action" onClick={onLogout}>Выйти из аккаунта</button></div></div> : <div className="workspace-notice"><span>◈</span><div><strong>{authConfigured ? 'Подключите Pocu ID' : 'Интеграция Pocu ID ожидает настройки'}</strong><p>{authConfigured ? 'Для входа вы будете перенаправлены на защищённую страницу Pocu ID. Пароль на Pocu Market не запрашивается.' : 'OAuth-клиент ещё не зарегистрирован. Необходимо задать client ID и точный redirect URI после регистрации клиента в Pocu ID.'}</p>{authConfigured && <button className="subtle-action" onClick={onLogin}>Войти с помощью Pocu ID ↗</button>}</div></div>}
            {authError && <div className="admin-access-warning" role="alert"><span>!</span><div><strong>Не удалось выполнить вход</strong><p>{authError}</p></div></div>}
            <div className="account-summary-grid">
              <article><span>АКТИВНЫЕ ЗАКАЗЫ</span><strong>{session ? String(activeOrders) : '—'}</strong><small>{ordersError ? 'Не удалось обновить' : ordersLoading ? 'Загрузка истории…' : 'По данным сервера'}</small></article>
              <article><span>POCU COINS</span><strong>{!session ? '—' : walletLoading ? '…' : walletError ? '!' : wallet?.hasAccount ? formatCoins(wallet.balance) : '0'}</strong><small>{!session ? 'После входа через Pocu ID' : walletError ? 'Не удалось загрузить баланс' : wallet?.hasAccount ? 'Единый баланс экосистемы' : 'Кошелёк появится после первого начисления'}</small></article>
              <article><span>УВЕДОМЛЕНИЯ</span><strong>—</strong><small>Центр уведомлений не подключён</small></article>
            </div>
            <div className="workspace-lower-grid"><article><span className="section-kicker">ПОСЛЕДНЯЯ АКТИВНОСТЬ</span><h3>{visibleOrders[0] ? 'Заказ №' + visibleOrders[0].publicNumber : 'Пока нет событий'}</h3><p>{visibleOrders[0] ? 'Последний заказ обновлён ' + formatDate(visibleOrders[0].updatedAt) : 'История заказов появится после первого оформления.'}</p><button className="subtle-action" onClick={() => setActive('orders')}>Перейти к заказам ↗</button></article><article><span className="section-kicker">ВАШИ ВОЗМОЖНОСТИ</span><h3>Всё в одном месте</h3><p>Следите за работой, управляйте профилем и используйте бонусы Pocu Coins.</p><button className="subtle-action" onClick={() => setActive('coins')}>О Pocu Coins ↗</button></article></div>
          </> : active === 'orders' ? <div className="workspace-detail orders-detail"><span className="detail-icon">▤</span><span className="section-kicker">ЛИЧНЫЙ КАБИНЕТ / ЗАКАЗЫ</span><h2>Ваши заказы</h2><p>Заявки и их актуальные статусы из Pocu Market.</p>
            {!session ? <div className="workspace-notice"><span>◈</span><div><strong>Войдите через Pocu ID</strong><p>История заказов доступна только владельцу аккаунта.</p>{authConfigured && <button className="subtle-action" onClick={onLogin}>Войти с помощью Pocu ID ↗</button>}</div></div>
            : ordersLoading ? <div className="workspace-notice"><span>◌</span><div><strong>Загружаем заказы</strong><p>Получаем вашу историю с сервера.</p></div></div>
            : ordersError ? <div className="workspace-notice" role="alert"><span>!</span><div><strong>Не удалось загрузить заказы</strong><p>{ordersError}</p><button className="subtle-action" onClick={() => setRetryVersion(value => value + 1)}>Повторить ↻</button></div></div>
            : visibleOrders.length === 0 ? <div className="workspace-notice"><span>✳</span><div><strong>Пока нет заказов</strong><p>Когда вы оформите первую услугу, она появится здесь.</p><button className="subtle-action" onClick={onHome}>Перейти в каталог ↗</button></div></div>
            : <div className="customer-order-list">{visibleOrders.map(order => <article className="customer-order-card" key={order.id}><div className="customer-order-top"><strong>Заказ №{order.publicNumber}</strong><span className={'order-status status-' + order.status}>{ORDER_STATUS_LABELS[order.status] || order.status}</span></div><div className="customer-order-meta"><span>Создан: {formatDate(order.createdAt)}</span><span>Обновлён: {formatDate(order.updatedAt)}</span></div><small>Номер заявки · {order.id.slice(0, 8).toUpperCase()}</small><button className="subtle-action conversation-toggle" onClick={() => setConversationOrderId(current => current === order.id ? null : order.id)}>{conversationOrderId === order.id ? '\u0421\u043a\u0440\u044b\u0442\u044c \u043f\u0435\u0440\u0435\u043f\u0438\u0441\u043a\u0443 \u2191' : '\u041f\u0435\u0440\u0435\u043f\u0438\u0441\u043a\u0430 \u0438 \u0444\u0430\u0439\u043b\u044b \u2197'}</button>{conversationOrderId === order.id && session && <OrderConversation orderId={order.id} accessToken={session.accessToken} />}</article>)}</div>}
          </div>
          : active === 'coins' ? <div className="workspace-detail coins-detail"><span className="detail-icon">✳</span><span className="section-kicker">POCU ECOSYSTEM / REWARDS</span><h2>Баланс Pocu Coins</h2><p>Единый бонусный баланс для продуктов экосистемы Pocu.</p>
            {!session ? <div className="workspace-notice"><span>◈</span><div><strong>Войдите через Pocu ID</strong><p>Баланс и история операций доступны только владельцу аккаунта.</p>{authConfigured && <button className="subtle-action" onClick={onLogin}>Войти с помощью Pocu ID ↗</button>}</div></div>
            : walletLoading ? <div className="workspace-notice"><span>◌</span><div><strong>Загружаем кошелёк</strong><p>Получаем баланс из единого ledger Pocu Coins.</p></div></div>
            : walletError ? <div className="workspace-notice" role="alert"><span>!</span><div><strong>Не удалось загрузить кошелёк</strong><p>{walletError}</p><button className="subtle-action" onClick={() => setRetryVersion(value => value + 1)}>Повторить ↻</button></div></div>
            : wallet?.hasAccount ? <>
              {wallet.status !== 'active' && <div className="admin-access-warning"><span>!</span><div><strong>{wallet.status === 'frozen' ? 'Кошелёк временно заморожен' : 'Кошелёк закрыт'}</strong><p>Операции с балансом сейчас недоступны.</p></div></div>}
              <div className="coins-balance-card"><span>ТЕКУЩИЙ БАЛАНС</span><strong>{formatCoins(wallet.balance)} <small>Pocu Coins</small></strong><p>Общий баланс экосистемы · {wallet.currencyCode}</p></div>
              <div className="account-summary-grid"><article><span>ВСЕГО НАЧИСЛЕНО</span><strong>{formatCoins(wallet.lifetimeEarned)}</strong><small>За всё время</small></article><article><span>ВСЕГО СПИСАНО</span><strong>{formatCoins(wallet.lifetimeSpent)}</strong><small>За всё время</small></article><article><span>СОСТОЯНИЕ</span><strong>{wallet.status === 'active' ? 'Активен' : wallet.status === 'frozen' ? 'Заморожен' : 'Закрыт'}</strong><small>Статус кошелька</small></article></div>
              <div className="workspace-title-row"><div><span className="section-kicker">LEDGER / HISTORY</span><h3>История операций</h3></div></div>
              {wallet.entries.length ? <div className="customer-order-list">{wallet.entries.map(entry => <article className="customer-order-card coin-entry-card" key={entry.id}><div className="customer-order-top"><strong>{coinEntryLabels[entry.type] || entry.type}</strong><strong className={entry.amount < 0 ? 'coin-amount negative' : 'coin-amount positive'}>{entry.amount > 0 ? '+' : ''}{formatCoins(entry.amount)} Pocu Coins</strong></div><div className="customer-order-meta"><span>{entry.sourceProduct}</span><span>{formatDate(entry.createdAt)}</span></div><small>{entry.description || entry.sourceReference || 'Операция в ledger Pocu Coins'} · Баланс после: {formatCoins(entry.balanceAfter)}</small></article>)}</div> : <div className="workspace-notice"><span>✳</span><div><strong>Операций пока нет</strong><p>Все начисления и списания появятся здесь после первой операции.</p></div></div>}
            </> : <div className="workspace-notice"><span>✳</span><div><strong>Кошелёк пока не создан</strong><p>Единый баланс появится после первого подтверждённого начисления. Мы не создаём пустые счета и не показываем фиктивный баланс.</p></div></div>}
          </div>
          : <div className="workspace-detail"><span className="detail-icon">{details[active].icon}</span><span className="section-kicker">ЛИЧНЫЙ КАБИНЕТ / {active.toUpperCase()}</span><h2>{details[active].title}</h2><p>{details[active].description}</p>{active === 'profile' && session && <div className="workspace-notice"><span>◈</span><div>{profile?.picture && <img className="profile-avatar-large" src={profile.picture} alt="Аватар профиля" /> }<strong>{profile?.name || profile?.preferred_username || 'Пользователь Pocu ID'}</strong><p>{profile?.email || 'Email не передан запрошенными scopes'}<br />Имя пользователя: {profile?.preferred_username || 'не указано'}</p><a className="subtle-action" href="https://pocubrand.github.io/pocu-id/dashboard/profile/" target="_blank" rel="noreferrer">Изменить имя и аватар в Pocu ID</a><button className="subtle-action" onClick={onLogout}>Выйти из аккаунта</button></div></div>}<div className="workspace-notice"><span>◷</span><div><strong>{active === 'profile' && session ? 'Данные получены от Pocu ID' : 'Раздел пока не подключён'}</strong><p>{details[active].note}</p></div></div></div>}
        </div>
      </div>
    </section>
  )
}
