import { describe, expect, it } from 'vitest'
import { localDay, sessionElapsed } from './format'

describe('estudo local', () => {
  it('mantém dias do calendário na hora local', () => {
    expect(localDay(new Date(2026, 10, 30, 23, 59))).toBe('2026-11-30')
  })

  it('acumula somente o tempo ativo da sessão', () => {
    const now = Date.parse('2026-11-30T12:01:00Z')
    expect(sessionElapsed({ elapsed: 17, since: '2026-11-30T12:00:00Z', status: 'running' }, now)).toBe(77)
    expect(sessionElapsed({ elapsed: 17, since: '2026-11-30T12:00:00Z', status: 'paused' }, now)).toBe(17)
  })
})
