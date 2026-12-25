import { localApi, localError } from './local/api'

const hosted = import.meta.env.VITE_STATIC === '1'

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  if (hosted) {
    try {
      return (await localApi(path, init)) as T
    } catch (error) {
      throw new Error(localError(error).message)
    }
  }
  const res = await fetch(path, {
    credentials: 'include',
    headers: init?.body && !(init.body instanceof FormData) ? { 'content-type': 'application/json' } : undefined,
    ...init,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || 'Не получилось выполнить запрос')
  return data as T
}

export const post = <T,>(path: string, body?: unknown) =>
  api<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) })

export async function download(path: string, filename: string) {
  if (hosted) {
    const blob = await api<Blob>(path)
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    link.click()
    URL.revokeObjectURL(url)
    return
  }
  window.location.href = path
}
