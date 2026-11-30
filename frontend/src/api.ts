import { useQuery } from '@tanstack/react-query'

export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const multipart = body instanceof FormData
  const response = await fetch('/api' + path, {
    method,
    headers: body === undefined || multipart ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : multipart ? body : JSON.stringify(body),
    credentials: 'same-origin',
  })
  if (!response.ok) {
    const fault = await response.json().catch(() => null) as { detail?: string | { loc: string[]; msg: string }[] } | null
    const detail = fault?.detail
    throw new Error(typeof detail === 'string' ? detail : Array.isArray(detail) ? 'Confira os campos informados e tente novamente.' : 'Não foi possível acessar o servidor local.')
  }
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}

export function useData<T>(path: string, enabled = true, polling?: number | false) {
  return useQuery<T>({ queryKey: [path], queryFn: () => api<T>(path), enabled, refetchInterval: polling })
}

export function params(values: Record<string, string | number | boolean | null | undefined>) {
  const search = new URLSearchParams()
  Object.entries(values).forEach(([key, value]) => {
    if (value !== null && value !== undefined && value !== '') search.set(key, String(value))
  })
  return search.size ? '?' + search.toString() : ''
}

export type Named = {
  id: number; name: string; description: string; tags: string[]; position: number
  archived: boolean; deleted: boolean; created: string
}
export type Course = Named & { modality: string }
export type Semester = Named & { course_id: number; start: string | null; end: string | null }
export type Subject = Named & { course_id: number; semester_id: number | null; color: string; icon: string; priority: number }
export type Topic = Named & { subject_id: number; parent_id: number | null }
export type Note = Named & {
  body: string; kind: 'nota' | 'resumo'; subject_id: number | null; topic_id: number | null
  material_id: number | null; card_id: number | null; source_id: number | null
}
export type Material = {
  id: number; name: string; ext: string; status: string; created: string; size: number
  subject_id: number | null; topic_ids?: number[]
}
export type Segment = { id: number; material_id: number; locator: string; page: number | null; text: string; material?: string }
export type Source = { material_id: number; material: string; locator: string; page: number | null; segment_id: number }
export type Card = {
  id: number; front: string; back: string; kind: string; difficulty: string; due: string; tags: string[]
  subject_id: number | null; topic_id: number | null; source_id: number | null; created: string
}
export type StudyEvent = Named & { day: string; time: string | null; minutes: number; kind: string; subject_id: number | null; done: boolean; automatic: boolean }
export type StudySession = { id: number; target: number; elapsed: number; since: string | null; status: string; finished: string | null; created: string; subject_id: number | null }
export type Settings = { retention: number; daily_limit: number; availability: number[]; daily_goal: number; weekly_goal: number; focus_minutes: number; break_minutes: number }
