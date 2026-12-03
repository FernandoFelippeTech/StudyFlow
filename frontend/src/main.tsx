import { StrictMode, useEffect, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import {
  Activity, BookOpen, BrainCircuit, CalendarDays, ChevronDown, CircleHelp, ClipboardCheck, Clock3, Files,
  House, Layers3, LibraryBig, Menu, Moon, NotebookPen, Search, Settings as SettingsIcon, Sun, Target, X, Zap,
} from 'lucide-react'
import { Academic, Library, Notebook } from './organization'
import { Dashboard, Performance, Planner, Productivity, Preferences } from './management'
import { Cards, Reviews, Errors, Exams } from './learning'
import { Tutor } from './tutor'
import { params, useData } from './api'
import { DataView, Empty, Modal } from './ui'
import './style.css'
import { FocusDock, FocusProvider } from './focus'
import studyFlowMark from './assets/studyflow-mark.png'

const groups = [
  { title: '', links: [{ title: 'Início', path: '/', icon: House }] },
  { title: 'Organização', links: [
    { title: 'Disciplinas', path: '/disciplinas', icon: BookOpen },
    { title: 'Biblioteca', path: '/biblioteca', icon: LibraryBig },
    { title: 'Caderno', path: '/caderno', icon: NotebookPen },
  ] },
  { title: 'Aprendizado', links: [
    { title: 'Flashcards', path: '/flashcards', icon: Layers3 },
    { title: 'Revisões', path: '/revisoes', icon: BrainCircuit },
    { title: 'Simulados', path: '/simulados', icon: ClipboardCheck },
    { title: 'Banco de erros', path: '/erros', icon: CircleHelp },
    { title: 'Tutor', path: '/tutor', icon: Zap },
  ] },
  { title: 'Gestão', links: [
    { title: 'Planejamento', path: '/planejamento', icon: CalendarDays },
    { title: 'Produtividade', path: '/produtividade', icon: Clock3 },
    { title: 'Desempenho', path: '/desempenho', icon: Activity },
  ] },
  { title: 'Sistema', links: [{ title: 'Configurações', path: '/configuracoes', icon: SettingsIcon }] },
]

type SearchItem = { id: number; name: string; kind: string; locator?: string; excerpt?: string; segment_id?: number }

function SearchDialog({ onClose }: { onClose: () => void }) {
  const [value, setValue] = useState('')
  const [query, setQuery] = useState('')
  const results = useData<SearchItem[]>('/search' + params({ q: query }), Boolean(query))
  const navigate = useNavigate()
  function submit(event: FormEvent) {
    event.preventDefault()
    setQuery(value.trim())
  }
  return <Modal title="Buscar no StudyFlow" onClose={onClose}>
    <form className="row search-form" onSubmit={submit}>
      <input aria-label="Termo de busca" autoFocus value={value} onChange={(event) => setValue(event.target.value)} placeholder="Materiais, trechos, disciplinas e notas" maxLength={180} />
      <button className="btn primary" disabled={!value.trim()}>Buscar</button>
    </form>
    {query && <DataView result={results}>{(items) => items.length ? <div className="stack">
      {items.map((item, index) => <button className="search-result" key={index} onClick={() => {
        const path = item.kind === 'disciplina' ? '/disciplinas' : item.kind === 'anotação' ? '/caderno' : '/biblioteca'
        navigate(path + params({ item: item.id, segmento: item.segment_id })); onClose()
      }}><Files size={17} /><div><strong>{item.name}</strong><small>{item.kind}{item.locator && ' · ' + item.locator}</small>{item.excerpt && <p>{item.excerpt}</p>}</div></button>)}
    </div> : <Empty title="Nenhum resultado" text="Tente buscar com outras palavras." icon={Search} />}</DataView>}
  </Modal>
}

function App() {
  const [theme, setTheme] = useState(() => localStorage.getItem('studyflow-theme') === 'light' ? 'light' : 'dark')
  const [searchOpen, setSearchOpen] = useState(false)
  const [navOpen, setNavOpen] = useState(false)
  const location = useLocation()
  const current = groups.flatMap((group) => group.links).find((link) => link.path === location.pathname)
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('studyflow-theme', theme)
  }, [theme])
  useEffect(() => {
    document.title = (current?.title ?? 'Estudos') + ' · StudyFlow'
  }, [current])
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setSearchOpen((open) => !open)
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])
  return <div className="app">
    <div className="app-ambience" aria-hidden="true" />
    <a className="skip-link" href="#content">Pular para o conteúdo</a>
    {navOpen && <button className="nav-overlay" aria-label="Fechar menu" onClick={() => setNavOpen(false)} />}
    <aside className={'sidebar' + (navOpen ? ' visible' : '')}>
      <Link className="brand" to="/" onClick={() => setNavOpen(false)}>
        <img className="brand-icon" src={studyFlowMark} alt="" width={42} height={42} />
        <span>Study<span>Flow</span></span>
      </Link>
      <nav aria-label="Navegação principal">{groups.map((group) => <div className="nav-group" key={group.title}>
        {group.title && <p>{group.title}</p>}{group.links.map(({ path, title, icon: Icon }) =>
          <NavLink end to={path} key={path} onClick={() => setNavOpen(false)}><Icon size={17} /><span>{title}</span></NavLink>)}
      </div>)}</nav>
      <Link className="local-status" to="/configuracoes" onClick={() => setNavOpen(false)}>
        <span className="local-icon"><Target size={16} /></span><span><strong>Espaço pessoal</strong><small><i /> Armazenamento local</small></span><ChevronDown size={14} />
      </Link>
    </aside>
    <div className="workspace">
      <header className="topbar">
        <button className="icon-btn nav-toggle" aria-label={navOpen ? 'Fechar menu' : 'Abrir menu'} aria-expanded={navOpen} onClick={() => setNavOpen(!navOpen)}>{navOpen ? <X size={21} /> : <Menu size={21} />}</button>
        <span className="breadcrumb"><span>Espaço de estudos</span><span aria-hidden="true">/</span><strong>{current?.title}</strong></span>
        <div className="top-actions">
          <FocusDock />
          <button type="button" className="search-button" aria-label="Buscar no StudyFlow" onClick={() => setSearchOpen(true)}><Search size={17} /><span>Buscar no StudyFlow</span><kbd>Ctrl K</kbd></button>
          <button className="icon-btn theme-button" aria-label={theme === 'dark' ? 'Usar tema claro' : 'Usar tema escuro'} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>{theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}</button>
        </div>
      </header>
      <main id="content" className="content route-enter" key={location.pathname}>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/disciplinas" element={<Academic />} />
          <Route path="/biblioteca" element={<Library />} />
          <Route path="/caderno" element={<Notebook />} />
          <Route path="/flashcards" element={<Cards />} />
          <Route path="/revisoes" element={<Reviews />} />
          <Route path="/simulados" element={<Exams />} />
          <Route path="/erros" element={<Errors />} />
          <Route path="/tutor" element={<Tutor />} />
          <Route path="/planejamento" element={<Planner />} />
          <Route path="/produtividade" element={<Productivity />} />
          <Route path="/desempenho" element={<Performance />} />
          <Route path="/configuracoes" element={<Preferences theme={theme} onTheme={setTheme} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
    {searchOpen && <SearchDialog onClose={() => setSearchOpen(false)} />}
  </div>
}

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 15000 } } })
createRoot(document.getElementById('root')!).render(
  <StrictMode><QueryClientProvider client={queryClient}><BrowserRouter><FocusProvider><App /></FocusProvider></BrowserRouter></QueryClientProvider></StrictMode>,
)
