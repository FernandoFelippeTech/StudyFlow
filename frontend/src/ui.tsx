import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { AlertCircle, ArrowRight, BookOpen, LoaderCircle, X, type LucideIcon } from 'lucide-react'
import { Link } from 'react-router-dom'
import { api, type Subject, type Topic } from './api'

export function PageTitle({ title, description, children }: { title: string; description: string; children?: ReactNode }) {
  return <div className="page-heading"><div><h1>{title}</h1><p>{description}</p></div>{children && <div className="actions">{children}</div>}</div>
}

export function Panel({ title, icon: Icon, actions, children, className = '' }: {
  title?: string; icon?: LucideIcon; actions?: ReactNode; children: ReactNode; className?: string
}) {
  return <section className={'panel ' + className}>{title && <header className="panel-heading"><h2>{Icon && <Icon size={19} />}{title}</h2>{actions}</header>}{children}</section>
}

export function Empty({ title, text, icon: Icon = BookOpen, children }: { title: string; text?: string; icon?: LucideIcon; children?: ReactNode }) {
  return <div className="empty"><div className="empty-icon"><Icon size={21} /></div><strong>{title}</strong>{text && <p>{text}</p>}{children}</div>
}

export function DataView<T>({ result, children }: {
  result: { isPending: boolean; error: Error | null; data?: T; refetch: () => unknown }; children: (data: T) => ReactNode
}) {
  if (result.isPending) return <div role="status" className="status"><LoaderCircle className="spin" size={18} />Carregando…</div>
  if (result.error) return <div className="error" role="alert"><AlertCircle size={17} />{result.error.message}<button type="button" className="btn small" onClick={() => result.refetch()}>Tentar de novo</button></div>
  return result.data === undefined ? null : children(result.data)
}

export function ActionLink({ to, children }: { to: string; children: ReactNode }) {
  return <Link className="text-link" to={to}>{children}<ArrowRight size={15} /></Link>
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>
}

export function SubjectFields({ subjects, topics, subject, topic, onChange, required = false }: {
  subjects: Subject[]; topics?: Topic[]; subject: number | null; topic?: number | null; onChange: (value: number | null) => void; required?: boolean
}) {
  return <>
    <Field label="Disciplina"><select name="subject_id" value={subject ?? ''} onChange={(event) => onChange(Number(event.target.value) || null)} required={required}>
      <option value="">Selecione uma disciplina</option>{subjects.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
    </select></Field>
    {topics && <Field label="Tópico"><select key={subject} name="topic_id" defaultValue={topics.some((item) => item.id === topic && item.subject_id === subject) ? topic ?? '' : ''} disabled={!subject}>
      <option value="">Todos os tópicos</option>{topics.filter((item) => item.subject_id === subject).map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
    </select></Field>}
  </>
}

export function Modal({ title, onClose, children, className = '' }: {
  title: string; onClose: () => void; children: ReactNode; className?: string
}) {
  const id = useId()
  return <dialog open className={'modal ' + className} aria-labelledby={id}
    ref={(node) => { if (node && !node.matches(':modal')) { node.close(); node.showModal() } }}
    onCancel={(event) => { event.preventDefault(); onClose() }}>
    <div className="modal-title"><h2 id={id}>{title}</h2><button type="button" aria-label="Fechar" className="icon-btn" onClick={onClose}><X size={20} /></button></div>
    {children}
  </dialog>
}

export function useAction() {
  const cache = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function run<T>(operation: () => Promise<T>, success?: (data: T) => void | Promise<void>) {
    setBusy(true)
    setError('')
    try {
      const data = await operation()
      await success?.(data)
      await cache.invalidateQueries()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível concluir a operação.')
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, run, clear: () => setError('') }
}

export function useForm<T = unknown>(path: string, method: string, payload: (data: FormData) => unknown,
  onSuccess?: (data: T, submitted: FormData) => void) {
  const action = useAction()
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter)
    void action.run(() => api<T>(path, method, payload(data)), (saved) => onSuccess?.(saved, data))
  }
  return { ...action, submit }
}

export function FormError({ error }: { error: string }) {
  return error ? <p className="error" role="alert">{error}</p> : null
}

export function Submit({ busy, children = 'Salvar' }: { busy: boolean; children?: ReactNode }) {
  return <button type="submit" className="btn primary" disabled={busy}>{busy ? 'Salvando…' : children}</button>
}

export const labelStatus: Record<string, string> = {
  active: 'Ativo', archived: 'Arquivado', trash: 'Lixeira', pending: 'Aguardando', running: 'Em andamento',
  completed: 'Concluído', failed: 'Falhou', extracted: 'Extraído', partial: 'Extração parcial', empty: 'Sem texto extraível',
  paused: 'Pausado', finished: 'Concluído', canceled: 'Cancelado', cancelled: 'Cancelado', abandoned: 'Cancelado', approved: 'Aprovado', rejected: 'Rejeitado',
}
