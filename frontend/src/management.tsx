import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Activity, ArrowRight, BookOpen, BrainCircuit, CalendarDays, CalendarPlus, ChevronLeft, ChevronRight, Clock3, Download, Flame, FolderOpen, Layers3, NotebookPen, Play, Plus, Target, Upload, type LucideIcon } from 'lucide-react'
import { api, useData, type Material, type Settings, type StudyEvent, type StudySession, type Subject } from './api'
import { localDay, readableMinutes, sessionElapsed, shortDate, timestamp, asId, asText } from './format'
import { ActionLink, DataView, Empty, Field, FormError, Modal, PageTitle, Panel, SubjectFields, Submit, useAction, useForm, labelStatus } from './ui'
import { AiPreferences } from './tutor'

const Chart = lazy(() => import('./chart'))

type DashboardData = {
  due: number; reviews: number; accuracy: number | null; minutes: number; streak: number; drafts: number
  today: StudyEvent[]; upcoming: StudyEvent[]; recent: Material[]; attention: unknown[]; daily_goal: number; weekly_goal: number
}
type Daily = { day: string; reviews: number; correct: number; minutes: number }
type Stats = DashboardData & {
  daily: Daily[]; subjects: { id: number; name: string; reviews: number; correct: number; minutes: number }[]
  topics: { id: number; name: string; reviews: number; correct: number }[]
  exams: { id: number; score: number | null; finished: string | null }[]; retention: number | null; retention_count: number
}

const shortcuts = [
  { label: 'Importar material', path: '/biblioteca?acao=importar', icon: Upload, color: 'indigo' },
  { label: 'Criar flashcard', path: '/flashcards?acao=criar', icon: Layers3, color: '' },
  { label: 'Nova anotação', path: '/caderno?acao=criar', icon: NotebookPen, color: 'cyan' },
  { label: 'Planejar estudo', path: '/planejamento?acao=criar', icon: CalendarPlus, color: 'green' },
]
const percent = (number: number | null) => number === null ? '—' : Math.round(number * 100) + '%'

function Metric({ label, value, note, icon: Icon, color }: { label: string; value: ReactNode; note?: string; icon: LucideIcon; color: string }) {
  return <Panel className="metric"><div className={'metric-icon ' + color}><Icon size={19} /></div><div><span>{label}</span><strong>{value}</strong>{note && <span>{note}</span>}</div></Panel>
}

function StudyChart({ data, study = false }: { data: Daily[]; study?: boolean }) {
  const key = study ? 'minutes' : 'reviews'
  const name = study ? 'Minutos' : 'Revisões'
  return <div className={'chart' + (!data.some((day) => day[key]) ? ' chart-empty' : '')}>
    {data.some((day) => day[key]) ? <>
      <Suspense fallback={<div className="status" role="status">Carregando gráfico…</div>}><Chart data={data} metric={key} label={name} /></Suspense>
      <details className="sr-only focus-within:not-sr-only"><summary>Valores do gráfico</summary><ul>{data.map((item) => <li key={item.day}>{shortDate(item.day)}: {item[key]} {name.toLocaleLowerCase('pt-BR')}</li>)}</ul></details>
    </> : <Empty title="Nenhuma atividade registrada" icon={Activity} text={study ? 'Conclua uma sessão para acompanhar o tempo de estudo.' : 'Conclua uma revisão para acompanhar sua evolução.'} />}
  </div>
}

function Goal({ label, current, target }: { label: string; current: number; target: number }) {
  return <div className="goal-row"><span>{label}</span><small>{current} de {target} min</small><progress aria-label={label} max={Math.max(target, 1)} value={Math.min(current, target)} /></div>
}

