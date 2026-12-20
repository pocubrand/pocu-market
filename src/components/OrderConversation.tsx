import { useEffect, useState } from 'react'
import Icon from './Icon'
import { marketApi, MarketApiError, type OrderMessage } from '../lib/api'

type Props = { orderId: string; accessToken: string; isAdmin?: boolean }
type ConversationState = { key: string; messages: OrderMessage[]; error: string; loading: boolean }

function MessageBody({ value }: { value: string }) {
  const parts = value.split(/(https:\/\/[^\s]+)/g)
  return <>{parts.map((part, index) => {
    if (!part.startsWith('https://')) return <span key={index}>{part}</span>
    const url = part.replace(/[),.!?]+$/, '')
    const suffix = part.slice(url.length)
    try {
      const parsed = new URL(url)
      if (parsed.protocol !== 'https:' || !parsed.hostname) return <span key={index}>{part}</span>
      return <span key={index}><a href={url} target="_blank" rel="noopener noreferrer">{url}</a>{suffix}</span>
    } catch {
      return <span key={index}>{part}</span>
    }
  })}</>
}

function formatMessageDate(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? 'Дата неизвестна'
    : new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'short' }).format(date)
}

export default function OrderConversation({ orderId, accessToken, isAdmin = false }: Props) {
  const requestKey = orderId + ':' + accessToken + ':' + String(isAdmin)
  const [state, setState] = useState<ConversationState | null>(null)
  const [draft, setDraft] = useState('')
  const [isInternal, setIsInternal] = useState(false)
  const [sending, setSending] = useState(false)
  const [retryVersion, setRetryVersion] = useState(0)
  const current = state?.key === requestKey ? state : null
  const messages = current?.messages ?? []
  const loading = !current || current.loading
  const error = current?.error ?? ''

  useEffect(() => {
    let alive = true
    marketApi.getOrderMessages(orderId, accessToken, isAdmin)
      .then(result => {
        if (alive) setState({ key: requestKey, messages: result.messages, error: '', loading: false })
      })
      .catch(cause => {
        if (alive) setState({
          key: requestKey,
          messages: [],
          error: cause instanceof MarketApiError ? cause.message : 'Не удалось загрузить переписку.',
          loading: false,
        })
      })
    return () => { alive = false }
  }, [orderId, accessToken, isAdmin, requestKey, retryVersion])

  const send = async () => {
    const body = draft.trim()
    if (!body || sending || body.length > 5000 || loading) return
    setSending(true)
    setState(currentState => currentState?.key === requestKey
      ? { ...currentState, error: '' }
      : currentState)
    try {
      const result = await marketApi.sendOrderMessage(orderId, body, accessToken, isAdmin, isAdmin && isInternal)
      setState(currentState => currentState?.key === requestKey
        ? { ...currentState, messages: [...currentState.messages, result.message] }
        : currentState)
      setDraft('')
      setIsInternal(false)
    } catch (cause) {
      setState(currentState => currentState?.key === requestKey
        ? { ...currentState, error: cause instanceof MarketApiError ? cause.message : 'Не удалось отправить сообщение.' }
        : currentState)
    } finally {
      setSending(false)
    }
  }

  return <section className="order-conversation" aria-label="Переписка по заказу">
    <div className="order-conversation-heading"><strong>Переписка по заказу</strong><small>Ссылки на файлы отправляйте прямо в сообщениях.</small></div>
    {loading ? <p className="conversation-muted" role="status">Загружаем переписку…</p>
      : messages.length ? <div className="conversation-messages" aria-live="polite">{messages.map(message => <article className={'conversation-message' + (message.isInternal ? ' internal' : '')} key={message.id}>
        <div className="conversation-message-meta"><strong>{message.isInternal ? 'Внутренняя заметка' : message.isOwn ? 'Вы' : isAdmin ? 'Клиент' : 'Команда Pocu'}</strong><time dateTime={message.createdAt}>{formatMessageDate(message.createdAt)}</time></div>
        <p><MessageBody value={message.body} /></p>
      </article>)}</div>
      : !error ? <p className="conversation-muted">Сообщений пока нет. Здесь можно обсудить заказ и обменяться ссылками на материалы.</p> : null}
    {error && <div className="conversation-error" role="alert"><span>{error}</span><button type="button" className="subtle-action" onClick={() => setRetryVersion(value => value + 1)}>Повторить загрузку <Icon name="refresh" size={14} /></button></div>}
    <textarea value={draft} maxLength={5000} rows={3} disabled={loading || sending || Boolean(error)} onChange={event => setDraft(event.target.value)} placeholder="Сообщение или HTTPS-ссылка на файл в облаке…" />
    {isAdmin && <label className="conversation-internal-toggle"><input type="checkbox" checked={isInternal} disabled={loading || sending || Boolean(error)} onChange={event => setIsInternal(event.target.checked)} /> Только внутренняя заметка (клиент её не увидит)</label>}
    <div className="conversation-actions"><small>{draft.length}/5000</small><button className="primary-button" type="button" disabled={loading || Boolean(error) || !draft.trim() || sending} onClick={() => void send()}>{sending ? 'Отправляем…' : 'Отправить сообщение <Icon name="arrow-up-right" size={15} />'}</button></div>
  </section>
}
