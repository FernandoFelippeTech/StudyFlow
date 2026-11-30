import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Download, FileText, FolderOpen, NotebookPen, Plus, Upload } from 'lucide-react'
import { api, params, useData, type Card, type Course, type Material, type Note, type Segment, type Semester, type Subject, type Topic } from './api'
import { asId, asText, shortDate, tags, timestamp } from './format'
import { DataView, Empty, Field, FormError, Modal, PageTitle, Panel, SubjectFields, Submit, labelStatus, useAction, useForm } from './ui'
import { Markdown, SavedSource } from './content'
import { Generate, providerNames, type AISettings } from './tutor'

const academicKinds = {
  courses: { label: 'Cursos', singular: 'curso' },
  semesters: { label: 'Semestres', singular: 'semestre' },
  subjects: { label: 'Disciplinas', singular: 'disciplina' },
  topics: { label: 'Tópicos', singular: 'tópico' },
}
type AcademicKind = keyof typeof academicKinds
type AcademicItem = Course | Semester | Subject | Topic
type State = 'active' | 'archived' | 'trash'
const stateLabels: Record<State, string> = { active: 'Ativos', archived: 'Arquivados', trash: 'Lixeira' }

function StateTabs({ state, onChange }: { state: State; onChange: (value: State) => void }) {
  return <div className="tabs">{Object.entries(stateLabels).map(([key, label]) =>
    <button type="button" key={key} aria-pressed={state === key} onClick={() => onChange(key as State)}>{label}</button>)}</div>
}

