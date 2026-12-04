import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import api from '../api/client'
import useAuthStore from '../store/authStore'
import { errorText } from '../utils/errors'

// 只在本機展示時顯示的合成示範帳號（由 backend/seed_demo.py 建立），方便現場切換角色。
const DEMO_PASSWORD = 'Demo-2026!'
const DEMO_ACCOUNTS = [
  { name: '林志明', role: '醫師', email: 'dr.lin@demo.example', hint: '審閱模型、標註、簽核' },
  { name: '王子豪', role: '工程師', email: 'eng.wang@demo.example', hint: '上傳新版本' },
  { name: '宏達精密加工', role: '廠商', email: 'vendor.hongda@demo.example', hint: '唯讀，查看已簽核版本' },
  { name: '陳怡安', role: '管理員', email: 'chen.admin@demo.example', hint: '建立專案、管理成員' },
]
const IS_LOCAL = ['127.0.0.1', 'localhost'].includes(window.location.hostname)

export default function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const { login } = useAuthStore()
  const navigate = useNavigate()

  const signIn = async (loginEmail, loginPassword) => {
    setError('')
    setBusy(true)
    try {
      const { data } = await api.post('/auth/login', { email: loginEmail, password: loginPassword }, { skipAuthRedirect: true })
      login(data.access_token, data.refresh_token)
      navigate('/projects')
    } catch (err) {
      setError(errorText(err, '登入失敗，請稍後再試。'))
    } finally {
      setBusy(false)
    }
  }

  const handleSubmit = (event) => {
    event.preventDefault()
    signIn(email, password)
  }

  return (
    <div className="login-page">
      <div className="login-stack">
        <form onSubmit={handleSubmit} className="login-panel">
          <div className="login-brand">
            <span className="ops-brand-mark">睿</span>
            <div>
              <strong>睿程生醫</strong>
              <span>醫材 3D 協作與追溯平台</span>
            </div>
          </div>
          <h1>登入</h1>
          {error && <p className="login-error">{error}</p>}
          <label htmlFor="login-email">Email</label>
          <input
            id="login-email"
            type="text"
            inputMode="email"
            autoComplete="username"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />
          <label htmlFor="login-password">密碼</label>
          <input
            id="login-password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
          <button type="submit" className="ops-primary" disabled={busy}>
            {busy ? '登入中…' : '登入'}
          </button>
        </form>

        {IS_LOCAL && (
          <section className="login-demo" aria-label="示範帳號">
            <div className="login-demo-title">
              <strong>示範帳號</strong>
              <span>本機展示用的合成帳號，點一下直接登入</span>
            </div>
            <div className="login-demo-grid">
              {DEMO_ACCOUNTS.map((account) => (
                <button key={account.email} type="button" disabled={busy} onClick={() => signIn(account.email, DEMO_PASSWORD)}>
                  <span className="login-demo-role">{account.role}</span>
                  <strong>{account.name}</strong>
                  <span>{account.hint}</span>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  )
}
