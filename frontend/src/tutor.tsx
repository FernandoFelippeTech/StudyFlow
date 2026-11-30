import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { BrainCircuit, Clock3, MessageSquare, Plus, ShieldCheck, Sparkles } from 'lucide-react'
import { api, params, useData, type Course, type Material, type Named, type Source, type Subject, type Topic } from './api'
import { asId, asText, timestamp } from './format'
import { Markdown, SourceLink } from './content'
import { ActionLink, DataView, Empty, Field, FormError, Modal, PageTitle, Panel, SubjectFields, Submit, labelStatus, useAction, useForm } from './ui'

type Provider = 'gemini' | 'openai'
const providerNames = { gemini: 'Google Gemini', openai: 'ChatGPT' }
const usageUrl = 'https://chatgpt.com/settings/usage'
type Usage = { id: number; provider: Provider; model: string; status: string; created: string; metrics: Record<string, string | number> }
export type AISettings = {
  provider: Provider; model: string | null; gemini_configured: boolean; gemini_free_tier: boolean; gemini_models: string[]
  openai_connected: boolean; openai_plan_authorized: boolean; openai_account: string | null; openai_models: { slug: string; display_name: string }[]
  usage: Usage[]; remote_revocation_confirmed?: boolean
}
export { providerNames }
type Generation = 'cards' | 'summary' | 'questions'
const generationNames = { cards: 'Flashcards', summary: 'Resumo', questions: 'Questões' }
export type Job = { id: number; kind: string; status: string; error?: string; created: string; material_id: number | null; exam_title?: string | null; exam_id?: number | null }
type Draft = { id: number; kind: Generation; status: string; content: Record<string, string>; source: Source | null; created: string }
type Conversation = Named & { mode: 'materiais' | 'geral'; course_id: number | null; subject_id: number | null; topic_id: number | null }
type Message = { id: number; role: string; body: string; sources: Source[]; created: string }

function ExternalConsent({ text, checked, onChange }: { text: string; checked: boolean; onChange: (value: boolean) => void }) {
  return <label className="consent"><input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} required /><span>{text}</span></label>
}

