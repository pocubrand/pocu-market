import { useEffect, useState } from 'react'
import Icon from './Icon'
import { marketApi, type PocuCoinsProductClient } from '../lib/api'

const dateLabel = (value: string | null) => value
  ? new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
  : 'Ещё не использовался'

export default function AdminCoinsClientsWorkspace({ accessToken }: { accessToken: string }) {
  const [clients, setClients] = useState<PocuCoinsProductClient[]>([])
  const [productKey, setProductKey] = useState('')
  const [name, setName] = useState('')
  const [issuedKey, setIssuedKey] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const load = () => {
    setLoading(true)
    setError('')
    marketApi.getAdminCoinsClients(accessToken)
      .then(result => setClients(result.clients))
      .catch(cause => setError(cause instanceof Error ? cause.message : 'Не удалось загрузить интеграции.'))
      .finally(() => setLoading(false))
  }
  useEffect(() => {
    let alive = true
    marketApi.getAdminCoinsClients(accessToken)
      .then(result => { if (alive) setClients(result.clients) })
      .catch(cause => { if (alive) setError(cause instanceof Error ? cause.message : 'Не удалось загрузить интеграции.') })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [accessToken])

  const create = async () => {
    const key = productKey.trim().toLowerCase()
    if (!/^[a-z0-9][a-z0-9_-]{2,63}$/.test(key)) { setError('Ключ продукта: 3–64 символа, латиница, цифры, дефис или подчёркивание.'); return }
    if (name.trim().length < 3 || name.trim().length > 100) { setError('Название должно содержать от 3 до 100 символов.'); return }
    setSaving(true); setError(''); setNotice(''); setIssuedKey('')
    try {
      const result = await marketApi.createAdminCoinsClient(key, name.trim(), accessToken)
      setIssuedKey(result.apiKey)
      setProductKey(''); setName('')
      setNotice('Интеграция создана. Секретный ключ показан один раз — сохраните его в серверных секретах подключаемого продукта.')
      load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось создать интеграцию.')
    } finally { setSaving(false) }
  }
  const toggle = async (client: PocuCoinsProductClient) => {
    const action = client.isActive ? 'отключить' : 'включить'
    if (!window.confirm('Подтвердить: ' + action + ' API-доступ для ' + client.name + '?')) return
    setSaving(true); setError(''); setNotice('')
    try {
      await marketApi.setAdminCoinsClientStatus(client.productKey, !client.isActive, accessToken)
      setNotice(client.isActive ? 'API-доступ отключён.' : 'API-доступ включён.')
      load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось изменить доступ.')
    } finally { setSaving(false) }
  }
  const rotate = async (client: PocuCoinsProductClient) => {
    if (!window.confirm('Перевыпустить ключ для ' + client.name + '? Старый ключ перестанет работать немедленно.')) return
    setSaving(true); setError(''); setNotice(''); setIssuedKey('')
    try {
      const result = await marketApi.rotateAdminCoinsClientKey(client.productKey, accessToken)
      setIssuedKey(result.apiKey)
      setNotice('Ключ перевыпущен. Обновите секрет в подключённом продукте: старый ключ уже недействителен.')
      load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось перевыпустить ключ.')
    } finally { setSaving(false) }
  }
  const copyKey = async () => {
    try { await navigator.clipboard.writeText(issuedKey); setNotice('API-ключ скопирован.') }
    catch { setNotice('Автоматическое копирование недоступно. Выделите и скопируйте ключ вручную.') }
  }

  return (
    <div className="workspace-detail coins-admin-workspace">
      <div className="workspace-title-row">
        <div><span className="section-kicker">POCU ECOSYSTEM / SERVER INTEGRATIONS</span><h2>API-интеграции Pocu Coins</h2><p>Управление серверным доступом продуктов экосистемы к бонусным событиям.</p></div>
        <button className="workspace-back" onClick={load} disabled={loading || saving}><Icon name="refresh" size={14} /> Обновить</button>
      </div>
      <div className="coins-rule-info"><strong>Только серверный доступ</strong><p>Ключ нельзя помещать во frontend, публичный репозиторий или VITE-переменные. Храните его только в серверных secrets подключённого продукта. База хранит SHA-256 хеш, а полный ключ показывается только при создании или перевыпуске.</p></div>
      {error && <div className="admin-access-warning" role="alert"><span>!</span><div><strong>Операция не выполнена</strong><p>{error}</p></div></div>}
      {notice && <div className="workspace-notice"><span><Icon name="check" size={17} /></span><div><strong>{notice}</strong></div></div>}
      {issuedKey && <div className="coins-issued-key"><div><strong>Новый API-ключ</strong><p>Скопируйте его сейчас. После закрытия этого блока восстановить исходное значение будет невозможно.</p></div><code>{issuedKey}</code><div className="workspace-heading-actions"><button className="workspace-back" onClick={() => void copyKey()}>Копировать ключ</button><button className="workspace-back" onClick={() => setIssuedKey('')}>Скрыть</button></div></div>}
      <div className="coins-admin-adjust">
        <div className="workspace-title-row"><div><span className="section-kicker">REGISTER PRODUCT</span><h3>Подключить продукт</h3></div></div>
        <div className="coins-admin-form-grid">
          <label className="coins-admin-field"><span>Системный ключ продукта</span><input value={productKey} maxLength={64} onChange={event => setProductKey(event.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '-'))} placeholder="pocu-music" /></label>
          <label className="coins-admin-field"><span>Название продукта</span><input value={name} maxLength={100} onChange={event => setName(event.target.value)} placeholder="Pocu Music" /></label>
        </div>
        <div className="coins-admin-actions"><small>Создание выдаёт новый секрет. Сам продукт должен отправлять события только со своего backend.</small><button className="primary-button" disabled={saving} onClick={() => void create()}>{saving ? 'Создаём…' : '＋ Создать API-ключ'}</button></div>
      </div>
      <div className="workspace-title-row coins-admin-history-heading"><div><span className="section-kicker">CONNECTED PRODUCTS</span><h3>Подключённые продукты</h3></div></div>
      {loading ? <div className="catalog-empty"><strong>Загружаем интеграции…</strong></div> : clients.length ? <div className="admin-orders-list">{clients.map(client => <article className="admin-order-row" key={client.id}>
        <div className="admin-order-main"><strong>{client.name}</strong><span>{client.productKey} · {client.keyPrefix}…</span><small>{client.isActive ? 'Доступ включён' : 'Доступ отключён'} · Последнее использование: {dateLabel(client.lastUsedAt)}</small></div>
        <div className="admin-order-meta"><button className="workspace-back" disabled={saving} onClick={() => void toggle(client)}>{client.isActive ? 'Отключить' : 'Включить'}</button><button className="workspace-back" disabled={saving} onClick={() => void rotate(client)}>Перевыпустить ключ</button></div>
      </article>)}</div> : <div className="catalog-empty"><strong>Интеграций пока нет</strong><span>Создайте отдельный API-ключ для каждого продукта, которому нужно отправлять бонусные события.</span></div>}
      <div className="coins-rule-info"><strong>Событие API: order_completed</strong><p>POST /v1/coins/events принимает Pocu ID subject и уникальный sourceReference. Сумму клиент не задаёт: сервер сам применяет подходящие активные правила. Повтор события с тем же источником не создаёт второе начисление.</p></div>
    </div>
  )
}
