import { useEffect, useState } from 'react'
import './App.css'
import AccountWorkspace from './components/AccountWorkspace'
import AdminWorkspace from './components/AdminWorkspace'
import ServiceOrderForm from './components/ServiceOrderForm'
import { marketApi, serviceCoverUrl, type PublicCatalogResponse } from './lib/api'
import { beginPocuIdLogin, completePocuIdCallback, isPocuIdConfigured, restorePocuIdSession, logoutPocuId, type PocuSession } from './lib/pocuId'

type View = 'home' | 'catalog' | 'account' | 'admin' | 'order'
const currentYear = new Date().getFullYear()
const benefits = [
  { number: '01', title: 'Понятный процесс', text: 'Все детали заказа, условия и этапы работы собраны в одном месте.' },
  { number: '02', title: 'Прозрачность', text: 'Стоимость и сроки будут указаны в карточке каждой опубликованной услуги.' },
  { number: '03', title: 'Личный контроль', text: 'Следите за статусом заказа и общайтесь с исполнителем в личном кабинете.' },
]

function App() {
  const [view, setView] = useState<View>('home')
  const [session, setSession] = useState<PocuSession | null>(null)
  const [authError, setAuthError] = useState('')
  const authConfigured = isPocuIdConfigured()
  const [selectedService, setSelectedService] = useState<PublicCatalogResponse['services'][number] | null>(null)
  const [catalog, setCatalog] = useState<PublicCatalogResponse>({ categories: [], services: [] })
  const [catalogLoading, setCatalogLoading] = useState(true)
  const [catalogError, setCatalogError] = useState('')
  const [adminAccess, setAdminAccess] = useState<{ subject: string; token: string; isAdmin: boolean } | null>(null)

  useEffect(() => {
    let active = true
    completePocuIdCallback()
      .then(async result => { if (!active) return; if (result) { setSession(result); setView('account') } else { setSession(await restorePocuIdSession()) } })
      .catch(error => { if (active) { setAuthError(error instanceof Error ? error.message : 'Ошибка авторизации Pocu ID'); setView('account') } })
    return () => { active = false }
  }, [])

  useEffect(() => {
    let active = true
    marketApi.getPublicCatalog()
      .then(data => { if (active) setCatalog(data) })
      .catch(error => { if (active) setCatalogError(error instanceof Error ? error.message : 'Catalog request failed.') })
      .finally(() => { if (active) setCatalogLoading(false) })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!session) return
    let active = true
    marketApi.getAdminAccess(session.accessToken)
      .then(result => { if (active) setAdminAccess({ subject: session.profile.sub, token: session.accessToken, isAdmin: result.isAdmin }) })
      .catch(() => { if (active) setAdminAccess({ subject: session.profile.sub, token: session.accessToken, isAdmin: false }) })
    return () => { active = false }
  }, [session])

  const isAdmin = Boolean(session && adminAccess?.subject === session.profile.sub && adminAccess.token === session.accessToken && adminAccess.isAdmin)

  const go = (next: View) => { setView(next); window.scrollTo({ top: 0, behavior: 'smooth' }) }
  const login = async () => {
    setAuthError('')
    try { await beginPocuIdLogin() }
    catch (error) { setAuthError(error instanceof Error ? error.message : 'Не удалось начать вход через Pocu ID'); go('account') }
  }
  const logout = () => { logoutPocuId(); setSession(null); setAuthError('') }

  return (
    <main className="app-shell">
      <header className="topbar">
        <button className="brand" onClick={() => go('home')} aria-label="Pocu Market — главная">
          <span className="brand-mark">p</span><span>pocu<span className="brand-light">market</span></span>
        </button>
        <nav className="desktop-nav" aria-label="Основная навигация">
          <button className={view === 'home' ? 'nav-link active' : 'nav-link'} onClick={() => go('home')}>Главная</button>
          <button className={view === 'catalog' ? 'nav-link active' : 'nav-link'} onClick={() => go('catalog')}>Каталог</button>
          <button className={view === 'account' ? 'nav-link active' : 'nav-link'} onClick={() => go('account')}>Личный кабинет</button>
          <a className="nav-link" href="#about" onClick={() => setView('home')}>О проекте</a>
        </nav>
        <button className="login-button" onClick={() => { go('account'); if (!session && authConfigured) void login() }}>
          <span>{session ? 'Аккаунт Pocu ID' : 'Войти с Pocu ID'}</span><span aria-hidden="true">↗</span>
        </button>
      </header>

      {view === 'home' ? (
        <>
          <section className="hero-section">
            <div className="hero-copy">
              <div className="eyebrow"><span className="eyebrow-dot" /> ЭКОСИСТЕМА POCU</div>
              <h1>Идеи заслуживают<br /><span>сильной реализации.</span></h1>
              <p className="hero-description">Pocu Market — пространство цифровых и творческих услуг. Выберите направление, расскажите о своей задаче и следите за результатом в одном месте.</p>
              <div className="hero-actions">
                <button className="primary-button" onClick={() => go('catalog')}>Исследовать услуги <span>↗</span></button>
                <a className="text-button" href="#about">Узнать о проекте <span>↓</span></a>
              </div>
              <div className="hero-footnote"><span className="tiny-orbit" /> Единое пространство. Персональный подход.</div>
            </div>
            <div className="hero-art" aria-label="Абстрактная композиция Pocu Market">
              <div className="art-grid" /><div className="orbit orbit-one" /><div className="orbit orbit-two" />
              <div className="glass-panel panel-back"><span>POCU / CREATIVE</span><i>✳</i></div>
              <div className="glass-panel panel-main">
                <div className="panel-top"><span className="panel-dot" /> MARKET / 001</div>
                <div className="monogram">p<span>.</span></div>
                <div className="panel-bottom"><span>MADE FOR<br />WHAT'S NEXT</span><b>↗</b></div>
              </div>
              <div className="floating-chip chip-top">DIGITAL SERVICES <span>✦</span></div>
              <div className="floating-chip chip-bottom"><span className="chip-pulse" /> YOUR NEXT IDEA</div>
              <div className="art-glow" />
            </div>
            <div className="hero-index"><span>01</span><span className="index-line" /><span>POCU MARKET</span></div>
          </section>
          <section className="intro-strip" id="about">
            <span className="section-kicker">01 / О ПРОЕКТЕ</span>
            <p>Не просто каталог услуг.<br /><span>Новая точка взаимодействия</span> с Pocu.</p>
            <span className="intro-note">От первого запроса<br />до готового результата.</span>
          </section>
          <section className="section-block" id="categories">
            <div className="section-heading">
              <div><span className="section-kicker">02 / НАПРАВЛЕНИЯ</span><h2>Найдите своё<br /><em>направление.</em></h2></div>
              <p>Категории и предложения появляются здесь по мере публикации. Мы не публикуем выдуманные услуги — только реальные предложения Pocu.</p>
            </div>
            <div className="category-empty">
              <div className="empty-symbol">✳</div>
              <div><strong>Каталог формируется</strong><span>Скоро здесь появятся доступные направления и услуги.</span></div>
              <button onClick={() => go('catalog')} aria-label="Открыть каталог">↗</button>
            </div>
          </section>
          <section className="benefits-section">
            <div className="section-heading compact"><div><span className="section-kicker">03 / ПРИНЦИПЫ POCU</span><h2>Сервис, в котором<br /><em>всё на своих местах.</em></h2></div></div>
            <div className="benefit-grid">{benefits.map(item => <article className="benefit-card" key={item.number}><span>{item.number}</span><div><h3>{item.title}</h3><p>{item.text}</p></div><b>↗</b></article>)}</div>
          </section>
          <section className="coins-banner">
            <div className="coin-orb">✳</div><div><span className="section-kicker">POCU / REWARDS</span><h2>Больше, чем заказ.<br /><em>Больше возможностей.</em></h2><p>Pocu Coins — единая бонусная программа экосистемы Pocu. Баланс доступен в личном кабинете, а правила начисления настраиваются администрацией.</p></div><span className="coins-label">POCU<br />COINS</span>
          </section>
          <section className="faq-section">
            <span className="section-kicker">04 / ВОПРОСЫ</span><h2>Есть вопросы?</h2>
            <details><summary>Как оформить заказ?</summary><p>Выберите опубликованную услугу, заполните её параметры и отправьте заявку. Статус заказа и переписка с командой доступны в личном кабинете.</p></details>
            <details><summary>Нужна ли отдельная регистрация?</summary><p>Нет. Вход осуществляется через Pocu ID — единый аккаунт экосистемы Pocu.</p></details>
            <details><summary>Можно ли оплатить заказ Pocu Coins?</summary><p>Пока нет. Pocu Coins отображаются в личном кабинете и начисляются по активным бонусным правилам. Оплата заказов монетами появится после подключения checkout.</p></details>
          </section>
        </>
      ) : view === 'catalog' ? (
        <section className="catalog-view">
          <span className="section-kicker">POCU MARKET / КАТАЛОГ</span><h1>Выберите то,<br /><em>что вам нужно.</em></h1>
          <p>Каталог пока готовится к запуску. Здесь будут опубликованы реальные услуги, их описание, стоимость и условия заказа.</p>
          {catalogLoading ? (
            <div className="catalog-empty"><div className="empty-symbol">◌</div><strong>Загружаем каталог</strong><span>Получаем актуальные предложения Pocu Market.</span></div>
          ) : catalogError ? (
            <div className="catalog-empty" role="alert"><div className="empty-symbol">!</div><strong>Не удалось загрузить каталог</strong><span>{catalogError}</span><button className="text-button" onClick={() => window.location.reload()}>Повторить ↻</button></div>
          ) : catalog.services.length ? (
            <div className="service-grid">{catalog.services.map(service => <article className="service-card" key={service.id}>{service.coverPath && <img className="service-card-cover" src={serviceCoverUrl(service.coverPath)} alt={service.title} loading="lazy" />}<span className="section-kicker">{catalog.categories.find(category => category.id === service.categoryId)?.title || 'POCU MARKET'}</span><h2>{service.title}</h2><p>{service.summary || service.description}</p><div className="service-card-bottom"><strong>{service.priceFromMinor === null ? 'По запросу' : service.priceFromMinor === 0 ? 'Бесплатно' : new Intl.NumberFormat('ru-RU', { style: 'currency', currency: service.currency }).format(service.priceFromMinor / 100)}</strong><span>{service.estimatedDays ? `От ${service.estimatedDays} дн.` : 'Срок уточняется'}</span></div><button className="text-button" onClick={() => { setSelectedService(service); go('order') }}>Оформить заявку ↗</button></article>)}</div>
          ) : (
            <div className="catalog-empty"><div className="empty-symbol">✳</div><strong>Пока нет опубликованных услуг</strong><span>Загляните позже — каталог будет пополняться через Pocu Market.</span><button className="text-button" onClick={() => go('home')}>← На главную</button></div>
          )}
</section>
      ) : view === 'order' && selectedService ? (
        <ServiceOrderForm service={selectedService} session={session} onLogin={() => void login()} onBack={() => go('catalog')} />
      ) : view === 'admin' && isAdmin ? (
        <AdminWorkspace onHome={() => go('home')} session={session!} />
      ) : (
        <AccountWorkspace onHome={() => go('home')} session={session} onLogin={() => void login()} onLogout={logout} authError={authError} authConfigured={authConfigured} isAdmin={isAdmin} onAdmin={() => { if (isAdmin) go('admin') }} />
      )}
      <footer className="footer">
        <button className="brand footer-brand" onClick={() => go('home')}><span className="brand-mark">p</span><span>pocu<span className="brand-light">market</span></span></button>
        <span>Часть экосистемы Pocu</span><span>© {currentYear} POCU</span>
      </footer>
    </main>
  )
}
export default App


