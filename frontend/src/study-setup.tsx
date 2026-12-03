import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Clock3, Layers3, Sparkles, Upload } from 'lucide-react'
import { api, params, useData, type Card, type Settings, type StudySession, type Subject } from './api'
import { useFocusBreak } from './focus'
import { Generate } from './tutor'
import { DataView, Field, FormError, Modal, SubjectFields, useAction } from './ui'

export function StudySetup({ onClose }: { onClose: () => void }) {
  const [subject, setSubject] = useState<number | null>(null)
  const [generating, setGenerating] = useState(false)
  const { setBreakStarted } = useFocusBreak()
  const subjects = useData<Subject[]>('/subjects')
  const settings = useData<Settings>('/settings')
  const sessions = useData<StudySession[]>('/sessions')
  const cards = useData<Card[]>('/cards' + params({ subject_id: subject }), subject !== null)
  const active = sessions.data?.find((item) => item.status === 'running' || item.status === 'paused')
  const action = useAction()
  function openSession() {
    onClose()
  }

  function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (subject === null || sessions.isPending || sessions.error || action.busy) return
    if (active) {
      if (active.subject_id === subject) openSession()
      return
    }
    const duration = Number(new FormData(event.currentTarget).get('minutos'))
    void action.run(() => api<StudySession>('/sessions', 'POST', { subject_id: subject, target: duration * 60 }), () => {
      setBreakStarted(undefined)
      openSession()
    })
  }

  if (generating) return <Generate kind="cards" initialSubject={subject} onClose={() => setGenerating(false)} />

  return <Modal title="Preparar sessão de estudo" onClose={onClose}>
    <form className="stack" onSubmit={start}>
      <DataView result={subjects}>{(items) => items.length ? <>
        <div className="form-grid">
          <SubjectFields subjects={items} subject={subject} onChange={setSubject} required />
          <Field label="Minutos de foco"><input key={settings.data?.focus_minutes} name="minutos" type="number"
            min={1} max={240} defaultValue={settings.data?.focus_minutes ?? 25} required disabled={Boolean(active)} /></Field>
        </div>
        {subject !== null && <DataView result={cards}>{(items) => <div className="study-launch">
          <div className="row"><Layers3 size={19} /><strong>{items.length ? items.length + (items.length === 1 ? ' cartão pronto' : ' cartões prontos') : 'Nenhum cartão nesta disciplina'}</strong></div>
          <div className="actions">
            {items.length > 0 && <Link className="btn small" to={'/flashcards' + params({ disciplina: subject })} onClick={onClose}>Abrir flashcards</Link>}
            <button type="button" className="btn small" onClick={() => setGenerating(true)}><Sparkles size={15} />Gerar flashcards</button>
            <Link className="btn small" onClick={onClose} to={'/biblioteca' + params({ acao: 'importar', disciplina: subject })}><Upload size={15} />Importar material</Link>
          </div>
        </div>}</DataView>}
        <DataView result={sessions}>{() => active && active.subject_id !== subject ? <Link className="btn" onClick={onClose} to="/produtividade">
          <Clock3 size={16} />Abrir foco em andamento
        </Link> : <button className="btn primary" disabled={action.busy || subject === null}>
          <ArrowRight size={16} />{action.busy ? 'Iniciando…' : active ? 'Voltar ao foco' : 'Iniciar foco'}
        </button>}</DataView>
        <FormError error={action.error} />
      </> : <Link className="btn" onClick={onClose} to="/disciplinas">Cadastrar uma disciplina</Link>}</DataView>
    </form>
  </Modal>
}
