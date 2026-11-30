import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ClipboardCheck, Download, Plus } from 'lucide-react'
import { api, useData, type Named, type Subject, type Topic } from './api'
import { asId, asText, timestamp } from './format'
import { DataView, Empty, Field, FormError, Modal, PageTitle, Panel, SubjectFields, Submit, useAction, useForm } from './ui'
import { Markdown, SavedSource } from './content'
import { Generate, type Job } from './tutor'

const questionKinds = ['múltipla escolha', 'verdadeiro ou falso', 'lacuna', 'discursiva', 'código', 'erro', 'prática']
const objectiveKinds = ['múltipla escolha', 'verdadeiro ou falso', 'lacuna']
type Exam = Named & { subject_id: number | null; topic_id: number | null; minutes: number | null; randomize: boolean; immediate: boolean }
type Question = { id: number; prompt: string; expected?: string; explanation?: string; kind: string; difficulty: string; options: string[]; source_id?: number | null }
type Answer = { id: number; question_id: number; body: string; correct?: boolean | null }
type AttemptSummary = { id: number; exam_id: number; score: number | null; created: string; finished: string | null; duration: number | null }
type Attempt = AttemptSummary & { questions: Question[]; answers: Answer[]; expires: string | null; immediate: boolean }

function QuestionFields({ id, number, removable, onRemove }: { id: number; number: number; removable: boolean; onRemove: () => void }) {
  const [kind, setKind] = useState('múltipla escolha')
  return <fieldset className="question stack">
    <legend>Questão {number}</legend>
    <div className="form-grid">
      <Field label="Formato"><select name={id + '-kind'} value={kind} onChange={(event) => setKind(event.target.value)}>{questionKinds.map((option) => <option key={option}>{option}</option>)}</select></Field>
      <Field label="Dificuldade"><select name={id + '-difficulty'} defaultValue="média">{['fácil', 'média', 'difícil'].map((option) => <option key={option}>{option}</option>)}</select></Field>
    </div>
    <Field label="Enunciado"><textarea name={id + '-prompt'} required maxLength={20000} /></Field>
    {kind === 'múltipla escolha' && <Field label="Alternativas, uma por linha"><textarea name={id + '-options'} required /></Field>}
    {kind === 'verdadeiro ou falso' ? <Field label="Resposta correta"><select name={id + '-expected'}><option>Verdadeiro</option><option>Falso</option></select></Field> :
      <Field label="Resposta esperada"><textarea name={id + '-expected'} required maxLength={20000} /></Field>}
    <Field label="Explicação"><textarea name={id + '-explanation'} maxLength={20000} /></Field>
    {removable && <div><button type="button" className="btn small danger" onClick={onRemove}>Remover questão</button></div>}
  </fieldset>
}

function ExamEditor({ onClose }: { onClose: () => void }) {
  const [ids, setIds] = useState([1])
  const [nextId, setNextId] = useState(2)
  const [subject, setSubject] = useState<number | null>(null)
  const subjects = useData<Subject[]>('/subjects').data ?? []
  const topics = useData<Topic[]>('/topics').data ?? []
  const form = useForm('/exams', 'POST', (data) => ({
    name: asText(data.get('name')), description: asText(data.get('description')), subject_id: subject, topic_id: asId(data.get('topic_id')),
    minutes: asId(data.get('minutes')), randomize: data.has('randomize'), immediate: data.has('immediate'),
    questions: ids.map((id) => ({
      kind: data.get(id + '-kind'), difficulty: data.get(id + '-difficulty'),
      prompt: asText(data.get(id + '-prompt')), expected: asText(data.get(id + '-expected')), explanation: asText(data.get(id + '-explanation')),
      options: asText(data.get(id + '-options')).split('\n').map((option) => option.trim()).filter(Boolean),
    })),
  }), onClose)
  return <Modal title="Novo simulado" onClose={onClose}><form className="stack" onSubmit={form.submit}>
    <div className="form-grid">
      <Field label="Título"><input name="name" required autoFocus maxLength={180} /></Field>
      <Field label="Tempo limite em minutos"><input name="minutes" type="number" min="1" max="600" placeholder="Sem limite" /></Field>
      <SubjectFields subjects={subjects} topics={topics} subject={subject} onChange={setSubject} />
    </div>
    <Field label="Instruções"><textarea name="description" /></Field>
    <div className="actions"><label className="toggle"><input type="checkbox" name="randomize" />Embaralhar questões</label><label className="toggle"><input type="checkbox" name="immediate" />Correção imediata</label></div>
    {ids.map((id, index) => <QuestionFields key={id} id={id} number={index + 1} removable={ids.length > 1} onRemove={() => setIds((entries) => entries.filter((entry) => entry !== id))} />)}
    <FormError error={form.error} />
    <div className="actions"><button type="button" className="btn" disabled={ids.length >= 100} onClick={() => { setIds([...ids, nextId]); setNextId(nextId + 1) }}><Plus size={16} />Adicionar questão</button><Submit busy={form.busy}>Salvar simulado</Submit></div>
  </form></Modal>
}

