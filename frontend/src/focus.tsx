import { createContext, useContext, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { GripHorizontal, Minus, Timer } from 'lucide-react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { api, useData, type Settings, type StudySession, type Subject } from './api'
import { sessionElapsed } from './format'
import { FormError, useAction } from './ui'

const alarmMessages = {
  focus: { title: 'Tempo de foco concluído', body: 'Conclua o foco e faça uma pausa.' },
  break: { title: 'Intervalo concluído', body: 'Quando estiver pronto, volte ao foco.' },
}

const BreakContext = createContext<{
  breakStarted: number | undefined
  setBreakStarted: (started: number | undefined) => void
} | null>(null)

export function useFocusBreak() {
  const context = useContext(BreakContext)
  if (!context) throw new Error('O intervalo precisa estar dentro do Pomodoro.')
  return context
}

function playAlarm(audio: AudioContext | undefined, isFocus: boolean) {
  if (audio?.state !== 'running') return false
  const tone = audio.createOscillator()
  const volume = audio.createGain()
  const start = audio.currentTime
  tone.frequency.setValueAtTime(isFocus ? 660 : 520, start)
  tone.frequency.setValueAtTime(isFocus ? 520 : 660, start + 0.24)
  volume.gain.setValueAtTime(0, start)
  volume.gain.linearRampToValueAtTime(0.2, start + 0.03)
  volume.gain.linearRampToValueAtTime(0, start + 0.2)
  volume.gain.linearRampToValueAtTime(0.2, start + 0.28)
  volume.gain.linearRampToValueAtTime(0, start + 0.48)
  tone.connect(volume).connect(audio.destination)
  tone.start(start)
  tone.stop(start + 0.5)
  tone.onended = () => {
    tone.disconnect()
    volume.disconnect()
  }
  return true
}

export function FocusProvider({ children }: { children: ReactNode }) {
  const [breakStarted, setBreakStarted] = useState<number>()
  const sessions = useData<StudySession[]>('/sessions', true, 15000)
  const active = sessions.data?.find((item) => item.status === 'running' || item.status === 'paused')
  const settings = useData<Settings>('/settings')
  const audio = useRef<AudioContext>(undefined)
  const lastAlarm = useRef<Partial<Record<keyof typeof alarmMessages, string>>>({})
  const navigate = useNavigate()

  useEffect(() => {
    function enableAudio() {
      if (!window.AudioContext) return
      try {
        audio.current ??= new AudioContext()
        if (audio.current.state !== 'running') void audio.current.resume().catch(() => {})
      } catch { /* As notificações continuam disponíveis sem áudio. */ }
    }
    window.addEventListener('click', enableAudio, true)
    return () => {
      window.removeEventListener('click', enableAudio, true)
      if (audio.current) void audio.current.close().catch(() => {})
      audio.current = undefined
    }
  }, [])

  const phase = active ? 'focus' : 'break'
  const alarmId = active ? `${active.id}:${active.created}` : String(breakStarted)
  const deadline = active
    ? active.status === 'running' && active.since ? Date.parse(active.since) + (active.target - active.elapsed) * 1000 : undefined
    : breakStarted === undefined ? undefined : breakStarted + (settings.data?.break_minutes ?? 5) * 60000

  useEffect(() => {
    if (deadline === undefined || !Number.isFinite(deadline)) return
    const endsAt = deadline
    const storageKey = `studyflow.pomodoro.${phase}.last-alarm`
    let timer: number | undefined
    let disposed = false

    function deliver() {
      if (disposed || lastAlarm.current[phase] === alarmId) return
      try {
        if (localStorage.getItem(storageKey) === alarmId) return
      } catch { /* Nesta aba, o aviso continua sendo emitido uma vez. */ }

      let delivered = false
      try {
        delivered = playAlarm(audio.current, phase === 'focus')
      } catch { /* A notificação pode usar o som do sistema. */ }
      if (window.Notification?.permission === 'granted') {
        try {
          const { title, body } = alarmMessages[phase]
          const notification = new Notification(title, { body, tag: storageKey, silent: delivered })
          delivered = true
          notification.onclick = () => {
            window.focus()
            navigate('/produtividade')
            notification.close()
          }
        } catch { /* O navegador pode não exibir notificações do sistema. */ }
      }
      if (delivered) {
        lastAlarm.current[phase] = alarmId
        try {
          localStorage.setItem(storageKey, alarmId)
        } catch { /* O aviso permanece registrado nesta aba. */ }
      }
    }

    function checkDeadline() {
      window.clearTimeout(timer)
      const remaining = endsAt - Date.now()
      if (remaining > 0) timer = window.setTimeout(checkDeadline, remaining)
      else if (navigator.locks) void navigator.locks.request(storageKey, deliver).catch(deliver)
      else deliver()
    }

    checkDeadline()
    document.addEventListener('visibilitychange', checkDeadline)
    return () => {
      disposed = true
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', checkDeadline)
    }
  }, [alarmId, deadline, navigate, phase])

  return <BreakContext.Provider value={{ breakStarted, setBreakStarted }}>{children}</BreakContext.Provider>
}

export function FocusNotificationOption() {
  const [permission, setPermission] = useState(() => window.Notification?.permission)
  function enable() {
    void Notification.requestPermission().then(setPermission).catch(() => setPermission(Notification.permission))
  }

  if (permission === 'default') return <button className="btn small" type="button" onClick={enable}>Ativar notificações do Pomodoro</button>
  if (permission === 'granted') return <small className="muted">Notificações do Pomodoro ativadas</small>
  if (permission === 'denied') return <small className="muted">Notificações do Pomodoro bloqueadas no navegador</small>
  return null
}

export function timerLabel(seconds: number) {
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor(seconds / 60) % 60
  return [...(hours ? [hours] : []), minutes, seconds % 60].map((part) => String(part).padStart(2, '0')).join(':')
}

function FocusClock({ remaining, total, label, status, large }: {
  remaining: number; total: number; label: string; status: string; large: boolean
}) {
  return <div className={large ? 'focus-clock large' : 'focus-clock'}>
    {large && <svg viewBox="0 0 100 100" aria-hidden="true">
      <circle className="clock-track" cx="50" cy="50" r="46" pathLength="100" />
      <circle className="clock-fill" cx="50" cy="50" r="46" pathLength="100"
        strokeDasharray={100} strokeDashoffset={100 * (1 - remaining / Math.max(1, total))} />
    </svg>}
    <div className="focus-readout">
      <div className="focus-time" role="timer" aria-label={label}>{timerLabel(remaining)}</div>
      <span className="muted">{status}</span>
    </div>
  </div>
}

type Position = { x: number; y: number }
const positionKey = 'studyflow.focus-position'

function loadPosition(): Position | undefined {
  try {
    const value = JSON.parse(localStorage.getItem(positionKey) ?? 'null')
    if (Number.isFinite(value?.x) && Number.isFinite(value?.y)) return { x: value.x, y: value.y }
  } catch { /* A sessão pode ser usada com armazenamento do navegador indisponível. */ }
}

export function FocusDock() {
  const { pathname } = useLocation()
  const sessions = useData<StudySession[]>('/sessions', true, 15000)
  const active = sessions.data?.find((item) => item.status === 'running' || item.status === 'paused')
  const settings = useData<Settings>('/settings')
  const subjects = useData<Subject[]>('/subjects', Boolean(active?.subject_id))
  const { breakStarted, setBreakStarted } = useFocusBreak()
  const [hidden, setHidden] = useState<number>()
  const [position, setPosition] = useState(loadPosition)
  const [height, setHeight] = useState(245)
  const panel = useRef<HTMLElement>(null)
  const drag = useRef<{ id: number; offset: Position }>(null)
  const sessionKey = active?.id ?? breakStarted
  const visible = pathname !== '/produtividade' && sessionKey !== undefined && hidden !== sessionKey
  useEffect(() => {
    if (!visible || !panel.current) return
    const observer = new ResizeObserver(([entry]) => setHeight(entry.target.getBoundingClientRect().height))
    observer.observe(panel.current)
    return () => observer.disconnect()
  }, [visible])

  function move(position: Position, persist = false) {
    if (!panel.current) return
    const rect = panel.current.getBoundingClientRect()
    const next = {
      x: Math.max(8, Math.min(window.innerWidth - rect.width - 8, position.x)),
      y: Math.max(8, Math.min(window.innerHeight - rect.height - 8, position.y)),
    }
    setPosition(next)
    if (persist) {
      try { localStorage.setItem(positionKey, JSON.stringify(next)) } catch { /* O posicionamento continua nesta aba. */ }
    }
  }

  function begin(event: PointerEvent<HTMLButtonElement>) {
    if (!event.isPrimary || event.button !== 0 || !panel.current) return
    const rect = panel.current.getBoundingClientRect()
    drag.current = { id: event.pointerId, offset: { x: event.clientX - rect.left, y: event.clientY - rect.top } }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function movePointer(event: PointerEvent<HTMLButtonElement>, persist = false) {
    if (drag.current?.id !== event.pointerId) return
    const { x, y } = drag.current.offset
    move({ x: event.clientX - x, y: event.clientY - y }, persist)
    if (persist) drag.current = null
  }

  function moveKeyboard(event: KeyboardEvent<HTMLButtonElement>) {
    const shifts: Record<string, Position> = {
      ArrowLeft: { x: -20, y: 0 }, ArrowRight: { x: 20, y: 0 },
      ArrowUp: { x: 0, y: -20 }, ArrowDown: { x: 0, y: 20 },
    }
    const shift = shifts[event.key]
    const rect = panel.current?.getBoundingClientRect()
    if (!shift || !rect) return
    event.preventDefault()
    move({ x: rect.left + shift.x, y: rect.top + shift.y }, true)
  }

  const toggle = sessionKey === undefined || pathname === '/produtividade'
    ? <Link className="focus-link" to="/produtividade" aria-label="Abrir Pomodoro"><Timer size={17} /><span>Pomodoro</span></Link>
    : <button className="focus-link" aria-label={visible ? 'Minimizar Pomodoro' : 'Mostrar Pomodoro'}
      aria-expanded={visible} aria-controls="focus-dock" onClick={() => setHidden(visible ? sessionKey : undefined)}>
      <Timer size={17} /><span>{active?.status === 'paused' ? 'Foco pausado' : active ? 'Pomodoro ativo' : 'Intervalo'}</span>
    </button>

  return <>{toggle}{visible && createPortal(<aside ref={panel} id="focus-dock" className="focus-dock" aria-label="Cronômetro flutuante"
    style={position ? {
      left: 'clamp(8px, ' + position.x + 'px, calc(100dvw - var(--dock-width) - 8px))',
      top: 'clamp(8px, ' + position.y + 'px, calc(100dvh - ' + height + 'px - 8px))',
      right: 'auto', bottom: 'auto',
    } : undefined}>
    <div className="focus-dock-header">
      <button className="focus-grip" aria-label="Mover cronômetro" title="Arraste ou use as setas do teclado"
        onPointerDown={begin} onPointerMove={movePointer} onPointerUp={(event) => movePointer(event, true)}
        onPointerCancel={() => { drag.current = null }} onLostPointerCapture={() => { drag.current = null }} onKeyDown={moveKeyboard}>
        <GripHorizontal size={18} />Pomodoro
      </button>
      <button className="icon-btn" aria-label="Minimizar cronômetro" onClick={() => setHidden(sessionKey)}><Minus size={17} /></button>
    </div>
    {active ? <>
      {active.subject_id && <div className="focus-dock-subject">{subjects.data?.find((subject) => subject.id === active.subject_id)?.name}</div>}
      <FocusControls active={active} onFinish={() => setBreakStarted(Date.now())} />
    </> : breakStarted !== undefined && <FocusBreak started={breakStarted} minutes={settings.data?.break_minutes ?? 5} onClose={() => setBreakStarted(undefined)} />}
    <Link to="/produtividade" className="focus-dock-link">Abrir painel de produtividade</Link>
  </aside>, document.body)}</>
}

export function FocusControls({ active, onFinish, large = false }: { active: StudySession; onFinish?: () => void; large?: boolean }) {
  const [now, setNow] = useState(() => Date.now())
  const action = useAction()
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(id)
  }, [])
  const remaining = Math.max(0, active.target - sessionElapsed(active, now))
  const toggle = active.status === 'running' ? 'pause' : 'resume'
  function change(operation: 'pause' | 'resume' | 'finish' | 'cancel') {
    void action.run(() => api('/sessions/' + active.id + '/' + operation, 'POST'), operation === 'finish' ? onFinish : undefined)
  }
  return <div className={'focus-controls' + (large ? ' focus-controls-large' : '')}>
    <FocusClock total={active.target} remaining={remaining} label="Tempo restante de foco" large={large}
      status={remaining === 0 ? 'Tempo de foco concluído' : active.status === 'paused' ? 'Foco pausado' : 'Tempo de foco'} />
    <div className="actions">
      {remaining > 0 && <button className="btn small" disabled={action.busy} onClick={() => change(toggle)}>{toggle === 'pause' ? 'Pausar' : 'Retomar'}</button>}
      <button className="btn small primary" disabled={action.busy} onClick={() => change('finish')}>Concluir foco</button>
      <button className="btn small danger" disabled={action.busy} onClick={() => change('cancel')}>Cancelar foco</button>
    </div>
    <FormError error={action.error} />
  </div>
}

export function FocusBreak({ minutes, started, onClose, large = false }: { minutes: number; started: number; onClose: () => void; large?: boolean }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(id)
  }, [])
  const remaining = Math.max(0, Math.ceil((started + minutes * 60000 - now) / 1000))
  return <div className={'focus-controls' + (large ? ' focus-controls-large' : '')}>
    <FocusClock total={minutes * 60} remaining={remaining} label="Tempo restante de intervalo" large={large}
      status={remaining ? 'Intervalo do Pomodoro' : 'Intervalo concluído'} />
    <button className="btn small" onClick={onClose}>{remaining ? 'Encerrar intervalo' : 'Fechar intervalo'}</button>
  </div>
}
