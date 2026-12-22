import { useEffect, useRef, useState } from 'react'
import './App.css'
import AccountWorkspace from './components/AccountWorkspace'
import AdminWorkspace from './components/AdminWorkspace'
import ServiceOrderForm from './components/ServiceOrderForm'
import Icon from './components/Icon'
import { marketApi, serviceCoverUrl, type PublicCatalogResponse } from './lib/api'
import { beginPocuIdLogin, completePocuIdCallback, isPocuIdConfigured, restorePocuIdSession, logoutPocuId, type PocuSession } from './lib/pocuId'

type View = 'home' | 'catalog' | 'account' | 'admin' | 'order'
type AccountTab = 'overview' | 'orders' | 'coins' | 'notifications' | 'profile'

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}
const BASE_PATH = import.meta.env.BASE_URL === '/' ? '' : import.meta.env.BASE_URL.replace(/\/$/, '')
function restoreGithubPagesRoute() {
  const redirected = new URLSearchParams(window.location.search).get('pocu-route')
  if (redirected?.startsWith('/')) window.history.replaceState({}, document.title, BASE_PATH + redirected)
}
function readRoute(): { view: View; tab: AccountTab; serviceSlug?: string } {
  const pathname = window.location.pathname.startsWith(BASE_PATH) ? window.location.pathname.slice(BASE_PATH.length) : window.location.pathname
  const path = pathname.replace(/\/+$/, '') || '/'
  const routes: Record<string, AccountTab> = {
    '/dashboard': 'overview', '/dashboard/orders': 'orders', '/dashboard/coins': 'coins',
    '/dashboard/notifications': 'notifications', '/dashboard/profile': 'profile',
  }
  if (path in routes) return { view: 'account', tab: routes[path] }
  if (path === '/catalog') return { view: 'catalog', tab: 'overview' }
  if (path === '/admin') return { view: 'admin', tab: 'overview' }
  if (path.startsWith('/service/')) return { view: 'order', tab: 'overview', serviceSlug: decodeURIComponent(path.slice('/service/'.length)) }
  return { view: 'home', tab: 'overview' }
}
function routePath(view: View, tab: AccountTab = 'overview', serviceSlug?: string) {
  if (view === 'order' && serviceSlug) return BASE_PATH + '/service/' + encodeURIComponent(serviceSlug) + '/'
  if (view === 'catalog') return BASE_PATH + '/catalog/'
  if (view === 'admin') return BASE_PATH + '/admin/'
  if (view === 'account') return BASE_PATH + (tab === 'overview' ? '/dashboard/' : '/dashboard/' + tab + '/')
  return BASE_PATH + '/'
}
const currentYear = new Date().getFullYear()
const formatServiceCount = (count: number) => {
  const plural = new Intl.PluralRules('ru').select(count)
  return `${count} ${plural === 'one' ? 'услуга' : plural === 'few' ? 'услуги' : 'услуг'}`
}
const benefits = [
  { number: '01', title: 'Понятный процесс', text: 'Все детали заказа, условия и этапы работы собраны в одном месте.' },
  { number: '02', title: 'Прозрачность', text: 'Стоимость и сроки будут указаны в карточке каждой опубликованной услуги.' },
  { number: '03', title: 'Личный контроль', text: 'Следите за статусом заказа и общайтесь с исполнителем в личном кабинете.' },
]