function ExamDetails({ item, onClose, onStart, busy }: { item: Exam; onClose: () => void; onStart: () => void; busy: boolean }) {
  const details = useData<Exam & { questions: Question[] }>('/exams/' + item.id)
  const [generate, setGenerate] = useState(false)
  return generate ? <Generate kind="questions" examId={item.id} onClose={() => setGenerate(false)} /> : <Modal title={item.name} onClose={onClose}>
    <div className="stack">
      <div className="actions"><button className="btn small primary" disabled={busy} onClick={onStart}>Iniciar simulado</button>
        <a className="btn small" href={'/api/exports/pdf?kind=exams&id=' + item.id}><Download size={15} />Exportar PDF</a><button className="btn small" onClick={() => setGenerate(true)}>Gerar questões com IA</button></div>
      {item.description && <p>{item.description}</p>}
      <DataView result={details}>{({ questions }) => questions.map((question, index) => <details key={question.id} className="segment">
        <summary>Questão {index + 1} · {question.kind}</summary><Markdown body={question.prompt} /><p><strong>Resposta esperada</strong></p><Markdown body={question.expected ?? ''} />
        {question.explanation && <Markdown body={question.explanation} />}{question.source_id && <SavedSource id={question.source_id} />}
      </details>)}</DataView>
    </div>
  </Modal>
}

function secondsRemaining(expires: string) { return Math.max(0, Math.ceil((Date.parse(expires) - Date.now()) / 1000)) }

function QuestionAnswer({ attempt, question, index, expired }: { attempt: Attempt; question: Question; index: number; expired: boolean }) {
  const answer = attempt.answers.find((entry) => entry.question_id === question.id)
  const [draft, setDraft] = useState(answer?.body ?? '')
  const action = useAction()
  const editable = !attempt.finished && !expired && !(attempt.immediate && answer)
  const saved = answer?.body === draft
  return <article className="question stack">
    <h3>Questão {index + 1} <small>· {question.kind}</small></h3>
    <Markdown body={question.prompt} />
    {editable && <form className="stack" onSubmit={(event) => {
      event.preventDefault()
      void action.run(() => api('/attempts/' + attempt.id + '/answers', 'PUT', { question_id: question.id, body: draft }))
    }}>
      {question.options.length ? <fieldset className="stack"><legend>Alternativas</legend>{question.options.map((option) => <label className="toggle" key={option}><input type="radio" value={option} checked={draft === option} onChange={() => setDraft(option)} />{option}</label>)}</fieldset> :
        <Field label="Sua resposta"><textarea maxLength={20000} value={draft} onChange={(event) => setDraft(event.target.value)} /></Field>}
      <div className="actions"><button className="btn small" disabled={action.busy || saved || !draft.trim()}>Salvar resposta</button>{saved && <span className="muted" role="status">Resposta salva</span>}</div>
    </form>}
    {!editable && <div className="stack">
      <div><strong>Sua resposta</strong>{answer?.body ? <Markdown body={answer.body} /> : <p className="muted">Sem resposta</p>}</div>
      {question.expected !== undefined && <div><strong>Resposta esperada</strong><Markdown body={question.expected} />{question.explanation && <Markdown body={question.explanation} />}</div>}
      {answer?.correct !== undefined && <span className="badge">{answer.correct === null ? 'Correção manual pendente' : answer.correct ? 'Correta' : 'Incorreta'}</span>}
      {Boolean(attempt.finished && answer && (!objectiveKinds.includes(question.kind) || answer.correct === null)) && answer && <div className="actions">
        {[true, false].map((correct) => <button className="btn small" key={String(correct)} disabled={action.busy || answer.correct === correct}
          onClick={() => action.run(() => api('/attempts/' + attempt.id + '/answers/' + answer.id, 'PATCH', { correct }))}>{correct ? 'Marcar correta' : 'Marcar incorreta'}</button>)}
      </div>}
      {question.source_id && <SavedSource id={question.source_id} />}
    </div>}
    <FormError error={action.error} />
  </article>
}

function ExamAttempt({ id, onClose }: { id: number; onClose: () => void }) {
  const result = useData<Attempt>('/attempts/' + id)
  const action = useAction()
  const [remaining, setRemaining] = useState<number | null>(null)
  const expiration = result.data?.expires
  useEffect(() => {
    if (!expiration || result.data?.finished) return
    setRemaining(secondsRemaining(expiration))
    const timer = window.setInterval(() => setRemaining(secondsRemaining(expiration)), 500)
    return () => window.clearInterval(timer)
  }, [expiration, result.data?.finished])
  return <Modal title="Tentativa de simulado" onClose={onClose}><DataView result={result}>{(attempt) => <div className="stack">
    {attempt.finished ? <p className="badge">{attempt.score === null ? 'Sem pontuação automática' : Math.round(attempt.score * 100) + '% de acerto'}</p> :
      <div className="row"><span className="badge">{attempt.answers.length} de {attempt.questions.length} respostas salvas</span>
        {remaining !== null && <span className="muted">{remaining ? Math.floor(remaining / 60) + ':' + String(remaining % 60).padStart(2, '0') + ' restantes' : 'Tempo encerrado'}</span>}
      </div>}
    {attempt.questions.map((item, index) => <QuestionAnswer attempt={attempt} question={item} key={item.id} index={index} expired={remaining === 0} />)}
    <FormError error={action.error} />
    {!attempt.finished && <div className="actions"><button className="btn primary" disabled={action.busy} onClick={() => action.run(() => api('/attempts/' + attempt.id + '/finish', 'POST'))}>Finalizar tentativa</button></div>}
  </div>}</DataView></Modal>
}

