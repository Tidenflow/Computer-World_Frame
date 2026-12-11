import { useState, type FormEvent } from 'react'
import { X } from 'lucide-react'
import { api, errorMessage, type User } from '../marine-api'

export function MarineAccount({ onClose, onLogin }: { onClose: () => void; onLogin: (user: User) => void }) {
  const [register, setRegister] = useState(false)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setError('')
    setPending(true)
    try {
      onLogin(await api<User>(register ? '/users' : '/sessions', 'POST', {
        username: form.get('username'), password: form.get('password'),
      }))
    } catch (error) {
      setError(errorMessage(error))
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="mf-scrim">
      <section className="mf-dialog" role="dialog" aria-modal="true" aria-labelledby="mf-auth-title">
        <div className="mf-panel-heading">
          <h2 id="mf-auth-title">{register ? '创建账号' : '登录 MarineFrame'}</h2>
          <button className="mf-icon" onClick={onClose} aria-label="关闭登录"><X size={18} /></button>
        </div>
        <form onSubmit={submit}>
          <label>用户名<input name="username" autoComplete="username" required maxLength={32} autoFocus /></label>
          <label>密码<input name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'} required minLength={register ? 8 : undefined} maxLength={128} /></label>
          {error && <p role="alert" className="mf-error">{error}</p>}
          <button className="mf-primary" disabled={pending}>{register ? '注册并登录' : '登录'}</button>
        </form>
        <button className="mf-link" disabled={pending} onClick={() => { setRegister(!register); setError('') }}>
          {register ? '已有账号，返回登录' : '创建账号'}
        </button>
      </section>
    </div>
  )
}