export function Dashboard() {
  const result = useData<DashboardData>('/dashboard')
  const stats = useData<Stats>('/stats')
  const date = new Date()
  return <div className="sections">
    <section className="hero">
      <div><h1>Visão geral dos estudos</h1><p>Organize seus materiais, revise o que aprendeu e acompanhe seu ritmo de estudo.</p>
        <div className="actions"><Link to="/revisoes" className="btn primary"><Play size={16} />Iniciar revisão</Link><Link to="/planejamento" className="btn"><CalendarDays size={16} />Ver planejamento</Link></div>
      </div>
      <div className="hero-art" aria-hidden="true"><span className="hero-sheet sheet-back" /><span className="hero-sheet sheet-middle" /><span className="hero-sheet sheet-front"><i /><i /><i /></span><b className="hero-spark">✦</b><i className="hero-dot" /></div>
    </section>
    <div className="dashboard-heading"><div><h2>Seu desempenho</h2><p>Atividade e prioridades de estudo</p></div><span className="dashboard-date"><CalendarDays size={14} />{new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }).format(date)}</span></div>
    <DataView result={result}>{(data) => <>
      <div className="grid-four">
        <Metric label="Revisões pendentes" value={data.due} note={data.due ? 'Flashcards para revisar' : 'Tudo em dia'} icon={BrainCircuit} color="indigo" />
        <Metric label="Taxa de acerto" value={percent(data.accuracy)} note={data.accuracy === null ? 'Aguardando revisões' : data.reviews + ' revisões registradas'} icon={Target} color="green" />
        <Metric label="Tempo de estudo" value={readableMinutes(data.minutes)} note="Sessões concluídas" icon={Clock3} color="cyan" />
        <Metric label="Sequência atual" value={data.streak + (data.streak === 1 ? ' dia' : ' dias')} note="Dias consecutivos" icon={Flame} color="gold" />
      </div>
      <div className="dashboard-columns">
        <Panel title="Atividade recente" icon={Activity} actions={<ActionLink to="/desempenho">Ver desempenho</ActionLink>}>
          <DataView result={stats}>{(details) => <StudyChart data={details.daily.slice(-7)} />}</DataView>
        </Panel>
        <Panel title="Agenda de hoje" icon={CalendarDays} actions={<ActionLink to="/planejamento">Abrir agenda</ActionLink>}>
          <div className="stack">{data.today.length ? data.today.map((item) => <div className="list-item" key={item.id}>
            <div><strong>{item.name}</strong><small>{[item.time, readableMinutes(item.minutes), item.done ? 'Concluído' : undefined].filter(Boolean).join(' · ')}</small></div>
          </div>) : <Empty title="Nada agendado para hoje" text="Adicione uma atividade ao seu planejamento." icon={CalendarDays} />}</div>
        </Panel>
        <Panel title="Atalhos de estudo" icon={Layers3}><div className="grid-two">
          {shortcuts.map(({ label, path, icon: Icon, color }) => <Link className="shortcut" key={path} to={path}><span className={'shortcut-icon ' + color}><Icon size={17} /></span><strong>{label}</strong><ArrowRight size={15} /></Link>)}
        </div></Panel>
        <Panel title="Metas de estudo" icon={Target} actions={<ActionLink to="/produtividade">Ver sessões</ActionLink>}>
          <DataView result={stats}>{(details) => <div className="stack">
            <Goal label="Meta de hoje" current={details.daily.find((item) => item.day === localDay())?.minutes ?? 0} target={data.daily_goal} />
            <Goal label="Meta semanal" current={details.daily.slice(-7).reduce((sum, day) => sum + day.minutes, 0)} target={data.weekly_goal} />
          </div>}</DataView>
        </Panel>
        <Panel title="Materiais recentes" icon={FolderOpen} actions={<ActionLink to="/biblioteca">Ver biblioteca</ActionLink>}><div className="stack">
          {data.recent.length ? data.recent.map((item) => <Link className="list-item" to={'/biblioteca?item=' + item.id} key={item.id}><div><strong>{item.name}</strong><small>{labelStatus[item.status] ?? item.status}</small></div><ArrowRight size={15} /></Link>) : <Empty icon={BookOpen} title="Nenhum material adicionado" />}
        </div></Panel>
        <Panel title="Acompanhar" icon={Target}>
          <div className="stack">
            <ActionLink to="/erros">{data.attention.length} {data.attention.length === 1 ? 'erro registrado' : 'erros registrados'}</ActionLink>
            <ActionLink to="/tutor?aba=rascunhos">{data.drafts} {data.drafts === 1 ? 'rascunho de IA' : 'rascunhos de IA'}</ActionLink>
            {data.upcoming.length ? data.upcoming.map((item) => <Link className="list-item" to={'/planejamento?dia=' + item.day} key={item.id}><div><strong>{item.name}</strong><small>{shortDate(item.day)}{item.time && ' · ' + item.time}</small></div></Link>) : <p className="muted">Nenhuma atividade futura.</p>}
          </div>
        </Panel>
      </div>
    </>}</DataView>
  </div>
}