function App() {
  restoreGithubPagesRoute()
  const initialRoute = readRoute()
  const [view, setView] = useState<View>(initialRoute.view)
  const [accountTab, setAccountTab] = useState<AccountTab>(initialRoute.tab)
  const [routeServiceSlug, setRouteServiceSlug] = useState<string | null>(initialRoute.serviceSlug ?? null)
  const [session, setSession] = useState<PocuSession | null>(null)
  const [authError, setAuthError] = useState('')
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [isInstalled, setIsInstalled] = useState(false)
  const [showInstallHelp, setShowInstallHelp] = useState(false)
  const isIOSInstall = typeof navigator !== 'undefined' && (/iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))
  const authConfigured = isPocuIdConfigured()
  const [selectedService, setSelectedService] = useState<PublicCatalogResponse['services'][number] | null>(null)
  const [catalog, setCatalog] = useState<PublicCatalogResponse>({ categories: [], services: [] })
  const [catalogLoading, setCatalogLoading] = useState(true)
  const [catalogError, setCatalogError] = useState('')
  const [catalogQuery, setCatalogQuery] = useState('')
  const [activeCategoryId, setActiveCategoryId] = useState('all')
  const [adminAccess, setAdminAccess] = useState<{ subject: string; token: string; isAdmin: boolean } | null>(null)
  const parallaxRef = useRef<HTMLElement | null>(null)
  const scrollToAboutRef = useRef(false)

  useEffect(() => {
    const standaloneQuery = window.matchMedia('(display-mode: standalone)')
    const updateInstalled = () => {
      const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true
      setIsInstalled(standaloneQuery.matches || iosStandalone)
    }
    updateInstalled()
    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault()
      setInstallPrompt(event as BeforeInstallPromptEvent)
    }
    const onAppInstalled = () => {
      setIsInstalled(true)
      setInstallPrompt(null)
      setShowInstallHelp(false)
    }
    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt)
    window.addEventListener('appinstalled', onAppInstalled)
    standaloneQuery.addEventListener('change', updateInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt)
      window.removeEventListener('appinstalled', onAppInstalled)
      standaloneQuery.removeEventListener('change', updateInstalled)
    }
  }, [])

  useEffect(() => {
    if (view !== 'home') return
    const scene = parallaxRef.current
    if (!scene) return
    let frame = 0
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const isCoarsePointer = window.matchMedia('(pointer: coarse)').matches
    const motionScale = prefersReducedMotion ? 0.35 : isCoarsePointer ? 0.62 : 1
    const updateProgress = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const rect = scene.getBoundingClientRect()
        const distance = Math.max(1, rect.height - window.innerHeight)
        const progress = Math.min(1, Math.max(0, -rect.top / distance))
        scene.style.setProperty('--scene-progress', progress.toFixed(4))
        scene.style.setProperty('--scene-y', `${(progress * -120 * motionScale).toFixed(1)}px`)
        scene.style.setProperty('--scene-x', `${(progress * 54 * motionScale).toFixed(1)}px`)
        scene.style.setProperty('--scene-x-reverse', `${(progress * -54 * motionScale).toFixed(1)}px`)
        scene.style.setProperty('--scene-y-half', `${(progress * -60 * motionScale).toFixed(1)}px`)
        scene.style.setProperty('--scene-y-small', `${(progress * 42 * motionScale).toFixed(1)}px`)
        scene.style.setProperty('--scene-y-third', `${(progress * 40 * motionScale).toFixed(1)}px`)
        scene.style.setProperty('--scene-mobile-scale', (1 - 0.18 * motionScale + progress * 0.18 * motionScale).toFixed(4))
        scene.style.setProperty('--scene-scale', (1 + progress * 0.22 * motionScale).toFixed(4))
        scene.style.setProperty('--scene-rotate', `${(progress * 13 * motionScale - 6 * motionScale).toFixed(2)}deg`)
        scene.style.setProperty('--hero-opacity', (1 - Math.min(1, progress * 2.8)).toFixed(3))
        scene.style.setProperty('--hero-art-y', `${(-progress * window.innerHeight * 1.15).toFixed(1)}px`)
        const topCopyOpacity = isCoarsePointer ? (progress - 0.18) * 4 : (progress - 0.4) * 2.8
        scene.style.setProperty('--scene-top-opacity', Math.min(1, Math.max(0, topCopyOpacity)).toFixed(3))
        const worldStart = isCoarsePointer ? 0.34 : 0.12
        const worldDuration = isCoarsePointer ? 0.50 : 0.70
        const worldProgress = Math.min(1, Math.max(0, (progress - worldStart) / worldDuration))
        const worldEase = worldProgress * worldProgress * (3 - 2 * worldProgress)
        scene.style.setProperty('--world-opacity', worldEase.toFixed(3))
        scene.style.setProperty('--world-enter', worldEase.toFixed(4))
        const drift = Math.sin(progress * Math.PI * 2.2)
        scene.style.setProperty('--card-main-drift', `${(drift * 9).toFixed(2)}px`)
        scene.style.setProperty('--card-back-drift', `${(drift * -12).toFixed(2)}px`)
        scene.style.setProperty('--card-side-drift', `${(drift * 14).toFixed(2)}px`)
        const bottomCopyOpacity = isCoarsePointer ? (progress - 0.58) * 3.2 : (progress - 0.42) * 2.1
        scene.style.setProperty('--scene-bottom-opacity', Math.min(1, Math.max(0, bottomCopyOpacity)).toFixed(3))
      })
    }
    updateProgress()
    window.addEventListener('scroll', updateProgress, { passive: true })
    window.addEventListener('resize', updateProgress)
    return () => { cancelAnimationFrame(frame); window.removeEventListener('scroll', updateProgress); window.removeEventListener('resize', updateProgress) }
  }, [view])

  useEffect(() => {
    if (view !== 'home') return
    const sections = Array.from(document.querySelectorAll<HTMLElement>('[data-universe-reveal]'))
    if (!sections.length || !('IntersectionObserver' in window)) return
    document.documentElement.classList.add('universe-ready')
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible')
          observer.unobserve(entry.target)
        }
      })
    }, { threshold: 0.14, rootMargin: '0px 0px -7% 0px' })
    sections.forEach(section => observer.observe(section))
    return () => { observer.disconnect() }
  }, [view])

  useEffect(() => {
    if (view !== 'home' || !scrollToAboutRef.current) return
    document.getElementById('about')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    scrollToAboutRef.current = false
  }, [view])

  useEffect(() => {
    const onPopState = () => { const route = readRoute(); window.scrollTo({ top: 0, behavior: 'instant' }); setView(route.view); setAccountTab(route.tab); setRouteServiceSlug(route.serviceSlug ?? null) }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  useEffect(() => {
    let active = true
    completePocuIdCallback()
      .then(async result => { if (!active) return; if (result) { setSession(result); setView('account'); setAccountTab('overview'); window.history.replaceState({}, document.title, routePath('account')) } else { setSession(await restorePocuIdSession()) } })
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
  const serviceForOrder = routeServiceSlug ? catalog.services.find(service => service.slug === routeServiceSlug) ?? selectedService : selectedService
  const normalizedCatalogQuery = catalogQuery.trim().toLocaleLowerCase('ru-RU')
  const filteredServices = catalog.services.filter(service => {
    const matchesCategory = activeCategoryId === 'all' || service.categoryId === activeCategoryId
    const haystack = `${service.title} ${service.summary} ${service.description}`.toLocaleLowerCase('ru-RU')
    return matchesCategory && (!normalizedCatalogQuery || haystack.includes(normalizedCatalogQuery))
  })

  const go = (next: View, tab: AccountTab = 'overview', serviceSlug?: string) => {
    setView(next)
    if (next === 'account') setAccountTab(tab)
    const slug = next === 'order' ? serviceSlug ?? selectedService?.slug ?? null : null
    setRouteServiceSlug(slug)
    window.history.pushState({}, '', routePath(next, tab, slug ?? undefined))
    window.scrollTo({ top: 0, behavior: 'instant' })
  }
  const openAbout = () => {
    if (view === 'home') {
      document.getElementById('about')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      return
    }
    scrollToAboutRef.current = true
    setView('home')
    setRouteServiceSlug(null)
    window.history.pushState({}, '', routePath('home'))
  }
  const login = async () => {
    setAuthError('')
    try { await beginPocuIdLogin() }
    catch (error) { setAuthError(error instanceof Error ? error.message : 'Не удалось начать вход через Pocu ID'); go('account') }
  }
  const logout = () => { logoutPocuId(); setSession(null); setAuthError('') }
  const installApp = async () => {
    if (isIOSInstall) {
      setShowInstallHelp(true)
      return
    }
    const installMethod = (navigator as Navigator & { install?: () => Promise<void> }).install
    if (installMethod) {
      await installMethod.call(navigator)
      return
    }
    if (installPrompt) {
      const promptEvent = installPrompt
      setInstallPrompt(null)
      await promptEvent.prompt()
      const choice = await promptEvent.userChoice
      if (choice.outcome === 'accepted') setIsInstalled(true)
      return
    }
    if (isIOSInstall) setShowInstallHelp(true)
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <button className="brand" onClick={() => go('home')} aria-label="Pocu Market — главная">
          <img className="brand-logo" src={`${import.meta.env.BASE_URL}brand-logo.svg`} alt="" /><span>pocu<span className="brand-light">market</span></span>
        </button>
        <nav className="desktop-nav" aria-label="Основная навигация">
          <button className={view === 'home' ? 'nav-link active' : 'nav-link'} onClick={() => go('home')}>Главная</button>
          <button className={view === 'catalog' ? 'nav-link active' : 'nav-link'} onClick={() => go('catalog')}>Каталог</button>
          <button className={view === 'account' ? 'nav-link active' : 'nav-link'} onClick={() => go('account')}>Личный кабинет</button>
          <button className="nav-link" onClick={openAbout}>О проекте</button>
        </nav>
        {!isInstalled && (installPrompt || isIOSInstall || typeof (navigator as Navigator & { install?: () => Promise<void> }).install === 'function') && (
          <button className="install-button" onClick={() => void installApp()}><Icon name="download" size={15} /><span>Установить</span></button>
        )}
        <button className="login-button" onClick={() => { go('account'); if (!session && authConfigured) void login() }}>
          <span>{session ? 'Аккаунт Pocu ID' : 'Войти с Pocu ID'}</span><Icon name="arrow-up-right" size={15} />
        </button>
      </header>

      {view === 'home' ? (
        <>
          <section className="pocu-parallax" ref={parallaxRef} aria-label="Интерактивная презентация Pocu Market">
            <div className="parallax-sticky">
              <section className="hero-section">
            <div className="hero-copy">
              <div className="eyebrow"><span className="eyebrow-dot" /> ЭКОСИСТЕМА POCU</div>
              <h1>Идеи заслуживают<br /><span>сильной реализации.</span></h1>
              <p className="hero-description">Pocu Market — пространство цифровых и творческих услуг. Выберите направление, расскажите о своей задаче и следите за результатом в одном месте.</p>
              <div className="hero-actions">
                <button className="primary-button" onClick={() => go('catalog')}>Исследовать услуги <Icon name="arrow-up-right" size={16} /></button>
                <a className="text-button" href="#about">Узнать о проекте <Icon name="arrow-down" size={15} /></a>
              </div>
              <div className="hero-footnote"><span className="tiny-orbit" /> Единое пространство. Персональный подход.</div>
            </div>
            <div className="hero-art" aria-label="Абстрактная композиция Pocu Market">
              <div className="art-grid" /><div className="orbit orbit-one" /><div className="orbit orbit-two" />
              <div className="glass-panel panel-back"><span>POCU / CREATIVE</span><i><Icon name="sparkles" size={78} strokeWidth={1.2} /></i></div>
              <div className="glass-panel panel-main">
                <div className="panel-top"><span className="panel-dot" /> MARKET / 001</div>
                <div className="monogram">p<span>.</span></div>
                <div className="panel-bottom"><span>MADE FOR<br />WHAT'S NEXT</span><b><Icon name="arrow-up-right" size={20} /></b></div>
              </div>
              <div className="floating-chip chip-top">DIGITAL SERVICES <Icon name="sparkles" size={13} /></div>
              <div className="floating-chip chip-bottom"><span className="chip-pulse" /> YOUR NEXT IDEA</div>
              <div className="art-glow" />
            </div>
            <div className="hero-index"><span>01</span><span className="index-line" /><span>POCU MARKET</span></div>
              </section>
              <div className="parallax-grid" />
              <div className="parallax-glow parallax-glow-one" />
              <div className="parallax-glow parallax-glow-two" />
              <div className="parallax-copy parallax-copy-top"><span className="section-kicker">POCU / BEYOND THE ORDINARY</span><h2>Пространство<br /><em>для новых идей.</em></h2><p>Прокрутите, чтобы исследовать.</p></div>
              <div className="parallax-world" aria-hidden="true">
                <div className="parallax-orbit orbit-a" /><div className="parallax-orbit orbit-b" />
                <div className="parallax-object object-back"><span>POCU</span><small>CREATIVE ECOSYSTEM</small></div>
                <div className="parallax-object object-main"><span>p<span>.</span></span><small>MARKET / 001</small></div>
                <div className="parallax-object object-side"><Icon name="sparkles" size={42} strokeWidth={1.2} /><small>MAKE IT REAL</small></div>
                <div className="parallax-ring ring-one" /><div className="parallax-ring ring-two" />
              </div>
              <div className="parallax-copy parallax-copy-bottom"><span className="section-kicker">ONE PLACE. MANY POSSIBILITIES.</span><h3>От идеи —<br /><em>к результату.</em></h3><button className="primary-button" onClick={() => go('catalog')}>Открыть каталог <Icon name="arrow-up-right" size={16} /></button></div>
              <div className="parallax-progress"><span>SCROLL TO EXPLORE</span><i /></div>
            </div>
          </section>
          <section className="intro-strip universe-entry" id="about" data-universe-reveal>
            <span className="section-kicker">01 / О ПРОЕКТЕ</span>
            <p>Не просто каталог услуг.<br /><span>Новая точка взаимодействия</span> с Pocu.</p>
            <span className="intro-note">От первого запроса<br />до готового результата.</span>
          </section>
          <section className="section-block" id="categories" data-universe-reveal>
            <div className="section-heading">
              <div><span className="section-kicker">02 / НАПРАВЛЕНИЯ</span><h2>Найдите своё<br /><em>направление.</em></h2></div>
              <p>Выберите направление, чтобы найти подходящую услугу. Условия и детали каждого предложения собраны в его карточке.</p>
            </div>
            {catalog.categories.filter(category => catalog.services.some(service => service.categoryId === category.id)).length > 0 ? (
              <div className="home-category-grid">
                {catalog.categories.filter(category => catalog.services.some(service => service.categoryId === category.id)).map((category, index) => {
                  const count = catalog.services.filter(service => service.categoryId === category.id).length
                  return (
                    <button className="home-category-card" key={category.id} onClick={() => { setActiveCategoryId(category.id); setCatalogQuery(''); go('catalog') }}>
                      <span className="home-category-index">0{index + 1} / POCU MARKET</span>
                      <strong>{category.title}</strong>
                      <span className="home-category-count">{formatServiceCount(count)}</span>
                      <i><Icon name="arrow-up-right" size={19} /></i>
                    </button>
                  )
                })}
              </div>
            ) : (
              <div className="category-empty">
                <div className="empty-symbol"><Icon name="sparkles" size={25} /></div>
                <div><strong>{catalogLoading ? 'Подбираем направления' : 'Каталог формируется'}</strong><span>{catalogLoading ? 'Загружаем актуальные предложения Pocu Market.' : 'Скоро здесь появятся доступные направления и услуги.'}</span></div>
                <button onClick={() => go('catalog')} aria-label="Открыть каталог"><Icon name="arrow-up-right" size={19} /></button>
              </div>
            )}
          </section>
          <section className="benefits-section" data-universe-reveal>
            <div className="section-heading compact"><div><span className="section-kicker">03 / ПРИНЦИПЫ POCU</span><h2>Сервис, в котором<br /><em>всё на своих местах.</em></h2></div></div>
            <div className="benefit-grid">{benefits.map(item => <article className="benefit-card" key={item.number}><span>{item.number}</span><div><h3>{item.title}</h3><p>{item.text}</p></div><b><Icon name="arrow-up-right" size={18} /></b></article>)}</div>
          </section>
          <section className="coins-banner" data-universe-reveal>
            <div className="coin-orb"><Icon name="coins" size={44} strokeWidth={1.25} /></div><div><span className="section-kicker">POCU / REWARDS</span><h2>Больше, чем заказ.<br /><em>Больше возможностей.</em></h2><p>Pocu Coins — единая бонусная программа экосистемы Pocu. Баланс доступен в личном кабинете, а правила начисления настраиваются администрацией.</p></div><span className="coins-label">POCU<br />COINS</span>
          </section>
          <section className="faq-section" data-universe-reveal>
            <div className="faq-heading"><span className="section-kicker">04 / ВОПРОСЫ</span><h2>Есть вопросы?</h2></div>
            <div className="faq-list">
              <details><summary>Как оформить заказ?</summary><p>Откройте каталог, выберите услугу и заполните форму. После отправки заявка появится в личном кабинете.</p></details>
              <details><summary>Нужна ли отдельная регистрация?</summary><p>Нет. Используйте Pocu ID — единый аккаунт для сервисов экосистемы Pocu.</p></details>
              <details><summary>Где следить за статусом заказа?</summary><p>Все ваши заявки собраны в разделе «Мои заказы». Там же можно открыть переписку с командой и уточнить детали.</p></details>
              <details><summary>Как передать материалы для работы?</summary><p>Если услуга предполагает исходные файлы, добавьте ссылку на облачное хранилище в соответствующее поле формы. Проверьте, что у команды есть доступ.</p></details>
              <details><summary>Как начисляются Pocu Coins?</summary><p>Монеты начисляются по активным бонусным правилам. Баланс и историю операций можно посмотреть в личном кабинете.</p></details>
              <details><summary>Можно ли оплатить заказ Pocu Coins?</summary><p>Пока нет. Сейчас Pocu Coins используются как бонусный баланс; возможность оплаты заказов монетами будет добавлена отдельно.</p></details>
            </div>
          </section>
        </>
      ) : view === 'catalog' ? (
        <section className="catalog-view">
          <span className="section-kicker">POCU MARKET / КАТАЛОГ</span><h1>Выберите то,<br /><em>что вам нужно.</em></h1>
          <p>Ознакомьтесь с доступными направлениями, описанием услуг, стоимостью и условиями оформления заказа.</p>
          {catalogLoading ? (
            <div className="catalog-empty"><div className="empty-symbol"><Icon name="clock" size={25} /></div><strong>Загружаем каталог</strong><span>Получаем актуальные предложения Pocu Market.</span></div>
          ) : catalogError ? (
            <div className="catalog-empty" role="alert"><div className="empty-symbol"><Icon name="shield" size={25} /></div><strong>Не удалось загрузить каталог</strong><span>{catalogError}</span><button className="text-button" onClick={() => window.location.reload()}>Повторить <Icon name="refresh" size={14} /></button></div>
          ) : catalog.services.length ? (
            <>
              <div className="catalog-tools">
                <label className="catalog-search"><Icon name="search" size={17} /><input type="search" value={catalogQuery} onChange={event => setCatalogQuery(event.target.value)} placeholder="Поиск услуг и направлений…" aria-label="Поиск услуг" /></label>
                <div className="catalog-filter-row" aria-label="Фильтр по категориям">
                  <button className={activeCategoryId === 'all' ? 'catalog-filter active' : 'catalog-filter'} onClick={() => setActiveCategoryId('all')}>Все услуги <span>{catalog.services.length}</span></button>
                  {catalog.categories.filter(category => catalog.services.some(service => service.categoryId === category.id)).map(category => (
                    <button key={category.id} className={activeCategoryId === category.id ? 'catalog-filter active' : 'catalog-filter'} onClick={() => setActiveCategoryId(category.id)}>{category.title}<span>{catalog.services.filter(service => service.categoryId === category.id).length}</span></button>
                  ))}
                </div>
                <div className="catalog-results-count">Найдено услуг: <strong>{filteredServices.length}</strong></div>
              </div>
              {filteredServices.length ? (
                <div className="service-grid">{filteredServices.map(service => <article className="service-card" key={service.id}><div className="service-card-visual">{service.coverPath ? <img className="service-card-cover" src={serviceCoverUrl(service.coverPath)} alt={`Обложка услуги «${service.title}»`} loading="lazy" /> : <div className="service-card-placeholder" aria-hidden="true"><span>POCU</span><b><Icon name="sparkles" size={20} /></b><small>MARKET / SERVICE</small></div>}</div><span className="section-kicker">{catalog.categories.find(category => category.id === service.categoryId)?.title || 'POCU MARKET'}</span><h2>{service.title}</h2><p>{service.summary || service.description}</p><div className="service-card-bottom"><strong>{service.priceFromMinor === null ? 'По запросу' : service.priceFromMinor === 0 ? 'Бесплатно' : new Intl.NumberFormat('ru-RU', { style: 'currency', currency: service.currency }).format(service.priceFromMinor / 100)}</strong><span>{service.estimatedDays ? `От ${service.estimatedDays} дн.` : 'Срок уточняется'}</span></div><button className="text-button" onClick={() => { setSelectedService(service); go('order', 'overview', service.slug) }}>Подробнее и заказать <Icon name="arrow-up-right" size={15} /></button></article>)}</div>
              ) : (
                <div className="catalog-empty catalog-no-results"><div className="empty-symbol"><Icon name="grid" size={25} /></div><strong>Ничего не найдено</strong><span>Измените запрос или выберите другую категорию.</span><button className="text-button" onClick={() => { setCatalogQuery(''); setActiveCategoryId('all') }}>Сбросить фильтры</button></div>
              )}
            </>
          ) : (
            <div className="catalog-empty"><div className="empty-symbol"><Icon name="sparkles" size={25} /></div><strong>Сейчас нет доступных услуг</strong><span>Новые предложения появятся здесь.</span><button className="text-button" onClick={() => go('home')}><Icon name="arrow-left" size={15} /> На главную</button></div>
          )}
</section>
      ) : view === 'order' && serviceForOrder ? (
        <ServiceOrderForm service={serviceForOrder} session={session} onLogin={() => void login()} onBack={() => go('catalog')} />
      ) : view === 'order' ? (
        <section className="catalog-view"><div className="catalog-empty"><div className="empty-symbol"><Icon name={catalogLoading ? 'clock' : 'file'} size={25} /></div><strong>{catalogLoading ? 'Загружаем услугу' : 'Услуга не найдена'}</strong><span>{catalogLoading ? 'Подождите, пока загрузятся данные каталога.' : 'Возможно, услуга была снята с публикации или адрес изменился.'}</span><button className="text-button" onClick={() => go('catalog')}>Вернуться в каталог</button></div></section>
      ) : view === 'admin' && isAdmin ? (
        <AdminWorkspace onHome={() => go('home')} session={session!} />
      ) : (
        <AccountWorkspace initialActive={accountTab} onTabChange={tab => go('account', tab)} onHome={() => go('home')} session={session} onLogin={() => void login()} onLogout={logout} authError={authError} authConfigured={authConfigured} isAdmin={isAdmin} onAdmin={() => { if (isAdmin) go('admin') }} />
      )}
      {showInstallHelp && (
        <div className="install-help-backdrop" role="presentation" onClick={() => setShowInstallHelp(false)}>
          <section className="install-help-dialog" role="dialog" aria-modal="true" aria-labelledby="install-help-title" onClick={event => event.stopPropagation()}>
            <button className="install-help-close" onClick={() => setShowInstallHelp(false)} aria-label="Закрыть">×</button>
            <span className="section-kicker">POCU MARKET / APP</span>
            <h2 id="install-help-title">Добавить на экран Домой</h2>
            <p>Установите Pocu Market на iPhone — он будет открываться отдельно, как обычное приложение.</p>
            <ol>
              <li>Нажмите кнопку <strong>«Поделиться»</strong> в Safari.</li>
              <li>Выберите <strong>«На экран Домой»</strong>.</li>
              <li>Нажмите <strong>«Добавить»</strong>.</li>
            </ol>
            <button className="primary-button install-help-done" onClick={() => setShowInstallHelp(false)}>Понятно</button>
          </section>
        </div>
      )}
      <footer className="footer">
        <button className="brand footer-brand" onClick={() => go('home')}><img className="brand-logo" src={`${import.meta.env.BASE_URL}brand-logo.svg`} alt="" /><span>pocu<span className="brand-light">market</span></span></button>
        <span>Часть экосистемы Pocu</span><span>© {currentYear} Pocu Market</span>
      </footer>
    </main>
  )
}
export default App