export function Exams() {
  const [query, setQuery] = useSearchParams()
  const [editor, setEditor] = useState(false)
  const [generate, setGenerate] = useState(false)
  const [details, setDetails] = useState<Exam | null>(null)
  const [filter, setFilter] = useState('')
  const result = useData<Exam[]>('/exams')
  const generations = useData<Job[]>('/jobs', true, 3000)
  const attempts = useData<AttemptSummary[]>('/attempts')
  const action = useAction()
  const id = Number(query.get('tentativa'))
  const selected = details ?? result.data?.find((item) => item.id === Number(query.get('simulado')))
  const namedJobs = generations.data?.filter((job) => job.exam_title).slice(0, 5) ?? []
  function start(item: Exam) {
    void action.run(() => api<Attempt>('/exams/' + item.id + '/attempts', 'POST'), (entry) => {
      setDetails(null)
      setQuery({ tentativa: String(entry.id) })
    })
  }
  return <>
    <PageTitle title="Simulados" description="Crie avaliações, pratique com tempo limite e consulte suas correções.">
      <button className="btn" onClick={() => setEditor(true)}><Plus size={17} />Novo simulado</button>
      <button className="btn primary" onClick={() => setGenerate(true)}>Gerar simulado com IA</button>
    </PageTitle>
    <div className="sections">
      {namedJobs.length > 0 && <Panel title="Gerações de simulados">
        <div className="stack">{namedJobs.map((job) => <Link className="list-item" to={'/tutor?aba=rascunhos&tarefa=' + job.id} key={job.id}>
          <div><strong>{job.exam_title}</strong><small>{({ pending: 'Na fila', running: 'Gerando', done: 'Geração concluída', failed: 'Falha na geração', cancelled: 'Cancelado' })[job.status] ?? job.status}</small></div>
          <span>Ver geração</span>
        </Link>)}</div>
      </Panel>}
      <Panel title="Seus simulados" icon={ClipboardCheck}>
        <div className="stack"><Field label="Buscar pelo título"><input type="search" value={filter} onChange={(event) => setFilter(event.target.value)} /></Field>
          <FormError error={action.error} />
          <DataView result={result}>{(items) => {
            const visible = items.filter((item) => item.name.toLocaleLowerCase('pt-BR').includes(filter.toLocaleLowerCase('pt-BR')))
            return visible.length ? visible.map((item) => <article className="list-item" key={item.id}>
              <div><h3>{item.name}</h3><small>{item.minutes ? item.minutes + ' minutos' : 'Sem limite de tempo'} · {item.immediate ? 'Correção imediata' : 'Correção ao finalizar'}</small></div>
              <div className="actions"><button className="btn small" onClick={() => setDetails(item)}>Ver questões</button><button className="btn small primary" disabled={action.busy}
                onClick={() => start(item)}>Iniciar simulado</button></div>
            </article>) : <Empty icon={ClipboardCheck} title="Nenhum simulado encontrado" text="Adicione questões para começar sua primeira avaliação." />
          }}</DataView>
        </div>
      </Panel>
      <Panel title="Histórico de tentativas">
        <DataView result={attempts}>{(items) => items.length ? <div className="stack">{items.map((item) => <article className="list-item" key={item.id}>
          <div><strong>{result.data?.find((entry) => entry.id === item.exam_id)?.name ?? 'Simulado'}</strong><small>{timestamp(item.created)} · {item.finished ? item.score === null ? 'Concluído' : Math.round(item.score * 100) + '% de acerto' : 'Em andamento'}</small></div>
          <button className="btn small" onClick={() => setQuery({ tentativa: String(item.id) })}>{item.finished ? 'Ver correção' : 'Continuar tentativa'}</button>
        </article>)}</div> : <Empty icon={ClipboardCheck} title="Nenhuma tentativa registrada" />}</DataView>
      </Panel>
    </div>
    {editor && <ExamEditor onClose={() => setEditor(false)} />}
    {generate && <Generate kind="questions" newExam onClose={() => setGenerate(false)} />}
    {selected && <ExamDetails item={selected} busy={action.busy} onStart={() => start(selected)}
      onClose={() => { setDetails(null); if (query.has('simulado')) setQuery({}) }} />}
    {id > 0 && <ExamAttempt key={id} id={id} onClose={() => setQuery({})} />}
  </>
}
