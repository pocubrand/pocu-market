import { useEffect, useState } from 'react'
import Icon from './Icon'
import { marketApi, type PocuCoinsRule } from '../lib/api'

type RuleForm = {
  ruleKey: string
  name: string
  description: string
  amount: string
  isActive: boolean
  startsAt: string
  endsAt: string
}
const emptyForm = (): RuleForm => ({ ruleKey: '', name: '', description: '', amount: '100', isActive: true, startsAt: '', endsAt: '' })
const dateInput = (value: string | null) => { if (!value) return ''; const date = new Date(value); return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16) }
const dateLabel = (value: string | null) => value ? new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : 'Без ограничения'

export default function AdminCoinsRulesWorkspace({ accessToken }: { accessToken: string }) {
  const [rules, setRules] = useState<PocuCoinsRule[]>([])
  const [form, setForm] = useState<RuleForm>(emptyForm)
  const [editingKey, setEditingKey] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  const load = () => {
    setLoading(true)
    setError('')
    marketApi.getAdminCoinsRules(accessToken)
      .then(result => setRules(result.rules))
      .catch(cause => setError(cause instanceof Error ? cause.message : 'Не удалось загрузить правила.'))
      .finally(() => setLoading(false))
  }
  useEffect(() => {
    let alive = true
    marketApi.getAdminCoinsRules(accessToken)
      .then(result => { if (alive) setRules(result.rules) })
      .catch(cause => { if (alive) setError(cause instanceof Error ? cause.message : 'Не удалось загрузить правила.') })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [accessToken])

  const startEdit = (rule: PocuCoinsRule) => {
    setEditingKey(rule.ruleKey)
    setForm({ ruleKey: rule.ruleKey, name: rule.name, description: rule.description ?? '', amount: String(rule.amount), isActive: rule.isActive, startsAt: dateInput(rule.startsAt), endsAt: dateInput(rule.endsAt) })
    setError('')
    setSuccess('')
  }
  const cancelEdit = () => { setEditingKey(null); setForm(emptyForm()); setError(''); setSuccess('') }
  const save = async () => {
    const amount = Number(form.amount)
    if (!/^[a-z0-9][a-z0-9_-]{2,63}$/.test(form.ruleKey)) { setError('Ключ: 3–64 символа, латиница, цифры, дефис или подчёркивание.'); return }
    if (form.name.trim().length < 3 || form.name.trim().length > 100) { setError('Название должно содержать от 3 до 100 символов.'); return }
    if (!Number.isSafeInteger(amount) || amount < 1 || amount > 1000000) { setError('Количество должно быть от 1 до 1 000 000 целых Pocu Coins.'); return }
    if (form.description.length > 500) { setError('Описание не должно превышать 500 символов.'); return }
    if (form.startsAt && form.endsAt && new Date(form.endsAt) <= new Date(form.startsAt)) { setError('Дата окончания должна быть позже даты начала.'); return }
    setSaving(true); setError(''); setSuccess('')
    try {
      await marketApi.saveAdminCoinsRule({
        ruleKey: form.ruleKey.trim(), name: form.name.trim(), description: form.description.trim(),
        amount, isActive: form.isActive,
        startsAt: form.startsAt ? new Date(form.startsAt).toISOString() : null,
        endsAt: form.endsAt ? new Date(form.endsAt).toISOString() : null,
        event: 'order_completed',
      }, accessToken)
      setSuccess(editingKey ? 'Правило обновлено.' : 'Правило создано.')
      setEditingKey(null)
      setForm(emptyForm())
      load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось сохранить правило.')
    } finally { setSaving(false) }
  }

  return (
    <div className="workspace-detail coins-admin-workspace">
      <div className="workspace-title-row">
        <div><span className="section-kicker">POCU ECOSYSTEM / REWARD AUTOMATION</span><h2>Бонусные правила</h2><p>Автоматическое начисление Pocu Coins по событиям продуктов экосистемы.</p></div>
        <button className="workspace-back" onClick={load} disabled={loading}><Icon name="refresh" size={14} /> Обновить</button>
      </div>
      <div className="coins-rule-info"><strong>Событие: заказ завершён</strong><p>Когда заказ Pocu Market впервые переводится в статус «Завершён», активные правила начисляют бонус выбранному клиенту. Повторный запрос не создаёт повторное начисление. Правила можно ограничить по времени и временно отключать.</p></div>
      {error && <div className="admin-access-warning" role="alert"><span>!</span><div><strong>Не удалось выполнить действие</strong><p>{error}</p></div></div>}
      {success && <div className="workspace-notice"><span><Icon name="check" size={17} /></span><div><strong>{success}</strong></div></div>}
      <div className="coins-admin-adjust">
        <div className="workspace-title-row"><div><span className="section-kicker">RULE CONFIGURATION</span><h3>{editingKey ? 'Редактировать правило' : 'Новое правило'}</h3></div></div>
        <div className="coins-admin-form-grid">
          <label className="coins-admin-field"><span>Системный ключ</span><input value={form.ruleKey} disabled={Boolean(editingKey)} maxLength={64} onChange={event => setForm(current => ({ ...current, ruleKey: event.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '-') }))} placeholder="order-completed-bonus" /></label>
          <label className="coins-admin-field"><span>Название</span><input value={form.name} maxLength={100} onChange={event => setForm(current => ({ ...current, name: event.target.value }))} placeholder="Бонус за завершённый заказ" /></label>
          <label className="coins-admin-field"><span>Количество Pocu Coins</span><input type="number" min="1" max="1000000" step="1" value={form.amount} onChange={event => setForm(current => ({ ...current, amount: event.target.value }))} /></label>
          <label className="coins-admin-field"><span>Событие</span><input value="Заказ Pocu Market завершён" disabled /></label>
          <label className="coins-admin-field"><span>Начало действия (необязательно)</span><input type="datetime-local" value={form.startsAt} onChange={event => setForm(current => ({ ...current, startsAt: event.target.value }))} /></label>
          <label className="coins-admin-field"><span>Окончание действия (необязательно)</span><input type="datetime-local" value={form.endsAt} onChange={event => setForm(current => ({ ...current, endsAt: event.target.value }))} /></label>
        </div>
        <label className="coins-admin-field"><span>Описание</span><textarea rows={2} maxLength={500} value={form.description} onChange={event => setForm(current => ({ ...current, description: event.target.value }))} placeholder="Краткое объяснение, за что начисляется бонус." /></label>
        <label className="checkbox-field"><input type="checkbox" checked={form.isActive} onChange={event => setForm(current => ({ ...current, isActive: event.target.checked }))} />Правило активно</label>
        <div className="coins-admin-actions"><small>Ключ правила остаётся постоянным для сохранения истории и защиты от повторных начислений.</small><div className="workspace-heading-actions"><button className="workspace-back" onClick={cancelEdit}>Очистить</button><button className="primary-button" disabled={saving} onClick={() => void save()}>{saving ? 'Сохраняем…' : editingKey ? 'Сохранить изменения' : 'Создать правило'}</button></div></div>
      </div>
      <div className="workspace-title-row coins-admin-history-heading"><div><span className="section-kicker">ACTIVE / INACTIVE RULES</span><h3>Настроенные правила</h3></div></div>
      {loading ? <div className="catalog-empty"><strong>Загружаем правила…</strong></div> : rules.length ? <div className="admin-orders-list">{rules.map(rule => <article className="admin-order-row" key={rule.id}>
        <div className="admin-order-main"><strong>{rule.name}</strong><span>{rule.ruleKey} · +{new Intl.NumberFormat('ru-RU').format(rule.amount)} Pocu Coins</span><small>{rule.description || 'Без описания'} · {rule.isActive ? 'Включено' : 'Отключено'}</small><small>Период: {dateLabel(rule.startsAt)} — {dateLabel(rule.endsAt)}</small></div>
        <div className="admin-order-meta"><span className={rule.isActive ? 'coins-rule-status active' : 'coins-rule-status'}>{rule.isActive ? 'Активно' : 'Выключено'}</span><button className="workspace-back" onClick={() => startEdit(rule)}>Настроить</button></div>
      </article>)}</div> : <div className="catalog-empty"><strong>Правил пока нет</strong><span>Создайте первое правило, чтобы начислять бонусы за завершённые заказы.</span></div>}
    </div>
  )
}