function AcademicEditor({ kind, item, onClose }: { kind: AcademicKind; item?: AcademicItem; onClose: () => void }) {
  const navigate = useNavigate()
  const courses = useData<Course[]>('/courses').data ?? []
  const semesters = useData<Semester[]>('/semesters').data ?? []
  const subjects = useData<Subject[]>('/subjects').data ?? []
  const topics = useData<Topic[]>('/topics').data ?? []
  const [course, setCourse] = useState<number | null>(item && 'course_id' in item ? item.course_id : null)
  const [semester, setSemester] = useState<number | null>(item && 'semester_id' in item ? item.semester_id : null)
  const [subject, setSubject] = useState<number | null>(item && 'subject_id' in item ? item.subject_id : null)
  const [lastSaved, setLastSaved] = useState<AcademicItem>()
  const creatingSubject = kind === 'subjects' && !item
  const form = useForm<AcademicItem>('/' + kind + (item ? '/' + item.id : ''), item ? 'PATCH' : 'POST', (data) => ({
    name: asText(data.get('name')), description: asText(data.get('description')), tags: tags(data.get('tags')),
    position: Number(data.get('position')),
    ...(kind === 'courses' && { modality: asText(data.get('modality')) }),
    ...(kind === 'semesters' && { course_id: course, start: data.get('start') || null, end: data.get('end') || null }),
    ...(kind === 'subjects' && { course_id: course, semester_id: asId(data.get('semester_id')), color: data.get('color'), priority: Number(data.get('priority')) }),
    ...(kind === 'topics' && { subject_id: subject, parent_id: asId(data.get('parent_id')) }),
  }), (created, submitted) => {
    if (creatingSubject && submitted.get('after_save') !== 'import') {
      setLastSaved(created)
      return
    }
    onClose()
    if (creatingSubject) navigate('/biblioteca' + params({ acao: 'importar', disciplina: created.id }))
  })
  return <Modal title={(item ? 'Editar ' : 'Novo registro de ') + academicKinds[kind].singular} onClose={onClose}>
    <form key={lastSaved?.id} onSubmit={form.submit} className="stack">
      <div className="form-grid">
        <Field label="Nome"><input name="name" defaultValue={item?.name} maxLength={180} required autoFocus /></Field>
        <Field label="Etiquetas, separadas por vírgula"><input name="tags" defaultValue={item?.tags.join(', ')} /></Field>
        {kind === 'courses' && <Field label="Modalidade"><input name="modality" defaultValue={item && 'modality' in item ? item.modality : 'Graduação'} required /></Field>}
        {(kind === 'semesters' || kind === 'subjects') && <Field label="Curso"><select name="course_id" value={course ?? ''} onChange={(event) => {
          setCourse(asId(event.target.value))
          setSemester(null)
        }} required>
          <option value="">Selecione um curso</option>{courses.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
        </select></Field>}
        {kind === 'subjects' && <>
          <Field label="Semestre"><select name="semester_id" value={semester ?? ''} onChange={(event) => setSemester(asId(event.target.value))}>
            <option value="">Sem semestre</option>{semesters.filter((entry) => entry.course_id === course).map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
          </select></Field>
          <Field label="Cor"><input type="color" name="color" defaultValue={item && 'color' in item ? item.color : '#1ef170'} /></Field>
          <Field label="Prioridade"><input type="number" name="priority" min="1" max="5" required defaultValue={item && 'priority' in item ? item.priority : 1} /></Field>
        </>}
        {kind === 'semesters' && <>
          <Field label="Início"><input type="date" name="start" defaultValue={item && 'start' in item ? item.start ?? '' : ''} /></Field>
          <Field label="Término"><input type="date" name="end" defaultValue={item && 'end' in item ? item.end ?? '' : ''} /></Field>
        </>}
        {kind === 'topics' && <>
          <SubjectFields subjects={subjects} subject={subject} onChange={setSubject} required />
          <Field label="Tópico principal"><select name="parent_id" key={subject} defaultValue={item && 'parent_id' in item && item.subject_id === subject ? item.parent_id ?? '' : ''}>
            <option value="">Sem tópico principal</option>{topics.filter((entry) => entry.subject_id === subject && entry.id !== item?.id).map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
          </select></Field>
        </>}
        <Field label="Ordem de exibição"><input type="number" name="position" defaultValue={item?.position ?? 0} /></Field>
      </div>
      <Field label="Descrição"><textarea name="description" defaultValue={item?.description} maxLength={20000} /></Field>
      <FormError error={form.error} />
      <div className="actions">{creatingSubject ? <>
        <button type="submit" className="btn" disabled={form.busy}>Salvar e limpar</button>
        <button type="submit" name="after_save" value="import" className="btn primary" disabled={form.busy}>Salvar e importar material</button>
      </> : <Submit busy={form.busy} />}</div>
    </form>
    <div aria-live="polite" role="status">{form.busy && creatingSubject ? 'Salvando…' : lastSaved ? 'Disciplina salva: ' + lastSaved.name : ''}</div>
  </Modal>
}

function namedPayload(item: AcademicItem | Note, flags: Record<string, boolean>) {
  return {
    name: item.name,
    ...('course_id' in item && { course_id: item.course_id }),
    ...('subject_id' in item && { subject_id: item.subject_id }),
    ...flags,
  }
}

function RecordActions({ path, item, state, onEdit }: { path: string; item: AcademicItem | Note; state: State; onEdit: () => void }) {
  const action = useAction()
  const target = path + '/' + item.id
  return <div className="stack">
    <div className="actions">
      {state !== 'trash' && <button className="btn small" onClick={onEdit}>Editar</button>}
      {state === 'active' && <button className="btn small" disabled={action.busy} onClick={() => action.run(() => api(target, 'PATCH', namedPayload(item, { archived: true })))}>Arquivar</button>}
      {state !== 'active' && <button className="btn small" disabled={action.busy} onClick={() => action.run(() => api(target, 'PATCH', namedPayload(item, { archived: false, deleted: false })))}>Restaurar</button>}
      {state !== 'trash' && <button className="btn small danger" disabled={action.busy} onClick={() => action.run(() => api(target, 'DELETE'))}>Mover para lixeira</button>}
    </div>
    <FormError error={action.error} />
  </div>
}

export function Academic() {
  const [query] = useSearchParams()
  const [kind, setKind] = useState<AcademicKind>('subjects')
  const [state, setState] = useState<State>('active')
  const [editor, setEditor] = useState<AcademicItem | true | null>(null)
  const [filter, setFilter] = useState('')
  const result = useData<AcademicItem[]>('/' + kind + params({ state, q: filter }))
  const courses = useData<Course[]>('/courses').data ?? []
  const subjects = useData<Subject[]>('/subjects').data ?? []
  const allTopics = useData<Topic[]>('/topics').data ?? []
  const semesters = useData<Semester[]>('/semesters').data ?? []
  return <>
    <PageTitle title="Disciplinas" description="Organize cursos, semestres, disciplinas e tópicos.">
      <button className="btn primary" onClick={() => setEditor(true)}><Plus size={17} />Adicionar {academicKinds[kind].singular}</button>
    </PageTitle>
    <Panel>
      <div className="tabs">{Object.entries(academicKinds).map(([key, value]) =>
        <button type="button" key={key} aria-pressed={kind === key} onClick={() => { setKind(key as AcademicKind); setFilter('') }}>{value.label}</button>)}</div>
      <StateTabs state={state} onChange={setState} />
      <div className="stack"><Field label={'Buscar em ' + academicKinds[kind].label.toLowerCase()}><input type="search" value={filter} onChange={(event) => setFilter(event.target.value)} /></Field>
        <DataView result={result}>{(items) => items.length ? <div className="stack">{items.map((item) => {
          const courseName = 'course_id' in item ? courses.find((entry) => entry.id === item.course_id)?.name : null
          const subjectName = 'subject_id' in item ? subjects.find((entry) => entry.id === item.subject_id)?.name : null
          const semesterName = 'semester_id' in item ? semesters.find((entry) => entry.id === item.semester_id)?.name : null
          const parentName = 'parent_id' in item ? allTopics.find((entry) => entry.id === item.parent_id)?.name : null
          const meta = [courseName, subjectName, semesterName, parentName, 'modality' in item ? item.modality : null,
            'priority' in item ? 'Prioridade ' + item.priority : null].filter(Boolean).join(' · ')
          return <article key={item.id} className={'list-item' + (kind === 'subjects' && Number(query.get('item')) === item.id ? ' highlighted' : '')}>
            <div><h3 className="row">{'color' in item && <i className="dot" style={{ backgroundColor: item.color }} />}{item.name}</h3>
              {meta && <small>{meta}</small>}{item.description && <p>{item.description}</p>}{Boolean(item.tags.length) && <small>{item.tags.join(' · ')}</small>}</div>
            <div className="stack">
              {kind === 'subjects' && state === 'active' && <Link className="btn small" to={'/flashcards' + params({ disciplina: item.id })}>Estudar disciplina</Link>}
              <RecordActions path={'/' + kind} item={item} state={state} onEdit={() => setEditor(item)} />
            </div>
          </article>
        })}</div> : <Empty title="Nenhum registro" text={kind === 'subjects' && !courses.length && state === 'active' && !filter ? 'Cadastre um curso para organizar suas disciplinas.' : 'Os registros correspondentes aparecerão aqui.'}>
          {kind === 'subjects' && !courses.length && state === 'active' && !filter && <button className="btn small" onClick={() => { setKind('courses'); setEditor(true) }}>Cadastrar curso</button>}
        </Empty>}</DataView>
      </div>
    </Panel>
    {editor && <AcademicEditor kind={kind} item={editor === true ? undefined : editor} onClose={() => setEditor(null)} />}
  </>
}

function ImportMaterial({ initialSubject, onClose }: { initialSubject: number | null; onClose: () => void }) {
  const navigate = useNavigate()
  const [mode, setMode] = useState<'file' | 'text'>('file')
  const [subject, setSubject] = useState(initialSubject)
  const ai = useData<AISettings>('/ai/settings').data
  const provider = ai?.provider
  const ready = provider === 'openai' ? ai?.openai_plan_authorized && ai.model : ai?.gemini_configured && ai.gemini_free_tier
  const [authorizedProvider, setAuthorizedProvider] = useState<AISettings['provider']>()
  const [cardCount, setCardCount] = useState(5)
  const autoProvider = ready && provider === authorizedProvider ? provider : undefined
  const [files, setFiles] = useState<File[]>([])
  const [progress, setProgress] = useState(0)
  const [failures, setFailures] = useState<string[]>([])
  const subjects = useData<Subject[]>('/subjects').data ?? []
  const upload = useAction()
  function finishImport() {
    onClose()
    if (autoProvider) navigate('/tutor?aba=rascunhos')
  }
  const manual = useForm('/materials/text', 'POST', (data) => ({
    name: asText(data.get('name')), body: String(data.get('body')), subject_id: subject,
    ...(autoProvider && { auto_provider: autoProvider, card_count: cardCount }),
  }), finishImport)

  async function sendFiles() {
    const errors: string[] = []
    setProgress(0)
    setFailures([])
    await upload.run(async () => {
      const remaining: File[] = []
      for (const [index, file] of files.entries()) {
        const body = new FormData()
        body.set('file', file)
        if (subject !== null) body.set('subject_id', String(subject))
        if (autoProvider) {
          body.set('auto_provider', autoProvider)
          body.set('card_count', String(cardCount))
        }
        try {
          await api('/materials', 'POST', body)
        } catch (cause) {
          remaining.push(file)
          errors.push(file.name + ' · ' + (cause instanceof Error ? cause.message : 'Falha de importação.'))
        } finally {
          setProgress(index + 1)
        }
      }
      setFailures(errors)
      if (remaining.length) setFiles(remaining)
      else finishImport()
    })
  }

  function selectFiles(selection: FileList | null) {
    const chosen = Array.from(selection ?? [])
    setProgress(0)
    setFailures(chosen.length > 25 ? ['Selecione no máximo 25 arquivos por lote.'] : [])
    setFiles(chosen.length > 25 ? [] : chosen)
  }

  const generation = <fieldset className="stack" disabled={upload.busy || manual.busy}>
    <legend>Flashcards a partir do material</legend>
    {ready && provider ? <>
      <label className="toggle">
        <input type="checkbox" checked={autoProvider === provider} onChange={(event) => setAuthorizedProvider(event.target.checked ? provider : undefined)} />
        Gerar flashcards assim que o texto for extraído
      </label>
      {autoProvider && <>
        <p className="muted">Autorizo enviar trechos dos materiais desta importação para {providerNames[autoProvider]}. Os cartões ficam aguardando aprovação.</p>
        <Field label="Máximo de cartões por material"><input type="number" min={1} max={20} required value={cardCount || ''} onChange={(event) => setCardCount(Number(event.target.value))} /></Field>
      </>}
    </> : <p className="muted">Configure um provedor de IA para gerar flashcards durante a importação.</p>}
  </fieldset>

  return <Modal title="Importar material" onClose={upload.busy ? () => undefined : onClose}>
    <div className="tabs">
      <button aria-pressed={mode === 'file'} disabled={upload.busy} onClick={() => setMode('file')}>Arquivo</button>
      <button aria-pressed={mode === 'text'} disabled={upload.busy} onClick={() => setMode('text')}>Texto manual</button>
    </div>
    {mode === 'file' ? <form className="stack" onSubmit={(event) => { event.preventDefault(); void sendFiles() }}>
      <fieldset className="stack" disabled={upload.busy} onDragOver={(event) => event.preventDefault()} onDrop={(event) => {
        event.preventDefault()
        if (!upload.busy) selectFiles(event.dataTransfer.files)
      }}>
        <legend>Seleção de arquivos</legend>
        <Field label="Arquivo"><input type="file" name="file" multiple autoFocus onChange={(event) => selectFiles(event.target.files)} /></Field>
        <p className="muted">Arraste arquivos para esta área ou use o seletor. PDF, DOCX, PPTX, imagens, texto e código.</p>
        {files.length > 0 && <p>{files.length} {files.length === 1 ? 'arquivo selecionado' : 'arquivos selecionados'}</p>}
      </fieldset>
      <SubjectFields subjects={subjects} subject={subject} onChange={setSubject} />
      {generation}
      {upload.busy && <progress aria-label="Progresso da importação" value={progress} max={files.length} />}
      {failures.map((message, index) => <FormError key={index} error={message} />)}
      <FormError error={upload.error} />
      <div className="actions"><button type="submit" className="btn primary" disabled={upload.busy || files.length === 0}>{upload.busy ? 'Importando…' : 'Importar'}</button></div>
    </form> : <form className="stack" onSubmit={manual.submit}>
      <Field label="Nome"><input name="name" maxLength={160} required autoFocus /></Field>
      <Field label="Conteúdo"><textarea name="body" maxLength={300000} rows={7} required /></Field>
      <SubjectFields subjects={subjects} subject={subject} onChange={setSubject} />
      {generation}
      <FormError error={manual.error} /><div className="actions"><Submit busy={manual.busy}>Importar</Submit></div>
    </form>}
  </Modal>
}

function Classify({ item, onClose }: { item: Material; onClose: () => void }) {
  const [subject, setSubject] = useState(item.subject_id)
  const subjects = useData<Subject[]>('/subjects').data ?? []
  const topics = useData<Topic[]>('/topics').data ?? []
  const form = useForm('/materials/' + item.id, 'PATCH', (data) => ({
    subject_id: subject, topic_ids: data.getAll('topic_ids').map(Number),
  }), onClose)
  return <Modal title="Classificar material" onClose={onClose}><form className="stack" onSubmit={form.submit}>
    <SubjectFields subjects={subjects} subject={subject} onChange={setSubject} />
    <fieldset className="stack" key={subject}><legend>Tópicos</legend>{topics.filter((topic) => topic.subject_id === subject).map((topic) => <label className="toggle" key={topic.id}><input name="topic_ids" type="checkbox" value={topic.id} defaultChecked={subject === item.subject_id && item.topic_ids?.includes(topic.id)} />{topic.name}</label>)}</fieldset>
    <FormError error={form.error} /><div className="actions"><Submit busy={form.busy} /></div>
  </form></Modal>
}

function MaterialPreview({ item, segmentId, onClose }: { item: Material; segmentId: number; onClose: () => void }) {
  const segments = useData<Segment[]>('/materials/' + item.id + '/segments', true, ['pending', 'running'].includes(item.status) ? 2500 : false)
  const [generation, setGeneration] = useState<'cards' | 'summary' | 'questions' | null>(null)
  if (generation) return <Generate kind={generation} materialId={item.id} onClose={() => setGeneration(null)} />
  const previewUrl = '/api/materials/' + item.id + '/original'
  return <Modal title={item.name} onClose={onClose}>
    <div className="stack">
      <div className="actions"><a className="btn small" target="_blank" rel="noopener noreferrer" href={previewUrl}><Download size={15} />Abrir original</a>
        {(['summary', 'cards', 'questions'] as const).map((kind) => <button className="btn small" key={kind} onClick={() => setGeneration(kind)}>{kind === 'summary' ? 'Gerar resumo' : kind === 'cards' ? 'Gerar flashcards' : 'Gerar questões'}</button>)}
      </div>
      {item.ext === '.pdf' && <object className="original-preview" data={previewUrl + (segmentId && segments.data?.find((part) => part.id === segmentId)?.page ? '#page=' + segments.data.find((part) => part.id === segmentId)?.page : '')} type="application/pdf"><a className="text-link" href={previewUrl}>Abrir PDF</a></object>}
      {['.png', '.jpg', '.jpeg', '.webp'].includes(item.ext) && <img className="original-image" src={previewUrl} alt={item.name} />}
      <h3>Trechos extraídos</h3>
      <DataView result={segments}>{(items) => items.length ? items.map((part) => <details className="segment" open={part.id === segmentId || undefined} key={part.id}><summary>{part.locator}</summary><pre className="segment-text">{part.text}</pre></details>) :
        <Empty icon={FileText} title="Nenhum trecho extraído" text={labelStatus[item.status] ?? item.status} />}</DataView>
    </div>
  </Modal>
}

export function Library() {
  const [search, setSearch] = useSearchParams()
  const [trash, setTrash] = useState(false)
  const [filter, setFilter] = useState('')
  const [importing, setImporting] = useState(false)
  const [classify, setClassify] = useState<Material | null>(null)
  const materials = useData<Material[]>('/materials' + params({ trash: trash || undefined }), true, 3500)
  const subjects = useData<Subject[]>('/subjects').data ?? []
  const action = useAction()
  const selected = materials.data?.find((item) => item.id === Number(search.get('item')))
  return <>
    <PageTitle title="Biblioteca" description="Importe seus materiais e consulte os trechos extraídos.">
      <button className="btn primary" onClick={() => setImporting(true)}><Upload size={17} />Importar material</button>
    </PageTitle>
    <Panel>
      <div className="tabs"><button aria-pressed={!trash} onClick={() => { setTrash(false); setSearch({}) }}>Materiais</button><button aria-pressed={trash} onClick={() => { setTrash(true); setSearch({}) }}>Lixeira</button></div>
      <div className="stack"><Field label="Buscar por arquivo"><input type="search" value={filter} onChange={(event) => setFilter(event.target.value)} /></Field>
        <FormError error={action.error} />
        <DataView result={materials}>{(items) => {
          const filtered = items.filter((item) => item.name.toLocaleLowerCase('pt-BR').includes(filter.toLocaleLowerCase('pt-BR')))
          return filtered.length ? filtered.map((item) => <article className="list-item" key={item.id}>
            <div><h3 className="row"><FileText size={16} />{item.name}</h3>
              <small>{labelStatus[item.status] ?? item.status} · {shortDate(item.created)} · {new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(item.size / 1024)} kB{subjects.find((subject) => subject.id === item.subject_id) && ' · ' + subjects.find((subject) => subject.id === item.subject_id)?.name}</small></div>
            <div className="actions">{trash ? <button className="btn small" disabled={action.busy} onClick={() => action.run(() => api('/materials/' + item.id + '/restore', 'POST'))}>Restaurar</button> : <>
              <button className="btn small" onClick={() => setSearch({ item: String(item.id) })}>Abrir</button>
              <button className="btn small" onClick={() => setClassify(item)}>Classificar</button>
              <button className="btn small danger" disabled={action.busy} onClick={() => action.run(() => api('/materials/' + item.id, 'DELETE'))}>Mover para lixeira</button>
            </>}</div>
          </article>) : <Empty icon={FolderOpen} title="Nenhum material" text={trash ? 'Os materiais removidos aparecerão aqui.' : 'Importe um arquivo ou adicione texto manualmente.'} />
        }}</DataView>
      </div>
    </Panel>
    {(importing || search.get('acao') === 'importar') && <ImportMaterial initialSubject={asId(search.get('disciplina'))} onClose={() => { setImporting(false); if (search.has('acao')) setSearch({}) }} />}
    {classify && <Classify item={classify} onClose={() => setClassify(null)} />}
    {selected && !trash && <MaterialPreview item={selected} segmentId={Number(search.get('segmento'))} onClose={() => setSearch({})} />}
  </>
}

function NoteEditor({ item, onClose }: { item?: Note; onClose: () => void }) {
  const [subject, setSubject] = useState(item?.subject_id ?? null)
  const [body, setBody] = useState(item?.body ?? '')
  const [preview, setPreview] = useState(false)
  const subjects = useData<Subject[]>('/subjects').data ?? []
  const topics = useData<Topic[]>('/topics').data ?? []
  const materials = useData<Material[]>('/materials').data ?? []
  const cards = useData<Card[]>('/cards').data ?? []
  const versions = useData<{ id: number; body: string; created: string }[]>('/notes/' + item?.id + '/versions', Boolean(item))
  const form = useForm('/notes' + (item ? '/' + item.id : ''), item ? 'PATCH' : 'POST', (data) => ({
    name: asText(data.get('name')), kind: data.get('kind'), body, tags: tags(data.get('tags')), subject_id: subject, topic_id: asId(data.get('topic_id')),
    material_id: asId(data.get('material_id')), card_id: asId(data.get('card_id')),
  }), onClose)
  return <Modal title={item ? 'Editar anotação' : 'Nova anotação'} onClose={onClose}>
    <form className="stack" onSubmit={form.submit}>
      <div className="form-grid">
        <Field label="Título"><input required autoFocus name="name" defaultValue={item?.name} maxLength={180} /></Field>
        <Field label="Tipo"><select name="kind" defaultValue={item?.kind ?? 'nota'}><option value="nota">Nota</option><option value="resumo">Resumo</option></select></Field>
        <SubjectFields subjects={subjects} topics={topics} subject={subject} topic={item?.topic_id} onChange={setSubject} />
        <Field label="Material vinculado"><select name="material_id" defaultValue={item?.material_id ?? ''}><option value="">Sem material</option>{materials.map((material) => <option value={material.id} key={material.id}>{material.name}</option>)}</select></Field>
        <Field label="Flashcard vinculado"><select name="card_id" defaultValue={item?.card_id ?? ''}><option value="">Sem flashcard</option>{cards.map((card) => <option value={card.id} key={card.id}>{card.front.slice(0, 100)}</option>)}</select></Field>
      </div>
      <Field label="Etiquetas, separadas por vírgula"><input name="tags" defaultValue={item?.tags.join(', ')} /></Field>
      <div className="actions"><button type="button" className="btn small" onClick={() => setPreview(!preview)}>{preview ? 'Voltar ao editor' : 'Ver prévia'}</button></div>
      {preview ? <Markdown body={body} /> : <Field label="Conteúdo em Markdown"><textarea rows={11} value={body} onChange={(event) => setBody(event.target.value)} maxLength={300000} /></Field>}
      {item && <details className="segment"><summary>Histórico de versões</summary>
        <DataView result={versions}>{(entries) => entries.length ? <div className="stack">{entries.map((version) => <div className="list-item" key={version.id}>
          <div><strong>{timestamp(version.created)}</strong><p>{version.body.slice(0, 180)}</p></div><button type="button" className="btn small" onClick={() => setBody(version.body)}>Usar versão</button>
        </div>)}</div> : <p className="muted">Nenhuma versão anterior.</p>}</DataView>
      </details>}
      <FormError error={form.error} /><div className="actions"><Submit busy={form.busy} /></div>
    </form>
  </Modal>
}

export function Notebook() {
  const [query, setQuery] = useSearchParams()
  const [state, setState] = useState<State>('active')
  const [editor, setEditor] = useState<Note | true | null>(null)
  const [filter, setFilter] = useState('')
  const result = useData<Note[]>('/notes' + params({ state }))
  const subjects = useData<Subject[]>('/subjects').data ?? []
  const filterItems = (items: Note[]) => items.filter((item) => (item.name + ' ' + item.body + ' ' + item.tags.join(' ')).toLocaleLowerCase('pt-BR').includes(filter.toLocaleLowerCase('pt-BR')))
  return <>
    <PageTitle title="Caderno" description="Registre anotações, resumos e referências em Markdown.">
      <a className="btn" href="/api/exports/pdf?kind=notes"><Download size={16} />Exportar PDF</a>
      <button className="btn primary" onClick={() => setEditor(true)}><Plus size={17} />Nova anotação</button>
    </PageTitle>
    <Panel>
      <StateTabs state={state} onChange={setState} />
      <div className="stack">
        <Field label="Buscar nas anotações"><input type="search" value={filter} onChange={(event) => setFilter(event.target.value)} /></Field>
        <DataView result={result}>{(items) => filterItems(items).length ? filterItems(items).map((item) => <article className="list-item" key={item.id}>
          <div><h3>{item.name}</h3>
            <small>{item.kind === 'resumo' ? 'Resumo' : 'Nota'}{subjects.find((entry) => entry.id === item.subject_id) && ' · ' + subjects.find((entry) => entry.id === item.subject_id)?.name}{item.tags.length ? ' · ' + item.tags.join(' · ') : ''}</small>
            {item.source_id && <SavedSource id={item.source_id} />}
            <details className="segment" open={Number(query.get('item')) === item.id || undefined} onToggle={(event) => { if (!event.currentTarget.open && Number(query.get('item')) === item.id) setQuery({}) }}><summary>Ler anotação</summary><Markdown body={item.body} /></details>
          </div>
          <RecordActions path="/notes" item={item} state={state} onEdit={() => setEditor(item)} />
        </article>) : <Empty title="Nenhuma anotação" text="Suas notas e resumos aparecem aqui." icon={NotebookPen} />}</DataView>
      </div>
    </Panel>
    {(editor || query.get('acao') === 'criar') && <NoteEditor item={editor === true || !editor ? undefined : editor} onClose={() => { setEditor(null); if (query.has('acao')) setQuery({}) }} />}
  </>
}