function AiSettingsForm({ settings }: { settings: AISettings }) {
  const [provider, setProvider] = useState(settings.provider)
  const [consent, setConsent] = useState(false)
  const [notice, setNotice] = useState('')
  const [signIn, setSignIn] = useState('')
  const [remoteRevoke, setRemoteRevoke] = useState(false)
  const [keyReset, setKeyReset] = useState(0)
  const action = useAction()
  const settingsQuery = useData<AISettings>('/ai/settings')
  const models = provider === 'gemini' ? settings.gemini_models.map((slug) => ({ slug, display_name: slug })) : settings.openai_models
  const form = useForm('/ai/settings', 'PUT', (data) => ({
    provider, model: asText(data.get('model')) || undefined,
    gemini_key: provider === 'gemini' && asText(data.get('gemini_key')) ? asText(data.get('gemini_key')) : undefined,
    gemini_free_tier: provider === 'gemini' ? data.has('free_tier') : undefined,
  }), () => { setNotice('Configuração de IA salva.'); setKeyReset((value) => value + 1) })
  function remote<T>(url: string, onSuccess: (value: T) => void) {
    if (!consent) return
    setConsent(false)
    setNotice('')
    void action.run(() => api<T>(url, 'POST', { consent: true, ...(url === '/ai/test' && { provider }) }), onSuccess)
  }
  return <div className="stack">
    <div className="tabs">
      {(Object.keys(providerNames) as Provider[]).map((key) => <button key={key} aria-pressed={provider === key} onClick={() => { setProvider(key); setConsent(false); setNotice(''); action.clear(); form.clear() }}>{providerNames[key]}</button>)}
    </div>
    <form className="stack" onSubmit={form.submit}>
      <p className="muted">Provedor em uso nas operações de IA: {providerNames[settings.provider]}{settings.model && ' · ' + settings.model}.</p>
      {provider === 'gemini' ? <>
        <p className="muted">{settings.gemini_configured ? 'Chave cadastrada no cofre do sistema.' : 'Cadastre uma chave de um projeto Gemini no nível gratuito.'}</p>
        <Field label="Chave da API Gemini"><input key={keyReset} name="gemini_key" type="password" maxLength={256} autoComplete="off" /></Field>
        <label className="toggle"><input key={String(settings.gemini_free_tier)} type="checkbox" name="free_tier" defaultChecked={settings.gemini_free_tier} />Confirmo que o projeto está no nível gratuito e com faturamento desativado.</label>
      </> : <>
        <p className="muted">{settings.openai_connected ? (settings.openai_account ? 'Conta conectada: ' + settings.openai_account : 'Conta conectada.') : 'Conecte a conta pelo login do ChatGPT.'} {settings.openai_connected && !settings.openai_plan_authorized ? 'Autorize o uso do plano durante a conexão.' : ''}</p>
        <p className="muted">O uso está sujeito aos limites do seu plano. Para evitar uso além do plano, desative créditos em <a className="text-link" href={usageUrl} target="_blank" rel="noopener noreferrer">Uso do ChatGPT</a>.</p>
      </>}
      <Field label="Modelo"><select key={provider + String(settings.model) + models.length} name="model" defaultValue={provider === settings.provider ? settings.model ?? '' : models[0]?.slug ?? ''} disabled={!models.length}>
        {!models.length && <option value="">Atualize os modelos disponíveis</option>}{models.map((item) => <option value={item.slug} key={item.slug}>{item.display_name}</option>)}
      </select></Field>
      <FormError error={form.error} /><div className="actions"><Submit busy={form.busy}>Salvar e usar {providerNames[provider]}</Submit></div>
    </form>
    <hr />
    <ExternalConsent checked={consent} onChange={setConsent} text={'Autorizo o próximo procedimento de conexão, atualização de modelos ou teste com ' + providerNames[provider] + '.'} />
    <div className="actions">
      <button className="btn small" type="button" disabled={!consent || action.busy} onClick={() => remote('/ai/test', () => setNotice('Conexão testada com sucesso.'))}>Testar conexão</button>
      {provider === 'openai' && <>
        <button className="btn small" data-oai-siwc-button="" disabled={!consent || action.busy} onClick={() => remote<{ url: string }>('/ai/openai/connect', (data) => setSignIn(data.url))}>Conectar com ChatGPT</button>
        <button className="btn small" disabled={!consent || !settings.openai_connected || action.busy} onClick={() => remote('/ai/openai/models', () => setNotice('Lista de modelos atualizada.'))}>Atualizar modelos</button>
      </>}
      {((provider === 'gemini' && settings.gemini_configured) || (provider === 'openai' && settings.openai_connected)) &&
        <button className="btn small danger" disabled={action.busy} onClick={() => action.run(() => api<AISettings>('/ai/providers/' + provider, 'DELETE'), (data) => {
          setNotice(provider === 'openai' && data.remote_revocation_confirmed === false ? 'Conta desconectada neste dispositivo.' : 'Provedor desconectado.')
          setRemoteRevoke(provider === 'openai' && data.remote_revocation_confirmed === false)
        })}>Desconectar {providerNames[provider]}</button>}
    </div>
    {signIn && <div className="actions"><a className="btn" href={signIn} target="_blank" rel="noopener noreferrer">Abrir login autorizado</a><button className="btn" onClick={() => { void settingsQuery.refetch() }}>Verificar conexão</button></div>}
    {remoteRevoke && <p className="muted">Para revogar o acesso da conta, abra <a className="text-link" href={usageUrl} target="_blank" rel="noopener noreferrer">Uso do ChatGPT</a>.</p>}
    <FormError error={action.error} />{notice && <p className="muted" role="status">{notice}</p>}
    <details className="segment"><summary>Uso recente</summary>
      {settings.usage.length ? <div className="stack space-top">{settings.usage.map((usage) => <div className="list-item" key={usage.id}><div><strong>{providerNames[usage.provider]} · {usage.model}</strong><small>{timestamp(usage.created)} · {usage.status === 'success' ? 'Concluído' : 'Falhou'}{typeof (usage.metrics.totalTokenCount ?? usage.metrics.total_tokens) === 'number' && ' · ' + (usage.metrics.totalTokenCount ?? usage.metrics.total_tokens) + ' tokens'}</small></div></div>)}</div> : <p className="muted">Nenhuma operação registrada.</p>}
    </details>
  </div>
}