function EventEditor({ item, day, onClose }: { item?: StudyEvent; day: string; onClose: () => void }) {
  const [subject, setSubject] = useState(item?.subject_id ?? null)
  const subjects = useData<Subject[]>('/subjects').data ?? []
  const form = useForm('/events' + (item ? '/' + item.id : ''), item ? 'PATCH' : 'POST', (data) => ({
    name: asText(data.get('name')), day: data.get('day'), time: data.get('time') || null, minutes: Number(data.get('minutes')), kind: data.get('kind'),
    description: asText(data.get('description')), subject_id: subject,
  }), onClose)
  return <Modal title={item ? 'Editar atividade' : 'Nova atividade'} onClose={onClose}><form className="stack" onSubmit={form.submit}>
    <div className="form-grid">
      <Field label="Título"><input autoFocus name="name" required maxLength={180} defaultValue={item?.name} /></Field>
      <Field label="Tipo"><select name="kind" defaultValue={item?.kind ?? 'estudo'}>
        {Object.entries({ estudo: 'Estudo', revisão: 'Revisão', prova: 'Prova', trabalho: 'Trabalho', prazo: 'Prazo', personalizado: 'Personalizado' }).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></Field>
      <Field label="Data"><input name="day" type="date" required defaultValue={item?.day ?? day} /></Field>
      <Field label="Horário"><input name="time" type="time" defaultValue={item?.time ?? ''} /></Field>
      <Field label="Duração em minutos"><input name="minutes" type="number" required min={1} max={1440} defaultValue={item?.minutes ?? 30} /></Field>
      <SubjectFields subjects={subjects} subject={subject} onChange={setSubject} />
    </div>
    <Field label="Descrição"><textarea name="description" defaultValue={item?.description} /></Field>
    <FormError error={form.error} /><div className="actions"><Submit busy={form.busy} /></div>
  </form></Modal>
}

function PlanEditor({ day, onClose }: { day: string; onClose: () => void }) {
  const form = useForm('/plan', 'POST', (data) => ({ start: data.get('start'), days: Number(data.get('days')) }), onClose)
  return <Modal title="Gerar plano de estudo" onClose={onClose}><form className="stack" onSubmit={form.submit}>
    <p className="muted">Crie atividades a partir das prioridades das disciplinas e da disponibilidade semanal definida em Configurações.</p>
    <div className="form-grid"><Field label="Começar em"><input autoFocus name="start" type="date" required defaultValue={day} /></Field><Field label="Número de dias"><input name="days" type="number" required min={1} max={31} defaultValue={7} /></Field></div>
    <FormError error={form.error} /><div className="actions"><Submit busy={form.busy}>Gerar plano</Submit></div>
  </form></Modal>
}

export function Planner() {
  const query = new URLSearchParams(window.location.search)
  const initialDay = /^\d{4}-\d{2}-\d{2}$/.test(query.get('dia') ?? '') ? query.get('dia')! : localDay()
  const [day, setDay] = useState(initialDay)
  const [month, setMonth] = useState(() => new Date(initialDay + 'T12:00:00'))
  const [editor, setEditor] = useState<StudyEvent | true | null>(query.get('acao') === 'criar' ? true : null)
  const [planner, setPlanner] = useState(false)
  const result = useData<StudyEvent[]>('/events')
  const subjects = useData<Subject[]>('/subjects').data ?? []
  const action = useAction()
  const year = month.getFullYear()
  const monthIndex = month.getMonth()
  const offset = (new Date(year, monthIndex, 1).getDay() + 6) % 7
  const days = new Date(year, monthIndex + 1, 0).getDate()
  const monthTitle = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(month)
  const events = result.data ?? []
  return <>
    <PageTitle title="Planejamento" description="Planeje estudos, provas, entregas e revisões em um calendário.">
      <button className="btn" onClick={() => setPlanner(true)}>Gerar plano</button><button className="btn primary" onClick={() => setEditor(true)}><Plus size={17} />Nova atividade</button>
    </PageTitle>
    <div className="dashboard-columns">
      <Panel title={monthTitle.charAt(0).toUpperCase() + monthTitle.slice(1)} icon={CalendarDays} actions={<div className="row">
        <button className="icon-btn" aria-label="Mês anterior" onClick={() => setMonth(new Date(year, monthIndex - 1, 1))}><ChevronLeft size={18} /></button>
        <button className="icon-btn" aria-label="Próximo mês" onClick={() => setMonth(new Date(year, monthIndex + 1, 1))}><ChevronRight size={18} /></button>
      </div>}>
        <div className="calendar">
          {['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'].map((label) => <div className="day-label" key={label}>{label}</div>)}
          {Array.from({ length: offset }, (_, index) => <span key={'spacer-' + index} />)}
          {Array.from({ length: days }, (_, index) => {
            const candidate = localDay(new Date(year, monthIndex, index + 1))
            const count = events.filter((item) => item.day === candidate).length
            return <button key={candidate} className={count ? 'has-events' : ''} aria-label={shortDate(candidate) + (count ? ', ' + count + ' atividades' : '')}
              aria-pressed={candidate === day} aria-current={candidate === localDay() ? 'date' : undefined} onClick={() => setDay(candidate)}>{index + 1}{count ? <i className="event-dot" /> : null}</button>
          })}
        </div>
      </Panel>
      <Panel title={'Atividades de ' + shortDate(day)}>
        <FormError error={action.error} />
        <DataView result={result}>{(items) => {
          const visible = items.filter((item) => item.day === day)
          return visible.length ? <div className="stack">{visible.map((item) => <article className="list-item" key={item.id}>
            <div><h3>{item.name}</h3><small>{[item.time, item.kind, readableMinutes(item.minutes), subjects.find((subject) => subject.id === item.subject_id)?.name].filter(Boolean).join(' · ')}</small>{item.description && <p>{item.description}</p>}</div>
            <div className="actions"><button className="btn small" disabled={action.busy} onClick={() => action.run(() => api('/events/' + item.id, 'PATCH', { done: !item.done }))}>{item.done ? 'Reabrir' : 'Concluir'}</button>
              <button className="btn small" onClick={() => setEditor(item)}>Editar</button>
              <button className="btn small danger" disabled={action.busy} onClick={() => action.run(() => api('/events/' + item.id, 'DELETE'))}>Remover</button>
            </div>
          </article>)}</div> : <Empty icon={CalendarDays} title="Nenhuma atividade neste dia" />
        }}</DataView>
      </Panel>
    </div>
    {editor && <EventEditor item={editor === true ? undefined : editor} day={day} onClose={() => setEditor(null)} />}
    {planner && <PlanEditor day={day} onClose={() => setPlanner(false)} />}
  </>
}

function timerLabel(seconds: number) {
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor(seconds / 60) % 60
  return [...(hours ? [hours] : []), minutes, seconds % 60].map((part) => String(part).padStart(2, '0')).join(':')
}

export function Productivity() {
  const sessions = useData<StudySession[]>('/sessions')
  const settings = useData<Settings>('/settings')
  const stats = useData<Stats>('/stats')
  const subjects = useData<Subject[]>('/subjects').data ?? []
  const [subject, setSubject] = useState<number | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [breakUntil, setBreakUntil] = useState<number | null>(null)
  const active = sessions.data?.find((item) => ['running', 'paused'].includes(item.status))
  const action = useAction()
  const form = useForm('/sessions', 'POST', (data) => ({ subject_id: asId(data.get('subject_id')), target: Number(data.get('minutes')) * 60 }))
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(id)
  }, [])
  const remaining = active ? Math.max(0, active.target - sessionElapsed(active, now)) : 0
  const breakRemaining = breakUntil ? Math.max(0, Math.ceil((breakUntil - now) / 1000)) : null
  return <>
    <PageTitle title="Produtividade" description="Registre sessões de foco e acompanhe suas metas de estudo." />
    <div className="dashboard-columns">
      <Panel title="Cronômetro de foco" icon={Clock3}>
        <DataView result={sessions}>{() => <div className="stack">
          {active ? <>
            <div className="timer" aria-label="Tempo restante">{timerLabel(remaining)}</div>
            <p className="muted">{remaining ? labelStatus[active.status] : 'Tempo de foco completo'}</p>
            <div className="actions">{(active.status === 'running' ? ['pause', 'finish', 'cancel'] : ['resume', 'finish', 'cancel']).map((operation) =>
              <button className={'btn ' + (operation === 'finish' ? 'primary' : operation === 'cancel' ? 'danger' : '')} disabled={action.busy} key={operation}
                onClick={() => action.run(() => api('/sessions/' + active.id + '/' + operation, 'POST'))}>{({ pause: 'Pausar', resume: 'Retomar', finish: 'Concluir', cancel: 'Cancelar' })[operation]}</button>)}</div>
          </> : <>
            {breakRemaining !== null && <div><div className="timer">{timerLabel(breakRemaining)}</div><p className="muted">{breakRemaining ? 'Intervalo' : 'Intervalo concluído'}</p></div>}
            <form className="stack" onSubmit={(event) => { setBreakUntil(null); form.submit(event) }}>
              <div className="form-grid"><SubjectFields subjects={subjects} subject={subject} onChange={setSubject} />
                <Field label="Minutos para focar"><input key={settings.data?.focus_minutes} name="minutes" type="number" required min={1} max={240} defaultValue={settings.data?.focus_minutes ?? 25} /></Field>
              </div>
              <FormError error={form.error} /><div className="actions"><Submit busy={form.busy}>Iniciar foco</Submit><button type="button" className="btn" onClick={() => setBreakUntil(breakRemaining ? null : Date.now() + 60000 * (settings.data?.break_minutes ?? 5))}>{breakRemaining ? 'Encerrar intervalo' : 'Iniciar intervalo'}</button></div>
            </form>
          </>}
          <FormError error={action.error} />
        </div>}</DataView>
      </Panel>
      <Panel title="Tempo de estudo" icon={Target}><DataView result={stats}>{(items) => <div className="stack">
        <Goal label="Meta de hoje" current={items.daily.find((item) => item.day === localDay())?.minutes ?? 0} target={items.daily_goal} />
        <Goal label="Meta semanal" current={items.daily.slice(-7).reduce((sum, item) => sum + item.minutes, 0)} target={items.weekly_goal} />
      </div>}</DataView></Panel>
    </div>
    <div className="sections space-top"><Panel title="Histórico de sessões"><DataView result={sessions}>{(items) => {
      const history = items.filter((item) => !['running', 'paused'].includes(item.status))
      return history.length ? <div className="stack">{history.map((item) => <article key={item.id} className="list-item"><div><strong>{subjects.find((entry) => entry.id === item.subject_id)?.name ?? 'Sessão de foco'}</strong><small>{timestamp(item.created)} · {labelStatus[item.status]}</small></div><span className="badge">{timerLabel(item.elapsed)}</span></article>)}</div> :
        <Empty title="Nenhuma sessão registrada" icon={Clock3} />
    }}</DataView></Panel></div>
  </>
}

