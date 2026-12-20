import { useEffect, useMemo, useRef, useState } from 'react'
import { marketApi, type AdminCustomer, type PocuCoinsWallet } from '../lib/api'
import Icon from './Icon'

type Props = { customers: AdminCustomer[]; accessToken: string }

const formatCoins = (value: number) => new Intl.NumberFormat('ru-RU').format(value)
const formatDate = (value: string) => new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
const entryLabels: Record<string, string> = {
  credit: 'Начисление', debit: 'Списание', refund: 'Возврат',
  adjustment: 'Корректировка', reservation_capture: 'Подтверждённое списание',
  reservation_release: 'Освобождение резерва',
}

export default function AdminCoinsWorkspace({ customers, accessToken }: Props) {
  const [selectedSubject, setSelectedSubject] = useState('')
  const [wallet, setWallet] = useState<PocuCoinsWallet | null>(null)
  const [operation, setOperation] = useState<'credit' | 'debit'>('credit')
  const [amount, setAmount] = useState('100')
  const [reason, setReason] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [walletError, setWalletError] = useState('')
  const [success, setSuccess] = useState('')
  const [refresh, setRefresh] = useState(0)
  const idempotencyKey = useRef(crypto.randomUUID())

  const activeSubject = customers.some(customer => customer.pocuSubject === selectedSubject)
    ? selectedSubject
    : customers[0]?.pocuSubject ?? ''
  const selectedCustomer = useMemo(
    () => customers.find(customer => customer.pocuSubject === activeSubject) ?? null,
    [customers, activeSubject],
  )

  useEffect(() => {
    if (!activeSubject) return
    const controller = new AbortController()
    marketApi.getAdminCoinsWallet(activeSubject, accessToken, controller.signal)
      .then(result => { if (!controller.signal.aborted) { setWallet(result.wallet); setWalletError('') } })
      .catch(cause => {
        if (!controller.signal.aborted) {
          setWallet(null)
          setWalletError(cause instanceof Error ? cause.message : 'Не удалось загрузить кошелёк.')
        }
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [activeSubject, accessToken, refresh])

  const submitAdjustment = async () => {
    const numericAmount = Number(amount)
    if (!selectedCustomer) {
      setError('Сначала выберите клиента.')
      return
    }
    if (!Number.isSafeInteger(numericAmount) || numericAmount < 1 || numericAmount > 1000000) {
      setError('Укажите целое количество от 1 до 1 000 000.')
      return
    }
    if (reason.trim().length < 3 || reason.trim().length > 500) {
      setError('Причина должна содержать от 3 до 500 символов.')
      return
    }
    const signedAmount = operation === 'credit' ? numericAmount : -numericAmount
    const actionLabel = operation === 'credit' ? 'начислить' : 'списать'
    if (!window.confirm(`Подтвердить: ${actionLabel} ${formatCoins(numericAmount)} Pocu Coins для выбранного клиента?`)) return

    setSaving(true)
    setError('')
    setSuccess('')
    try {
      const result = await marketApi.adjustAdminCoins(activeSubject, signedAmount, reason.trim(), accessToken, idempotencyKey.current)
      setSuccess(result.entry.replayed ? 'Повторный запрос распознан: операция уже была проведена.' : 'Операция успешно записана в ledger Pocu Coins.')
      setReason('')
      idempotencyKey.current = crypto.randomUUID()
      setLoading(true)
      setRefresh(value => value + 1)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось провести операцию.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="workspace-detail coins-admin-workspace">
      <div className="workspace-title-row">
        <div><span className="section-kicker">POCU ECOSYSTEM / LEDGER CONTROL</span><h2>Управление Pocu Coins</h2><p>Ручные начисления и списания с обязательной причиной и записью в аудит.</p></div>
        <button className="workspace-back" onClick={() => { setError(''); setWalletError(''); setLoading(true); setRefresh(value => value + 1) }} disabled={loading}><Icon name="refresh" size={14} /> Обновить</button>
      </div>
      {!customers.length ? <div className="catalog-empty"><strong>Пока нет клиентов</strong><span>Клиенты появятся после первого входа в Pocu Market.</span></div> : <>
        <label className="coins-admin-field">
          <span>Клиент</span>
          <select value={activeSubject} onChange={event => { setSelectedSubject(event.target.value); idempotencyKey.current = crypto.randomUUID(); setWallet(null); setWalletError(''); setLoading(true); setSuccess(''); setError('') }}>
            {customers.map(customer => <option key={customer.id} value={customer.pocuSubject}>
              {[customer.displayName, customer.username ? '@' + customer.username : '', customer.email].filter(Boolean).join(' · ') || customer.pocuSubject.slice(0, 14)}
            </option>)}
          </select>
        </label>
        {selectedCustomer && <div className="coins-admin-customer">
          <div><strong>{selectedCustomer.displayName || selectedCustomer.username || 'Клиент Pocu ID'}</strong><span>{selectedCustomer.email || (selectedCustomer.username ? '@' + selectedCustomer.username : 'Email не указан')}</span></div>
          <div><small>Текущий баланс</small><strong>{loading ? 'Загрузка…' : formatCoins(wallet?.balance ?? 0) + ' Pocu Coins'}</strong></div>
        </div>}
        {walletError && <div className="admin-access-warning" role="alert"><span>!</span><div><strong>Не удалось загрузить кошелёк</strong><p>{walletError}</p></div></div>}
        {error && <div className="admin-access-warning" role="alert"><span>!</span><div><strong>Операция не выполнена</strong><p>{error}</p></div></div>}
        {success && <div className="workspace-notice"><span><Icon name="check" size={17} /></span><div><strong>{success}</strong></div></div>}
        <div className="coins-admin-adjust">
          <div className="workspace-title-row"><div><span className="section-kicker">MANUAL ADJUSTMENT</span><h3>Изменить баланс</h3></div></div>
          <div className="coins-admin-form-grid">
            <label className="coins-admin-field"><span>Операция</span><select value={operation} onChange={event => { setOperation(event.target.value as 'credit' | 'debit'); idempotencyKey.current = crypto.randomUUID() }}><option value="credit">Начислить</option><option value="debit">Списать</option></select></label>
            <label className="coins-admin-field"><span>Количество Pocu Coins</span><input type="number" min="1" max="1000000" step="1" value={amount} onChange={event => { setAmount(event.target.value); idempotencyKey.current = crypto.randomUUID() }} /></label>
          </div>
          <label className="coins-admin-field"><span>Причина операции</span><textarea rows={3} maxLength={500} value={reason} onChange={event => { setReason(event.target.value); idempotencyKey.current = crypto.randomUUID() }} placeholder="Например: компенсация за задержку заказа" /></label>
          <div className="coins-admin-actions"><small>Операция необратима: исправление выполняется отдельной встречной записью. Лимит одной ручной операции — 1 000 000 Pocu Coins.</small><button className="primary-button" disabled={saving || loading || !selectedCustomer} onClick={() => void submitAdjustment()}>{saving ? 'Проводим…' : operation === 'credit' ? '＋ Подтвердить начисление' : '− Подтвердить списание'}</button></div>
        </div>
        <div className="workspace-title-row coins-admin-history-heading"><div><span className="section-kicker">LEDGER / RECENT ACTIVITY</span><h3>Последние операции</h3></div></div>
        {loading ? <div className="catalog-empty"><strong>Загружаем кошелёк…</strong></div>
          : walletError ? null
          : wallet?.hasAccount && wallet.entries.length ? <div className="customer-order-list">{wallet.entries.map(entry => <article className="customer-order-card coin-entry-card" key={entry.id}>
            <div className="customer-order-top"><strong>{entryLabels[entry.type] || entry.type}</strong><strong className={'coin-amount ' + (entry.amount < 0 ? 'negative' : 'positive')}>{entry.amount > 0 ? '+' : ''}{formatCoins(entry.amount)} Pocu Coins</strong></div>
            <div className="customer-order-meta"><span>{entry.sourceProduct}</span><span>{formatDate(entry.createdAt)}</span></div>
            <small>{entry.description || entry.sourceReference || 'Операция в ledger'} · Баланс после: {formatCoins(entry.balanceAfter)}</small>
          </article>)}</div>
          : <div className="workspace-notice"><span><Icon name="coins" size={17} /></span><div><strong>{wallet?.hasAccount ? 'Операций пока нет' : 'Кошелёк ещё не создан'}</strong><p>{wallet?.hasAccount ? 'Все операции по этому кошельку появятся здесь.' : 'Кошелёк будет создан автоматически при первом начислении.'}</p></div></div>}
      </>}
    </div>
  )
}
