import { useState, type FormEvent } from 'react'
import { marketApi, MarketApiError, serviceCoverUrl } from '../lib/api'
import type { OrderAnswerValue } from '../lib/api'
import type { MarketService, ServiceField } from '../types/market'
import type { PocuSession } from '../lib/pocuId'
import Icon from './Icon'

type Props = { service: MarketService; session: PocuSession | null; onLogin: () => void; onBack: () => void }
type Answers = Record<string, OrderAnswerValue>

function optionValue(option: { label: string; value: string } | string) { return typeof option === 'string' ? option : option.value }
function optionLabel(option: { label: string; value: string } | string) { return typeof option === 'string' ? option : option.label }

function isSecureCloudUrl(value: string) {
  try {
    const url = new URL(value.trim())
    return url.protocol === 'https:' && url.hostname.includes('.') && !url.username && !url.password
  } catch {
    return false
  }
}

export default function ServiceOrderForm({ service, session, onLogin, onBack }: Props) {
  const [answers, setAnswers] = useState<Answers>({})
  const [customerNote, setCustomerNote] = useState('')
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID())
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  const updateAnswer = (key: string, value: OrderAnswerValue) => {
    setAnswers(current => ({ ...current, [key]: value }))
    setIdempotencyKey(crypto.randomUUID())
    setError('')
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!session) { onLogin(); return }
    for (const field of service.fields.filter(item => item.type === 'file')) {
      const value = answers[field.key]
      if ((typeof value !== 'string' || !value.trim()) && field.required) {
        setError('Добавьте ссылку на облачный файл в поле «' + field.label + '».')
        return
      }
      if (typeof value === 'string' && value.trim() && !isSecureCloudUrl(value)) {
        setError('Для поля «' + field.label + '» нужна корректная HTTPS-ссылка на файл в облачном хранилище.')
        return
      }
    }
    setSubmitting(true)
    setError('')
    try {
      const result = await marketApi.createOrder({
        serviceId: service.id,
        answers: service.fields.map(field => ({ fieldKey: field.key, value: answers[field.key] ?? null })),
        customerNote: customerNote.trim() || undefined,
        idempotencyKey,
      }, { accessToken: session.accessToken })
      setSuccess('Заявка №' + result.order.publicNumber + ' успешно создана.')
    } catch (cause) {
      setError(cause instanceof MarketApiError ? cause.message : 'Не удалось отправить заявку. Попробуйте ещё раз.')
    } finally {
      setSubmitting(false)
    }
  }

  const renderField = (field: ServiceField) => {
    const value = answers[field.key]
    const common = { id: field.key, required: field.required, disabled: submitting }
    const label = <label htmlFor={field.key}>{field.label}{field.required && <span className="required-mark"> *</span>}</label>
    const help = field.helpText ? <small className="form-field-help">{field.helpText}</small> : null
    if (field.type === 'file') return <div className="order-form-field" key={field.key}>{label}<input {...common} type="url" inputMode="url" autoComplete="url" placeholder="https://drive.google.com/... или https://disk.yandex.ru/..." value={typeof value === 'string' ? value : ''} maxLength={2048} onChange={event => updateAnswer(field.key, event.target.value || null)} /><small className="form-field-help">Вставьте ссылку с доступом для просмотра или скачивания. Подойдут Google Drive, Яндекс Диск, Dropbox, OneDrive и другие HTTPS-хранилища.</small>{help}</div>
    if (field.type === 'textarea') return <div className="order-form-field" key={field.key}>{label}<textarea {...common} placeholder={field.placeholder || undefined} value={typeof value === 'string' ? value : ''} maxLength={field.maxLength} minLength={typeof field.validation?.minLength === 'number' ? field.validation.minLength : undefined} onChange={event => updateAnswer(field.key, event.target.value)} />{help}</div>
    if (field.type === 'checkbox') return <div className="order-form-field checkbox-field" key={field.key}><label><input {...common} type="checkbox" checked={value === true} onChange={event => updateAnswer(field.key, event.target.checked)} />{field.label}{field.required && <span className="required-mark"> *</span>}</label>{help}</div>
    if (field.type === 'select') return <div className="order-form-field" key={field.key}>{label}<select {...common} value={typeof value === 'string' ? value : ''} onChange={event => updateAnswer(field.key, event.target.value)}><option value="">Выберите вариант</option>{(field.options ?? []).map(option => <option key={optionValue(option)} value={optionValue(option)}>{optionLabel(option)}</option>)}</select>{help}</div>
    if (field.type === 'multiselect') return <div className="order-form-field" key={field.key}>{label}<select {...common} multiple size={Math.min(Math.max((field.options ?? []).length, 2), 6)} value={Array.isArray(value) ? value : []} onChange={event => updateAnswer(field.key, Array.from(event.target.selectedOptions, option => option.value))}>{(field.options ?? []).map(option => <option key={optionValue(option)} value={optionValue(option)}>{optionLabel(option)}</option>)}</select><small className="form-field-help">Можно выбрать несколько вариантов: на компьютере удерживайте Ctrl (или ⌘ на Mac), на телефоне коснитесь нужных пунктов.</small>{help}</div>
    const inputType = field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : field.type === 'url' ? 'url' : 'text'
    return <div className="order-form-field" key={field.key}>{label}<input {...common} type={inputType} placeholder={field.placeholder || undefined} value={value === null || value === undefined ? '' : String(value)} maxLength={field.maxLength} min={typeof field.validation?.min === 'number' ? field.validation.min : undefined} max={typeof field.validation?.max === 'number' ? field.validation.max : undefined} minLength={typeof field.validation?.minLength === 'number' ? field.validation.minLength : undefined} onChange={event => updateAnswer(field.key, field.type === 'number' ? (event.target.value === '' ? null : Number(event.target.value)) : event.target.value)} />{help}</div>
  }

  return <section className="workspace-view order-form-view">
    <div className="workspace-heading"><div><span className="section-kicker">POCU MARKET / ОФОРМЛЕНИЕ</span><h1>Новая заявка<span>.</span></h1><p>Заполните параметры услуги — команда получит заявку в работу.</p></div><button className="workspace-back" onClick={onBack}><Icon name="arrow-left" size={15} /> Назад к каталогу</button></div>
    <div className="order-form-layout">
      <form className="service-order-form" onSubmit={submit}>
        <div className="order-form-service"><div className="order-form-service-layout">{service.coverPath && <img className="order-form-cover" src={serviceCoverUrl(service.coverPath)} alt={`Обложка услуги «${service.title}»`} />}<div className="order-form-service-info"><span className="section-kicker">ВЫБРАННАЯ УСЛУГА</span><h2>{service.title}</h2><p>{service.summary || service.description}</p><div className="order-service-facts"><div><small>Стоимость</small><strong>{service.priceFromMinor === null ? 'Уточняется' : service.priceFromMinor === 0 ? 'Бесплатно' : new Intl.NumberFormat('ru-RU', { style: 'currency', currency: service.currency }).format(service.priceFromMinor / 100)}</strong></div><div><small>Срок выполнения</small><strong>{service.estimatedDays ? `От ${service.estimatedDays} дн.` : 'Уточняется'}</strong></div></div></div></div></div>
        {service.fields.length > 0 ? <div className="order-form-fields">{service.fields.map(renderField)}</div> : <div className="workspace-notice"><span><Icon name="sparkles" size={17} /></span><div><strong>Дополнительные параметры не требуются</strong><p>Можно отправить заявку сразу.</p></div></div>}
        <div className="order-form-field"><label htmlFor="customer-note">Комментарий к заказу</label><textarea id="customer-note" value={customerNote} maxLength={4000} onChange={event => { setCustomerNote(event.target.value); setIdempotencyKey(crypto.randomUUID()) }} placeholder="Дополнительные детали, пожелания или контекст задачи…" /></div>
        {!session && <div className="workspace-notice"><span><Icon name="user" size={17} /></span><div><strong>Для отправки заявки нужен Pocu ID</strong><p>Войдите в единую учётную запись Pocu. Данные формы сохранятся только после отправки.</p><button type="button" className="subtle-action" onClick={onLogin}>Войти с помощью Pocu ID <Icon name="arrow-up-right" size={14} /></button></div></div>}
        {error && <div className="admin-access-warning" role="alert"><span><Icon name="shield" size={17} /></span><div><strong>Не удалось отправить заявку</strong><p>{error}</p></div></div>}
        {success && <div className="workspace-notice"><span><Icon name="check" size={17} /></span><div><strong>{success}</strong><p>Заявка сохранена на сервере и появится в разделе «Мои заказы».</p></div></div>}
        <button className="primary-button order-submit-button" type="submit" disabled={!session || submitting || Boolean(success)}>{submitting ? 'Отправляем…' : success ? <>Заявка отправлена <Icon name="check" size={15} /></> : <>Отправить заявку <Icon name="arrow-up-right" size={15} /></>}</button>
      </form>
      <aside className="order-form-aside"><span className="section-kicker">ВАЖНО</span><h3>Как это работает</h3><ol><li>Вы отправляете заявку с описанием задачи.</li><li>Команда Pocu Market проверяет детали и условия.</li><li>Статус заказа появится в личном кабинете.</li></ol><p>Стоимость и сроки подтверждаются по условиям выбранной услуги. Материалы передаются по HTTPS-ссылкам на облачные хранилища; проверьте, что у команды есть доступ.</p></aside>
    </div>
  </section>
}
