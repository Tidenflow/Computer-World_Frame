import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ExternalLink, MessageSquare, ThumbsUp, Trash2 } from 'lucide-react'
import { api, ApiError, errorMessage, type Contribution, type MarineMap, type MarineNodeData, type User } from '../marine-api'

export function MarineNode({ map, node, user, onLogin, onAccessLost }: {
  map: MarineMap
  node: MarineNodeData
  user: User | null
  onLogin: () => void
  onAccessLost: (id: string) => void
}) {
  const [notes, setNotes] = useState<Contribution[]>([])
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [replyTo, setReplyTo] = useState<Contribution | null>(null)
  const readOnly = map.visibility === 'private' && map.ownerId !== user?.id
  const canModerate = user?.role === 'admin' && (map.visibility === 'public' || map.takenDown)
  const commentInput = useRef<HTMLTextAreaElement>(null)
  const path = '/maps/' + map.id + '/nodes/' + node.id + '/contributions'

  useEffect(() => {
    let current = true
    api<Contribution[]>(path).then((data) => {
      if (current) setNotes(data)
    }).catch((error) => {
      if (!current) return
      if (error instanceof ApiError && error.status === 404) onAccessLost(map.id)
      else setError(errorMessage(error))
    }).finally(() => { if (current) setLoading(false) })
    return () => { current = false }
  }, [path, map.id, map.visibility, user?.id, onAccessLost])

  function reportError(error: unknown) {
    if (error instanceof ApiError && error.status === 404) onAccessLost(map.id)
    else setError(errorMessage(error))
  }

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    setError('')
    setPending(true)
    try {
      const note = await api<Contribution>(path, 'POST', { body: data.get('body'), url: data.get('url'), parentId: replyTo?.id })
      setNotes((previous) => [note, ...previous])
      form.reset()
      setReplyTo(null)
    } catch (error) {
      reportError(error)
    } finally {
      setPending(false)
    }
  }

  async function remove(id: string) {
    if (!window.confirm('删除这条评论？如果是主评论，其回复也会删除。')) return
    setError('')
    setPending(true)
    try {
      await api('/contributions/' + id, 'DELETE')
      setNotes((previous) => previous.filter((note) => note.id !== id && note.parentId !== id))
      if (replyTo?.id === id) setReplyTo(null)
    } catch (error) {
      reportError(error)
    } finally {
      setPending(false)
    }
  }

  async function like(note: Contribution) {
    if (!user) return onLogin()
    setError('')
    setPending(true)
    try {
      const update = await api<Pick<Contribution, 'likes' | 'liked'>>('/contributions/' + note.id + '/like', 'PUT', { liked: !note.liked })
      setNotes((previous) => previous.map((item) => item.id === note.id ? { ...item, ...update } : item))
    } catch (error) {
      reportError(error)
    } finally {
      setPending(false)
    }
  }

  function renderNote(note: Contribution) {
    return <article key={note.id} className={note.parentId ? 'mf-note mf-reply' : 'mf-note'}>
      <div><strong>{note.author}</strong>
        <time dateTime={new Date(note.createdAt).toISOString()}>{new Date(note.createdAt).toLocaleDateString('zh-CN')}</time>
        {(canModerate || (!readOnly && note.authorId === user?.id)) &&
          <button className="mf-icon" title="删除评论" aria-label="删除评论" disabled={pending} onClick={() => void remove(note.id)}><Trash2 size={15} /></button>}
      </div>
      {note.body && <p>{note.body}</p>}
      {note.url && <a href={note.url} target="_blank" rel="noreferrer"><ExternalLink size={14} /> 参考资料</a>}
      <div className="mf-note-actions">
        {readOnly ? <span><ThumbsUp size={14} aria-hidden="true" /> {note.likes}</span> :
        <button aria-pressed={Boolean(note.liked)} aria-label={note.liked ? '取消点赞' : '点赞'} disabled={pending} onClick={() => void like(note)}>
          <ThumbsUp size={14} />{note.likes}
        </button>}
        {!readOnly && !note.parentId && <button onClick={() => {
          if (!user) return onLogin()
          setReplyTo(note)
          commentInput.current?.focus()
        }}><MessageSquare size={14} />回复</button>}
      </div>
    </article>
  }

  return (
      <section className="mf-notes">
        <h3>节点评论 <span>{notes.length}</span></h3>
        {!readOnly && (user ?
          <form onSubmit={publish}>
            {replyTo && <div className="mf-note-actions">
              <span>回复 {replyTo.author}</span><button type="button" onClick={() => setReplyTo(null)}>取消回复</button>
            </div>}
            <label>你的理解<textarea ref={commentInput} name="body" rows={3} maxLength={2000} /></label>
            <label>资料链接<input type="url" name="url" placeholder="https://" maxLength={2048} /></label>
            <button className="mf-primary" disabled={pending || loading}>{replyTo ? '发表回复' : '发表评论'}</button>
          </form> :
          <button className="mf-button" onClick={onLogin}>登录后发表</button>
        )}
        {error && <p className="mf-error" role="alert">{error}</p>}
        {loading && <p className="mf-muted" role="status">加载节点补充…</p>}
        {!loading && !error && notes.length === 0 && <p className="mf-muted">暂无补充</p>}
        {notes.filter((note) => !note.parentId).map((note) => <div key={note.id}>
          {renderNote(note)}
          {notes.filter((reply) => reply.parentId === note.id).reverse().map(renderNote)}
        </div>)}
      </section>
  )
}
