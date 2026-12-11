import type { Node } from './types'

export type Visibility = 'public' | 'private'
export type User = { id: string; username: string; role: 'user' | 'admin' }
export type MapSummary = { id: string; title: string; ownerId: string | null; visibility: Visibility; author: string; takenDown: boolean }
export type MarineNodeData = Node & { linkedMap?: { id: string; title: string } }
export type MarineMap = MapSummary & { nodes: MarineNodeData[] }
export type Contribution = { id: string; authorId: string; author: string; body: string; url: string; createdAt: number; parentId: string | null; likes: number; liked: boolean | number }

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch('/api' + path, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (response.status === 204) return undefined as T
  const data = await response.json()
  if (!response.ok) throw new ApiError(data.message || '请求失败', response.status)
  return data
}

export async function uploadMap(file: File): Promise<MapSummary> {
  if (file.size > 1024 * 1024) throw new Error('JSON 文件不能超过 1 MB')
  const response = await fetch('/api/maps', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: file,
  })
  const data = await response.json()
  if (!response.ok) throw new ApiError(data.message || '上传失败', response.status)
  return data
}

export function errorMessage(error: unknown) {
  return error instanceof TypeError ? '无法连接 MarineFrame，请检查本地服务' :
    error instanceof Error ? error.message : '操作失败'
}
