import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { BrainCircuit, Check, CircleHelp, Download, Layers3, Plus, RotateCw, Upload, X } from 'lucide-react'
import { api, params, useData, type Card, type Subject, type Topic } from './api'
import { asId, asText, shortDate, tags, timestamp } from './format'
import { DataView, Empty, Field, FormError, Modal, PageTitle, Panel, SubjectFields, Submit, useAction, useForm } from './ui'
import { Markdown, SavedSource } from './content'
import { Generate } from './tutor'
export { Exams } from './exams'

const difficulties = ['fácil', 'média', 'difícil']
const ratings = ['Errei', 'Difícil', 'Bom', 'Fácil']
type ReviewItem = { id: number; rating: number; scheduled: boolean; created: string }

function Difficulty({ initial, optional = false }: { initial?: string; optional?: boolean }) {
  return <Field label="Dificuldade"><select name="difficulty" defaultValue={initial ?? (optional ? '' : 'média')}>
    {optional && <option value="">Todas</option>}{difficulties.map((item) => <option key={item}>{item}</option>)}
  </select></Field>
}

function CardEditor({ item, onClose }: { item?: Card; onClose: () => void }) {
  const [subject, setSubject] = useState(item?.subject_id ?? null)
  const subjects = useData<Subject[]>('/subjects').data ?? []
  const topics = useData<Topic[]>('/topics').data ?? []
  const kinds = [...new Set(['pergunta', 'definição', 'lacuna', 'conceito', 'código', 'identificação de erros', 'imagem', 'vocabulário', ...(item ? [item.kind] : [])])]
  const form = useForm('/cards' + (item ? '/' + item.id : ''), item ? 'PATCH' : 'POST', (data) => ({
    front: asText(data.get('front')), back: asText(data.get('back')), kind: data.get('kind'), difficulty: data.get('difficulty'),
    tags: tags(data.get('tags')), subject_id: subject, topic_id: asId(data.get('topic_id')),
  }), onClose)
  return <Modal title={item ? 'Editar flashcard' : 'Novo flashcard'} onClose={onClose}>
    <form className="stack" onSubmit={form.submit}>
      <Field label="Frente"><textarea autoFocus name="front" required maxLength={20000} defaultValue={item?.front} /></Field>
      <Field label="Verso"><textarea name="back" required maxLength={20000} defaultValue={item?.back} /></Field>
      <div className="form-grid">
        <SubjectFields subjects={subjects} topics={topics} subject={subject} topic={item?.topic_id} onChange={setSubject} />
        <Field label="Tipo"><select name="kind" defaultValue={item?.kind ?? 'pergunta'}>{kinds.map((kind) => <option key={kind}>{kind}</option>)}</select></Field>
        <Difficulty initial={item?.difficulty} />
      </div>
      <Field label="Etiquetas, separadas por vírgula"><input name="tags" defaultValue={item?.tags.join(', ')} /></Field>
      <FormError error={form.error} /><div className="actions"><Submit busy={form.busy} /></div>
    </form>
  </Modal>
}

type ImportResult = { imported: number; duplicates: number; invalid: number[] }

function CardImport({ onClose }: { onClose: () => void }) {
  const [result, setResult] = useState<ImportResult>()
  const subjects = useData<Subject[]>('/subjects').data ?? []
  const form = useForm<ImportResult>('/cards/import', 'POST', (data) => {
    if (!data.get('subject_id')) data.delete('subject_id')
    return data
  }, setResult)
  return <Modal title="Importar flashcards" onClose={onClose}>
    <form className="stack" onSubmit={form.submit}>
      <p className="muted">Use um CSV UTF-8 com as colunas Frente e Verso, seguidas opcionalmente por Etiquetas, Tipo e Dificuldade.</p>
      <Field label="Arquivo CSV"><input name="file" type="file" accept=".csv,text/csv" required autoFocus /></Field>
      <Field label="Disciplina"><select name="subject_id"><option value="">Sem disciplina</option>
        {subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}
      </select></Field>
      <FormError error={form.error} />
      {result && <p role="status">{result.imported} importados · {result.duplicates} duplicados
        {result.invalid.length > 0 && ' · Registros inválidos: ' + result.invalid.join(', ')}</p>}
      <div className="actions"><Submit busy={form.busy}>Importar</Submit></div>
    </form>
  </Modal>
}