export function Performance() {
  const result = useData<Stats>('/stats')
  return <>
    <PageTitle title="Desempenho" description="Acompanhe suas revisões, retenção e tempo de estudo."><a className="btn" href="/api/exports/pdf?kind=reports"><Download size={16} />Exportar relatório</a></PageTitle>
    <DataView result={result}>{(data) => <div className="sections">
      <div className="grid-four">
        <Metric label="Revisões registradas" value={data.reviews} icon={BrainCircuit} color="indigo" />
        <Metric label="Taxa de acerto" value={percent(data.accuracy)} icon={Target} color="green" />
        <Metric label="Retenção estimada" value={percent(data.retention)} note={data.retention_count + ' cartões'} icon={Activity} color="cyan" />
        <Metric label="Tempo de estudo" value={readableMinutes(data.minutes)} icon={Clock3} color="gold" />
      </div>
      <div className="grid-two"><Panel title="Revisões" icon={BrainCircuit}><StudyChart data={data.daily} /></Panel><Panel title="Tempo de estudo" icon={Clock3}><StudyChart data={data.daily} study /></Panel></div>
      <div className="grid-two">
        {[{ title: 'Por disciplina', items: data.subjects }, { title: 'Por tópico', items: data.topics }].map(({ title, items }) => <Panel title={title} key={title}>
          {items.length ? <div className="table-wrap"><table className="report"><thead><tr><th>Nome</th><th>Revisões</th><th>Acertos</th></tr></thead><tbody>{items.map((item) => <tr key={item.id}><td>{item.name}</td><td>{item.reviews}</td><td>{item.correct}</td></tr>)}</tbody></table></div> : <Empty title="Nenhum dado registrado" />}
        </Panel>)}
      </div>
      <Panel title="Simulados concluídos">{data.exams.length ? <div className="stack">{data.exams.map((item) => <div className="list-item" key={item.id}><div><strong>Simulado</strong>{item.finished && <small>{timestamp(item.finished)}</small>}</div><span className="badge">{percent(item.score)}</span></div>)}</div> : <Empty icon={Activity} title="Nenhum simulado concluído" />}</Panel>
    </div>}</DataView>
  </>
}