export function AiPreferences() {
  const result = useData<AISettings>('/ai/settings')
  return <Panel title="Provedores de IA" icon={ShieldCheck}>
    <DataView result={result}>{(settings) => <AiSettingsForm settings={settings} />}</DataView>
  </Panel>
}

function Scope({ course, setCourse, subject, setSubject }: { course: number | null; setCourse: (value: number | null) => void; subject: number | null; setSubject: (value: number | null) => void }) {
  const courses = useData<Course[]>('/courses').data ?? []
  const subjects = useData<Subject[]>('/subjects').data ?? []
  const topics = useData<Topic[]>('/topics').data ?? []
  return <>
    <Field label="Curso"><select value={course ?? ''} onChange={(event) => { setCourse(Number(event.target.value) || null); setSubject(null) }}><option value="">Todos os cursos</option>{courses.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></Field>
    <SubjectFields subjects={subjects.filter((item) => !course || item.course_id === course)} topics={topics} subject={subject} onChange={setSubject} />
  </>
}

export function Generate({ kind, materialId, examId, newExam = false, initialSubject, onClose }: {
  kind: Generation; materialId?: number; examId?: number; newExam?: boolean; initialSubject?: number | null; onClose: () => void
}) {
  const [course, setCourse] = useState<number | null>(null)
  const [subject, setSubject] = useState<number | null>(initialSubject ?? null)
  const [consentedProvider, setConsentedProvider] = useState<Provider>()
  const [job, setJob] = useState<Job | null>(null)
  const materials = useData<Material[]>('/materials').data ?? []
  const settings = useData<AISettings>('/ai/settings')
  const provider = settings.data?.provider
  const consent = Boolean(provider && provider === consentedProvider)
  const setConsent = (checked: boolean) => setConsentedProvider(checked ? provider : undefined)
  const form = useForm<Job>('/ai/generate', 'POST', (data) => ({
    kind, consent, provider, course_id: course, subject_id: subject, topic_id: asId(data.get('topic_id')), query: asText(data.get('query')),
    material_id: materialId || asId(data.get('material_id')), start_page: asId(data.get('start_page')), end_page: asId(data.get('end_page')),
    count: Number(data.get('count') || 1), exam_id: examId,
    ...(newExam && { exam_title: asText(data.get('exam_title')), exam_minutes: asId(data.get('exam_minutes')),
      question_kind: data.get('question_kind'), difficulty: data.get('difficulty') }),
  }), (value) => { setConsent(false); setJob(value) })
  return <Modal title={newExam ? 'Gerar simulado com IA' : 'Gerar com IA · ' + generationNames[kind]} onClose={onClose}>
    {job ? <Empty title="Geração enfileirada" text="Revise o resultado antes de incorporá-lo ao seu estudo." icon={Clock3}>
      <Link className="btn primary" onClick={onClose} to={'/tutor' + params({ aba: 'rascunhos', tarefa: job.id })}>{newExam ? 'Revisar questões geradas' : 'Acompanhar rascunhos'}</Link>
    </Empty> : <form className="stack" onSubmit={form.submit}>
      {newExam && <>
        <Field label="Título do simulado"><input name="exam_title" required maxLength={180} autoFocus /></Field>
        <div className="form-grid">
          <Field label="Tipo de questão"><select name="question_kind" defaultValue="múltipla escolha">
            <option>múltipla escolha</option><option>verdadeiro ou falso</option><option>discursiva</option>
          </select></Field>
          <Field label="Dificuldade"><select name="difficulty" defaultValue="média"><option>fácil</option><option>média</option><option>difícil</option></select></Field>
          <Field label="Limite de tempo em minutos"><input name="exam_minutes" type="number" min={1} max={600} placeholder="Opcional" /></Field>
        </div>
      </>}
      <div className="form-grid">
        {materialId ? <div className="field"><span>Material</span><strong>{materials.find((item) => item.id === materialId)?.name ?? 'Material selecionado'}</strong></div> :
          <Field label="Material"><select name="material_id"><option value="">Todos os materiais do recorte</option>{materials.filter((item) => !subject || item.subject_id === subject).map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></Field>}
        <Scope course={course} setCourse={setCourse} subject={subject} setSubject={setSubject} />
        <Field label="Página inicial"><input name="start_page" type="number" min={1} /></Field><Field label="Página final"><input name="end_page" type="number" min={1} /></Field>
        {kind !== 'summary' && <Field label="Quantidade"><input name="count" type="number" min={1} max={20} defaultValue={5} required /></Field>}
      </div>
      <Field label="Assunto ou instruções"><textarea name="query" maxLength={3000} placeholder="Opcional" /></Field>
      <DataView result={settings}>{() => <ExternalConsent checked={consent} onChange={setConsent} text={'Autorizo o envio destas instruções e de trechos do recorte selecionado para ' + providerNames[provider!] + ' nesta geração.'} />}</DataView>
      <FormError error={form.error} /><div className="actions"><button className="btn primary" disabled={!consent || form.busy}>{form.busy ? 'Enviando…' : 'Autorizar e gerar'}</button>
        <ActionLink to="/configuracoes">Configurar provedor</ActionLink>
      </div>
    </form>}
  </Modal>
}

const fieldLabels: Record<string, string> = { front: 'Frente', back: 'Verso', name: 'Título', body: 'Resumo', prompt: 'Enunciado', expected: 'Resposta esperada', explanation: 'Explicação', options: 'Alternativas, uma por linha' }

function DraftEditor({ item, onClose }: { item: Draft; onClose: () => void }) {
  const form = useForm('/ai/drafts/' + item.id, 'PATCH', (data) => ({
    content: Object.fromEntries(Object.keys(item.content).map((key) => [key, asText(data.get(key))])),
    ...(data.get('status') === 'approved' ? { status: 'approved' } : {}),
  }), onClose)
  return <Modal title="Revisar rascunho" onClose={onClose}><form className="stack" onSubmit={form.submit}>
    {Object.entries(item.content).map(([key, value]) => <Field label={fieldLabels[key] ?? key} key={key}><textarea name={key} required defaultValue={value} /></Field>)}
    {item.source && <SourceLink source={item.source} />}<FormError error={form.error} />
    <div className="actions"><button className="btn" disabled={form.busy}>Salvar edição</button><button className="btn primary" name="status" value="approved" disabled={form.busy}>Aprovar e salvar</button></div>
  </form></Modal>
}

function Drafts({ jobId }: { jobId: number }) {
  const navigate = useNavigate()
  const drafts = useData<Draft[]>('/ai/drafts' + params({ job_id: jobId || undefined }), true, 2500)
  const jobs = useData<Job[]>('/jobs', true, 2500)
  const [selected, setSelected] = useState<Draft | null>(null)
  const action = useAction()
  const [generation, setGeneration] = useState<Generation | null>(null)
  const exam = jobs.data?.find((job) => job.id === jobId && job.exam_title)
  const pending = drafts.data?.filter((draft) => draft.status === 'pending').length ?? 0
  return <div className="sections">
    <Panel title="Rascunhos de IA" icon={Sparkles} actions={<div className="actions">{(Object.keys(generationNames) as Generation[]).map((kind) => <button className="btn small" key={kind} onClick={() => setGeneration(kind)}>{generationNames[kind]}</button>)}</div>}>
      <FormError error={action.error} />
      {exam && <div className="study-launch">
        <div><strong>{exam.exam_title}</strong><p className="muted">Confira as questões e suas fontes antes de montar o simulado.</p></div>
        {exam.status === 'done' && pending > 0 && <button className="btn primary" disabled={action.busy}
          onClick={() => action.run(() => api<{ exam_id: number }>('/ai/jobs/' + jobId + '/approve-exam', 'POST'),
            (saved) => navigate('/simulados' + params({ simulado: saved.exam_id })))}>Aprovar {pending} e montar simulado</button>}
        {exam.exam_id && pending === 0 && <ActionLink to={'/simulados' + params({ simulado: exam.exam_id })}>Abrir simulado</ActionLink>}
      </div>}
      <DataView result={drafts}>{(items) => items.length ? <div className="stack">{items.map((item) => <article className="list-item" key={item.id}>
        <div><strong>{generationNames[item.kind]}</strong><small>{labelStatus[item.status] ?? item.status} · {timestamp(item.created)}</small>
          <details className="segment"><summary>Ler rascunho</summary>{Object.entries(item.content).map(([key, value]) => <div key={key}><strong>{fieldLabels[key] || key}</strong><Markdown body={value} /></div>)}</details>
          {item.source && <SourceLink source={item.source} />}
        </div>
        {item.status === 'pending' && <div className="actions">
          <button className="btn small primary" onClick={() => setSelected(item)}>Revisar e aprovar</button>
          <button className="btn small danger" disabled={action.busy} onClick={() => action.run(() => api('/ai/drafts/' + item.id, 'PATCH', { status: 'rejected' }))}>Rejeitar</button>
        </div>}
      </article>)}</div> : <Empty icon={Sparkles} title="Nenhum rascunho encontrado" text="Gere conteúdo a partir dos materiais da biblioteca." />}</DataView>
    </Panel>
    <Panel title="Fila de processamento" icon={Clock3}><DataView result={jobs}>{(items) => {
      const visible = items.filter((item) => !jobId || item.id === jobId)
      return visible.length ? <div className="stack">{visible.map((item) => <article key={item.id} className="list-item">
        <div><strong>{item.kind === 'extract' ? 'Extração do material' : 'Geração com IA'}</strong><small>{labelStatus[item.status] ?? item.status} · {timestamp(item.created)}</small>{item.error && <p>{item.error}</p>}</div>
        <div className="actions">{item.status === 'pending' && <button className="btn small" disabled={action.busy} onClick={() => action.run(() => api('/jobs/' + item.id + '/cancel', 'POST'))}>Cancelar</button>}
          {item.kind === 'extract' && ['failed', 'cancelled'].includes(item.status) && <button className="btn small" disabled={action.busy} onClick={() => action.run(() => api('/jobs/' + item.id + '/retry', 'POST'))}>Tentar novamente</button>}
        </div>
      </article>)}</div> : <Empty icon={Clock3} title="Nenhuma tarefa registrada" />
    }}</DataView></Panel>
    {selected && <DraftEditor item={selected} onClose={() => setSelected(null)} />}
    {generation && <Generate kind={generation} onClose={() => setGeneration(null)} />}
  </div>
}

function ConversationEditor({ onCreate, onClose }: { onCreate: (value: Conversation) => void; onClose: () => void }) {
  const [mode, setMode] = useState<Conversation['mode']>('materiais')
  const [course, setCourse] = useState<number | null>(null)
  const [subject, setSubject] = useState<number | null>(null)
  const form = useForm<Conversation>('/ai/conversations', 'POST', (data) => ({
    name: asText(data.get('name')), mode, pedagogy: data.get('pedagogy'), course_id: mode === 'materiais' ? course : null,
    subject_id: mode === 'materiais' ? subject : null, topic_id: mode === 'materiais' ? asId(data.get('topic_id')) : null,
  }), onCreate)
  return <Modal title="Nova conversa" onClose={onClose}><form className="stack" onSubmit={form.submit}>
    <div className="form-grid">
      <Field label="Título"><input name="name" required autoFocus maxLength={180} /></Field>
      <Field label="Modo"><select value={mode} onChange={(event) => setMode(event.target.value as Conversation['mode'])}><option value="materiais">Baseado nos materiais</option><option value="geral">Conhecimento geral</option></select></Field>
      <Field label="Estilo do tutor"><select name="pedagogy" defaultValue="professor">
        <option value="professor">Professor</option><option value="revisor">Revisor</option>
        <option value="examinador">Examinador</option><option value="prático">Prático</option>
        <option value="feynman">Feynman</option>
      </select></Field>
      {mode === 'materiais' && <Scope course={course} setCourse={setCourse} subject={subject} setSubject={setSubject} />}
    </div>
    <FormError error={form.error} /><div className="actions"><Submit busy={form.busy}>Criar conversa</Submit></div>
  </form></Modal>
}

function Chat({ conversation }: { conversation: Conversation }) {
  const [question, setQuestion] = useState('')
  const [consentedProvider, setConsentedProvider] = useState<Provider>()
  const settings = useData<AISettings>('/ai/settings')
  const messages = useData<Message[]>('/ai/conversations/' + conversation.id + '/messages')
  const provider = settings.data?.provider
  const consent = Boolean(provider && provider === consentedProvider)
  const setConsent = (checked: boolean) => setConsentedProvider(checked ? provider : undefined)
  const form = useForm('/ai/conversations/' + conversation.id + '/messages', 'POST', () => ({ body: question.trim(), provider, consent }), () => {
    setQuestion('')
    setConsent(false)
  })
  return <Panel title={conversation.name} icon={MessageSquare}>
    <div className="stack"><span className="badge">{conversation.mode === 'materiais' ? 'Baseado nos materiais' : 'Conhecimento geral'}</span>
      <div className="chat" role="log"><DataView result={messages}>{(items) => items.length ? items.map((item) => <article className={'message ' + item.role} key={item.id}>
        <strong>{item.role === 'user' ? 'Você' : 'Tutor'}</strong><Markdown body={item.body} />
        {item.sources.map((source) => <div key={source.segment_id}><SourceLink source={source} /></div>)}
      </article>) : <Empty title="Conversa sem mensagens" text="Escreva uma pergunta para começar." icon={MessageSquare} />}</DataView></div>
      <form className="stack" onSubmit={form.submit}>
        <Field label="Sua pergunta"><textarea value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={4000} required /></Field>
        <DataView result={settings}>{() => <ExternalConsent checked={consent} onChange={setConsent} text={
          'Autorizo enviar a pergunta e o contexto da conversa' + (conversation.mode === 'materiais' ? ', incluindo trechos dos materiais selecionados,' : '') + ' a ' + providerNames[provider!] + ' nesta mensagem.'
        } />}</DataView>
        <FormError error={form.error} />
        <div className="actions"><button className="btn primary" disabled={!question.trim() || !consent || form.busy}>{form.busy ? 'Enviando…' : 'Autorizar e enviar'}</button><ActionLink to="/configuracoes">Configurar provedor</ActionLink></div>
      </form>
    </div>
  </Panel>
}

export function Tutor() {
  const [query, setQuery] = useSearchParams()
  const [editor, setEditor] = useState(false)
  const conversations = useData<Conversation[]>('/ai/conversations')
  const drafting = query.get('aba') === 'rascunhos'
  const selected = conversations.data?.find((item) => item.id === Number(query.get('conversa')))
  return <>
    <PageTitle title="Tutor" description="Converse sobre seus estudos e revise os conteúdos gerados com IA.">
      <button className="btn primary" onClick={() => setEditor(true)}><Plus size={17} />Nova conversa</button>
    </PageTitle>
    <div className="tabs"><button aria-pressed={!drafting} onClick={() => setQuery({})}>Conversas</button><button aria-pressed={drafting} onClick={() => setQuery({ aba: 'rascunhos' })}>Rascunhos e tarefas</button></div>
    {drafting ? <Drafts jobId={Number(query.get('tarefa'))} /> : <div className="dashboard-columns tutor-columns">
      <Panel title="Conversas" icon={MessageSquare}><DataView result={conversations}>{(items) => items.length ? <div className="stack">{items.map((item) => <button className={'list-item conversation-link' + (item.id === selected?.id ? ' highlighted' : '')} key={item.id} onClick={() => setQuery({ conversa: String(item.id) })}><div><strong>{item.name}</strong><small>{item.mode === 'materiais' ? 'Baseado nos materiais' : 'Conhecimento geral'}</small></div></button>)}</div> : <Empty title="Nenhuma conversa" icon={MessageSquare} />}</DataView></Panel>
      {selected ? <Chat key={selected.id} conversation={selected} /> : <Panel><Empty title="Selecione uma conversa" text="Crie uma conversa ou retome uma existente." icon={BrainCircuit} /></Panel>}
    </div>}
    {editor && <ConversationEditor onClose={() => setEditor(false)} onCreate={(item) => { setEditor(false); setQuery({ conversa: String(item.id) }) }} />}
  </>
}