function CardHistory({ item, onClose }: { item: Card; onClose: () => void }) {
  const history = useData<ReviewItem[]>('/cards/' + item.id + '/reviews')
  return <Modal title="Histórico de revisões" onClose={onClose}>
    <p>{item.front}</p><p className="muted">Próxima revisão em {timestamp(item.due)}</p>
    <div className="stack space-top"><DataView result={history}>{(items) => items.length ? items.map((entry) => <div key={entry.id} className="list-item"><div><strong>{ratings[entry.rating - 1]}</strong><small>{timestamp(entry.created)}</small></div><span className="badge">{entry.scheduled ? 'Agendada' : 'Livre'}</span></div>) : <Empty title="Nenhuma revisão registrada" icon={BrainCircuit} />}</DataView></div>
  </Modal>
}

type CardFilters = { subject_id: number | null; topic_id: number | null; difficulty: string; q: string }

function Filters({ value, onChange, hideText = false }: { value: CardFilters; onChange: (value: CardFilters) => void; hideText?: boolean }) {
  const subjects = useData<Subject[]>('/subjects').data ?? []
  const topics = useData<Topic[]>('/topics').data ?? []
  return <div className={hideText ? 'grid-three' : 'grid-four'}>
    <Field label="Disciplina"><select value={value.subject_id ?? ''} onChange={(event) => onChange({ ...value, subject_id: Number(event.target.value) || null, topic_id: null })}><option value="">Todas</option>{subjects.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></Field>
    <Field label="Tópico"><select value={value.topic_id ?? ''} onChange={(event) => onChange({ ...value, topic_id: Number(event.target.value) || null })}><option value="">Todos</option>{topics.filter((item) => !value.subject_id || item.subject_id === value.subject_id).map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></Field>
    <Field label="Dificuldade"><select value={value.difficulty} onChange={(event) => onChange({ ...value, difficulty: event.target.value })}><option value="">Todas</option>{difficulties.map((item) => <option key={item}>{item}</option>)}</select></Field>
    {!hideText && <Field label="Buscar flashcards"><input type="search" value={value.q} onChange={(event) => onChange({ ...value, q: event.target.value })} /></Field>}
  </div>
}

const initialFilters: CardFilters = { subject_id: null, topic_id: null, difficulty: '', q: '' }

export function Cards() {
  const [query, setQuery] = useSearchParams()
  const [state, setState] = useState('active')
  const [filters, setFilters] = useState(() => ({ ...initialFilters, subject_id: asId(query.get('disciplina')) }))
  const [editor, setEditor] = useState<Card | true | null>(null)
  const [history, setHistory] = useState<Card | null>(null)
  const [generate, setGenerate] = useState(false)
  const [importing, setImporting] = useState(false)
  const [deck, setDeck] = useState<Card[]>()
  const action = useAction()
  const result = useData<Card[]>('/cards' + params({ state, ...filters }))
  const subjects = useData<Subject[]>('/subjects').data ?? []
  const subjectName = subjects.find((item) => item.id === filters.subject_id)?.name ?? 'Flashcards'
  const activeEditor = editor || (query.get('acao') === 'criar' && true)
  return <>
    <PageTitle title="Flashcards" description="Crie cartões de estudo e organize a prática de recuperação.">
      <button className="btn" onClick={() => setImporting(true)}><Upload size={16} />Importar CSV</button>
      <a className="btn" href="/api/exports/anki"><Download size={16} />Exportar para o Anki</a>
      <button className="btn" onClick={() => setGenerate(true)}>Gerar com IA</button>
      <button className="btn primary" onClick={() => setEditor(true)}><Plus size={17} />Novo flashcard</button>
    </PageTitle>
    <Panel>
      <div className="tabs">{Object.entries({ active: 'Ativos', archived: 'Arquivados', trash: 'Lixeira' }).map(([value, label]) => <button key={value} aria-pressed={state === value} onClick={() => setState(value)}>{label}</button>)}</div>
      <div className="stack">
        <Filters value={filters} onChange={setFilters} />
        <FormError error={action.error} />
        <DataView result={result}>{(items) => {
          const highlighted = Number(query.get('item'))
          return items.length ? <>
            {state === 'active' && <div className="study-launch">
              <div><strong>{subjectName}</strong><p className="muted">{items.length} {items.length === 1 ? 'cartão disponível' : 'cartões disponíveis'} para praticar.</p></div>
              <div className="actions">
                <button className="btn primary" onClick={() => setDeck(items)}>Praticar cartões</button>
              </div>
            </div>}
            <div className="grid-two">{items.map((item) => <article className={'panel panel-soft stack' + (item.id === highlighted ? ' highlighted' : '')} key={item.id}>
            <div><Markdown body={item.front} /><small>{[item.kind, item.difficulty, subjects.find((entry) => entry.id === item.subject_id)?.name, ...item.tags].filter(Boolean).join(' · ')}</small></div>
            <details className="segment" open={item.id === highlighted || undefined}><summary>Mostrar verso</summary><Markdown body={item.back} /></details>
            {item.source_id && <SavedSource id={item.source_id} />}
            <div className="actions">
              {state === 'active' && <button className="btn small" onClick={() => setDeck([item])}>Praticar</button>}
              {state !== 'trash' && <><button className="btn small" onClick={() => setEditor(item)}>Editar</button><button className="btn small" onClick={() => setHistory(item)}>Histórico</button></>}
              {state === 'active' ? <button className="btn small" disabled={action.busy} onClick={() => action.run(() => api('/cards/' + item.id, 'PATCH', { archived: true }))}>Arquivar</button> :
                <button className="btn small" disabled={action.busy} onClick={() => action.run(() => api('/cards/' + item.id, 'PATCH', { archived: false, deleted: false }))}>Restaurar</button>}
              {state !== 'trash' && <button className="btn small danger" disabled={action.busy} onClick={() => action.run(() => api('/cards/' + item.id, 'DELETE'))}>Mover para lixeira</button>}
            </div>
          </article>)}</div></> : <Empty title="Nenhum flashcard" text="Crie um flashcard ou ajuste os filtros." icon={Layers3} />
        }}</DataView>
      </div>
    </Panel>
    {activeEditor && <CardEditor item={activeEditor === true ? undefined : activeEditor} onClose={() => { setEditor(null); if (query.has('acao')) setQuery({}) }} />}
    {importing && <CardImport onClose={() => setImporting(false)} />}
    {history && <CardHistory item={history} onClose={() => setHistory(null)} />}
    {generate && <Generate kind="cards" initialSubject={filters.subject_id} onClose={() => setGenerate(false)} />}
    {deck && <StudyDeck cards={deck} title={subjectName} onClose={() => setDeck(undefined)} />}
  </>
}

const reviewModes = { due: 'Programadas', new: 'Novos cartões', errors: 'Erros', free: 'Livre', intensive: 'Intensivo' } as const
type ReviewMode = keyof typeof reviewModes

function Forecast({ value }: { value: string }) {
  const minutes = Math.max(1, Math.round((Date.parse(value) - Date.now()) / 60000))
  if (minutes < 60) return <small>~{minutes} min</small>
  if (minutes < 1440) return <small>~{Math.round(minutes / 60)} h</small>
  return <small>{shortDate(value)}</small>
}

function StudyDeck({ cards, title, onClose }: {
  cards: Card[]; title: string; onClose: () => void
}) {
  const [index, setIndex] = useState(0)
  const [deck] = useState(cards)
  const [closing, setClosing] = useState(false)
  const current = deck[index]
  useEffect(() => {
    if (!closing) return
    const timeout = window.setTimeout(onClose, motionReduced() ? 0 : 180)
    return () => window.clearTimeout(timeout)
  }, [closing, onClose])
  return <Modal title={'Estudar · ' + title} onClose={() => setClosing(true)}
    className={'study-modal' + (closing ? ' study-closing' : '')}>
    <div className="study-layout">
      <div className="stack study-deck">
        {current ? <>
          <div className="study-progress"><span>Cartão {index + 1} de {deck.length}</span><progress aria-label="Progresso dos cartões" value={index} max={deck.length} /></div>
          <ReviewCard key={current.id} item={current} scheduled={Date.parse(current.due) <= Date.now()}
            onGrade={() => setIndex((previous) => previous + 1)} />
        </> : <Empty title="Cartões concluídos" text={deck.length + ' avaliações registradas.'} icon={BrainCircuit} />}
      </div>
    </div>
  </Modal>
}

const motionReduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

function ReviewCard({ item, scheduled, onGrade }: { item: Card; scheduled: boolean; onGrade: () => void }) {
  const [flipped, setFlipped] = useState(false)
  const [grade, setGrade] = useState<number>()
  const [slide, setSlide] = useState(0)
  const pointer = useRef<{ x: number; y: number; id: number } | null>(null)
  const submitting = useRef(false)
  const mounted = useRef(false)
  const forecast = useData<Record<string, string>>('/cards/' + item.id + '/forecast', scheduled && flipped)
  const action = useAction()
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  function rate(index: number) {
    if (!flipped || submitting.current || grade !== undefined) return
    submitting.current = true
    void action.run(() => api('/cards/' + item.id + '/reviews', 'POST', { rating: index + 1, scheduled }),
      async () => {
        if (!mounted.current) return
        setGrade(index)
        await new Promise((resolve) => window.setTimeout(resolve, motionReduced() ? 80 : 460))
        if (mounted.current) onGrade()
      }).finally(() => { submitting.current = false })
  }
  function beginSwipe(event: PointerEvent<HTMLDivElement>) {
    if (!flipped || submitting.current || grade !== undefined || !event.isPrimary || event.button !== 0
      || (event.target instanceof Element && event.target.closest('a, button'))) return
    pointer.current = { x: event.clientX, y: event.clientY, id: event.pointerId }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  function drag(event: PointerEvent<HTMLDivElement>) {
    const origin = pointer.current
    if (origin?.id === event.pointerId) setSlide(Math.max(-105, Math.min(105, event.clientX - origin.x)))
  }
  function resetSwipe() {
    pointer.current = null
    setSlide(0)
  }
  function release(event: PointerEvent<HTMLDivElement>) {
    const origin = pointer.current
    if (origin?.id !== event.pointerId) return
    const distance = event.clientX - origin.x
    resetSwipe()
    if (Math.abs(distance) >= 65 && Math.abs(distance) > 1.25 * Math.abs(event.clientY - origin.y)) rate(distance < 0 ? 0 : 2)
  }
  return <div className="stack">
    <div className={'study-card-stage' + (grade === undefined ? '' : grade === 0 ? ' grade-out-left' : ' grade-out-right')}
      onPointerDown={beginSwipe} onPointerMove={drag} onPointerUp={release} onPointerCancel={resetSwipe} onLostPointerCapture={resetSwipe}>
      <div className={'study-card-move' + (slide ? ' is-dragging' : '')}
        style={slide ? { transform: 'translateX(' + slide + 'px) rotate(' + slide / 26 + 'deg)' } : undefined}>
        <div className={'study-card-rotation' + (flipped ? ' flipped' : '')}>
          <div className="study-face face-front" inert={flipped}>
            <Layers3 size={26} aria-hidden="true" /><span className="badge">Frente</span>
            <div className="study-face-content"><Markdown body={item.front} /></div>
          </div>
          <div className="study-face face-back" inert={!flipped}>
            <RotateCw size={26} aria-hidden="true" /><span className="badge">Verso</span>
            <div className="study-face-content"><Markdown body={item.back} /></div>
            {flipped && item.source_id && <SavedSource id={item.source_id} />}
          </div>
        </div>
      </div>
      {grade !== undefined && <div className={'grade-feedback grade-' + grade} role="status">
        {grade === 0 ? <X size={22} /> : <Check size={22} />}{ratings[grade]}
      </div>}
    </div>
    {flipped ? <>
      <p className="muted">Como foi lembrar a resposta? {scheduled ? 'Sua avaliação ajusta a próxima revisão.' : 'Esta prática mantém a data já programada.'}</p>
      <div className="grid-four">{ratings.map((label, index) => <button key={label} className={'btn grade grade-' + index}
        disabled={action.busy || grade !== undefined} onClick={() => rate(index)}>{label}{forecast.data?.[index + 1] && <Forecast value={forecast.data[index + 1]} />}</button>)}</div>
      <small className="muted">Na resposta, deslize para a esquerda para marcar Errei ou para a direita para marcar Bom.</small>
    </> : <div className="actions"><button className="btn primary" onClick={() => setFlipped(true)}>Mostrar resposta</button></div>}
    <FormError error={action.error} />
  </div>
}

export function Reviews() {
  const [mode, setMode] = useState<ReviewMode>('due')
  const [filters, setFilters] = useState(initialFilters)
  const [consumed, setConsumed] = useState<number[]>([])
  const result = useData<Card[]>('/cards' + params({ mode, ...filters }))
  const scheduled = mode === 'due' || mode === 'new'
  return <>
    <PageTitle title="Revisões" description="Pratique a recuperação e avalie o que você lembrou.">
      <Link className="btn" to="/flashcards">Ver flashcards</Link>
    </PageTitle>
    <div className="sections">
      <Panel>
        <div className="tabs">{Object.entries(reviewModes).map(([key, label]) => <button aria-pressed={mode === key} key={key} onClick={() => { setMode(key as ReviewMode); setConsumed([]) }}>{label}</button>)}</div>
        <Filters value={filters} hideText onChange={(value) => { setFilters(value); setConsumed([]) }} />
      </Panel>
      <Panel title={reviewModes[mode]} icon={BrainCircuit} actions={<span className="badge">{scheduled ? 'Repetição espaçada' : 'Prática sem reagendar'}</span>}>
        <DataView result={result}>{(items) => {
          const remaining = items.filter((item) => !consumed.includes(item.id))
          return remaining.length ? <div className="stack"><p className="muted">{remaining.length} {remaining.length === 1 ? 'cartão disponível' : 'cartões disponíveis'}{consumed.length ? ' · ' + consumed.length + ' revisados' : ''}</p>
            <ReviewCard key={mode + '-' + remaining[0].id} item={remaining[0]} scheduled={scheduled} onGrade={() => setConsumed((ids) => [...ids, remaining[0].id])} />
          </div> : <Empty icon={BrainCircuit} title={consumed.length ? 'Sessão concluída' : 'Nenhum flashcard para revisar'} text={consumed.length ? consumed.length + ' revisões registradas nesta sessão.' : 'Crie flashcards ou experimente outro modo de revisão.'}>
            {consumed.length && !scheduled ? <button className="btn small" onClick={() => setConsumed([])}>Recomeçar</button> : <Link className="btn small" to="/flashcards">Abrir flashcards</Link>}
          </Empty>
        }}</DataView>
      </Panel>
    </div>
  </>
}

type Mistake = {
  key: string; count: number; last: string; reviewed: boolean; front: string; back: string; card_id: number | null
  question_id: number | null; source_id: number | null; difficulty: string; subject_id: number | null; topic_id: number | null
}

export function Errors() {
  const [filters, setFilters] = useState(initialFilters)
  const [reviewed, setReviewed] = useState('')
  const [minimum, setMinimum] = useState(1)
  const result = useData<Mistake[]>('/errors' + params({ ...filters, reviewed, minimum }))
  const subjects = useData<Subject[]>('/subjects').data ?? []
  const action = useAction()
  const [created, setCreated] = useState<Record<string, number>>({})
  return <>
    <PageTitle title="Banco de erros" description="Retome questões erradas e flashcards que exigem mais prática.">
      <Link className="btn" to="/revisoes">Abrir revisões</Link>
    </PageTitle>
    <div className="sections">
      <Panel><div className="stack">
        <Filters value={filters} onChange={setFilters} hideText />
        <div className="grid-three">
          <Field label="Estado"><select value={reviewed} onChange={(event) => setReviewed(event.target.value)}><option value="">Todos</option><option value="false">Pendentes</option><option value="true">Revisados</option></select></Field>
          <Field label="Ocorrências mínimas"><input type="number" min={1} value={minimum} onChange={(event) => setMinimum(Math.max(1, Number(event.target.value)))} /></Field>
        </div>
        <FormError error={action.error} />
      </div></Panel>
      <Panel title="Erros registrados" icon={CircleHelp}>
        <DataView result={result}>{(items) => items.length ? <div className="stack">{items.map((item) => <article className="list-item" key={item.key}>
          <div><Markdown body={item.front} /><small>{[item.card_id ? 'Flashcard' : 'Simulado', subjects.find((subject) => subject.id === item.subject_id)?.name, item.difficulty, item.count + ' ocorrência(s)', timestamp(item.last), item.reviewed ? 'Revisado' : 'Pendente'].filter(Boolean).join(' · ')}</small>
            <details className="segment"><summary>Ver resposta</summary><Markdown body={item.back} />{item.source_id && <SavedSource id={item.source_id} />}</details>
          </div>
          <div className="actions">{!item.reviewed && <button className="btn small" disabled={action.busy} onClick={() => action.run(() => api('/errors/' + item.key + '/reviewed', 'POST'))}>Marcar como revisado</button>}
            {item.card_id || created[item.key] ? <Link className="btn small" to={'/flashcards?item=' + (item.card_id || created[item.key])}>Abrir flashcard</Link> : <button className="btn small" disabled={action.busy} onClick={() => action.run(() => api<Card>('/errors/' + item.key + '/flashcard', 'POST'), (card) => setCreated((entries) => ({ ...entries, [item.key]: card.id })))}>Criar flashcard</button>}
          </div>
        </article>)}</div> : <Empty icon={CircleHelp} title="Nenhum erro encontrado" text="Os erros nas revisões e nos simulados aparecem aqui." />}</DataView>
      </Panel>
    </div>
  </>
}