function StudySettings({ initial }: { initial: Settings }) {
  const [saved, setSaved] = useState(false)
  const form = useForm('/settings', 'PATCH', (data) => ({
    retention: Number(data.get('retention')) / 100,
    daily_limit: Number(data.get('daily_limit')),
    daily_goal: Number(data.get('daily_goal')),
    weekly_goal: Number(data.get('weekly_goal')),
    focus_minutes: Number(data.get('focus_minutes')),
    break_minutes: Number(data.get('break_minutes')),
    availability: initial.availability.map((_, index) => Number(data.get('day-' + index))),
  }), () => setSaved(true))
  const fields = [
    { name: 'retention', label: 'Retenção desejada (%)', min: 70, max: 99, value: Math.round(initial.retention * 100) },
    { name: 'daily_limit', label: 'Limite diário de revisões', min: 1, max: 999, value: initial.daily_limit },
    { name: 'daily_goal', label: 'Meta diária (minutos)', min: 1, max: 1440, value: initial.daily_goal },
    { name: 'weekly_goal', label: 'Meta semanal (minutos)', min: 1, max: 10080, value: initial.weekly_goal },
    { name: 'focus_minutes', label: 'Foco (minutos)', min: 1, max: 180, value: initial.focus_minutes },
    { name: 'break_minutes', label: 'Intervalo (minutos)', min: 1, max: 60, value: initial.break_minutes },
  ]
  return <form className="stack" onSubmit={(event) => { setSaved(false); form.submit(event) }}>
    <div className="form-grid">{fields.map(({ name, label, min, max, value }) => <Field key={name} label={label}><input name={name} min={min} max={max} type="number" defaultValue={value} required /></Field>)}</div>
    <h3>Disponibilidade semanal em minutos</h3>
    <div className="grid-four">{['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'].map((day, index) =>
      <Field key={day} label={day}><input name={'day-' + index} type="number" min={0} max={1440} defaultValue={initial.availability[index] ?? 0} required /></Field>)}</div>
    {saved && <p role="status" className="muted">Preferências salvas.</p>}
    <FormError error={form.error} /><div className="actions"><Submit busy={form.busy}>Salvar preferências</Submit></div>
  </form>
}

type Backup = { name: string; created: string; size: number; kind: string }

function Backups() {
  const result = useData<Backup[]>('/backups')
  const action = useAction()
  const [restore, setRestore] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const form = useForm('/backups/' + encodeURIComponent(restore ?? '') + '/restore', 'POST', (data) => ({ confirmacao: asText(data.get('confirmacao')) }), () => {
    setRestore(null)
    setNotice('Backup restaurado.')
  })
  return <Panel title="Backup e exportação" actions={<button className="btn small" disabled={action.busy} onClick={() => action.run(() => api('/backups', 'POST'), () => setNotice('Backup criado.'))}>Criar backup</button>}>
    <div className="stack">
      <div className="actions"><a className="btn small" href="/api/exports/json">Exportar JSON</a><a className="btn small" href="/api/exports/csv">Flashcards em CSV</a><a className="btn small" href="/api/exports/anki">Exportar para o Anki</a></div>
      <FormError error={action.error} />{notice && <p className="muted" role="status">{notice}</p>}
      <DataView result={result}>{(items) => items.length ? items.map((item) => <article className="list-item" key={item.name}><div><strong>{item.name}</strong><small>{timestamp(item.created)} · {Math.ceil(item.size / 1024)} kB</small></div>
        <div className="actions"><a className="btn small" href={'/api/backups/' + encodeURIComponent(item.name)}><Download size={14} />Baixar</a><button className="btn small danger" onClick={() => { form.clear(); setRestore(item.name) }}>Restaurar</button></div>
      </article>) : <Empty icon={Download} title="Nenhum backup local" />}</DataView>
    </div>
    {restore && <Modal title="Restaurar este backup?" onClose={() => setRestore(null)}><form className="stack" onSubmit={form.submit}>
      <p className="muted">O conteúdo atual será substituído. O StudyFlow cria uma cópia local antes da restauração.</p>
      <Field label="Digite RESTAURAR para confirmar"><input name="confirmacao" pattern="RESTAURAR" required autoFocus /></Field>
      <FormError error={form.error} /><div className="actions"><Submit busy={form.busy}>Restaurar backup</Submit></div>
    </form></Modal>}
  </Panel>
}

export function Preferences({ theme, onTheme }: { theme: string; onTheme: (theme: string) => void }) {
  const data = useData<Settings>('/settings')
  return <>
    <PageTitle title="Configurações" description="Ajuste a aparência, o ritmo de estudo e os serviços opcionais." />
    <div className="sections">
      <Panel title="Aparência"><div className="actions"><button aria-pressed={theme === 'dark'} className={'btn ' + (theme === 'dark' ? 'primary' : '')} onClick={() => onTheme('dark')}>Tema escuro</button><button aria-pressed={theme === 'light'} className={'btn ' + (theme === 'light' ? 'primary' : '')} onClick={() => onTheme('light')}>Tema claro</button></div></Panel>
      <Panel title="Preferências de estudo"><DataView result={data}>{(initial) => <StudySettings initial={initial} />}</DataView></Panel>
      <AiPreferences /><Backups />
    </div>
  </>
}
