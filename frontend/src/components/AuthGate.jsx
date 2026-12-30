import { useEffect, useState } from 'react'
import { Panel } from './AdminUi'
import { request } from '../lib/api'
import { supabase } from '../lib/supabase'
import { useResource } from '../lib/useResource'
import { beginAdminWindow, clearAdminWindow, readAdminWindow } from '../lib/adminSessionWindow'

function Login({ onError }) {
  const [pending, setPending] = useState(false)

  async function signIn(event) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setPending(true)
    onError('')
    try {
      const { error } = await supabase.auth.signInWithPassword({ email: data.get('email'), password: data.get('password') })
      if (error) throw error
    } catch (error) {
      onError(error.message)
    } finally {
      setPending(false)
    }
  }

  return (
    <Panel title="Administrator sign-in">
      <form onSubmit={signIn}>
        <div className="auth-fields">
          <label>Email<input autoComplete="username" type="email" name="email" required /></label>
          <label>Password<input autoComplete="current-password" type="password" name="password" required /></label>
        </div>
        <button className="primary" disabled={pending}>{pending ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </Panel>
  )
}

function Mfa({ onError, onVerified, userId }) {
  const [factors, setFactors] = useState(null)
  const [factorId, setFactorId] = useState('')
  const [enrollment, setEnrollment] = useState(null)
  const [pending, setPending] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    let active = true
    supabase.auth.mfa.listFactors().then(({ data, error }) => {
      if (!active) return
      if (error) {
        setLoadError(error.message)
        return
      }
      const verified = data.totp.filter((factor) => factor.status === 'verified')
      setFactors(verified)
      setFactorId(verified[0]?.id || '')
    }).catch((error) => { if (active) setLoadError(error.message) })
    return () => { active = false }
  }, [revision])

  async function enroll() {
    setPending(true)
    onError('')
    try {
      const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp' })
      if (error) throw error
      setEnrollment(data.totp)
      setFactorId(data.id)
    } catch (error) {
      onError(error.message)
    } finally {
      setPending(false)
    }
  }

  async function verify(event) {
    event.preventDefault()
    const code = new FormData(event.currentTarget).get('code')
    setPending(true)
    onError('')
    try {
      const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code })
      if (error) throw error
      beginAdminWindow(sessionStorage, userId)
      onVerified()
      setEnrollment(null)
    } catch (error) {
      onError(error.message)
    } finally {
      setPending(false)
    }
  }

  return (
    <Panel title="Multi-factor authentication">
      {loadError && <p className="error" role="alert">{loadError} <button onClick={() => { setLoadError(''); setRevision((v) => v + 1) }}>Retry</button></p>}
      {!factors && !loadError && <p role="status">Loading authenticator devices…</p>}
      {factors?.length === 0 && !enrollment && (
        <>
          <p>Set up an authenticator app to access Project Arrow administration.</p>
          <button className="primary" disabled={pending} onClick={enroll}>Set up authenticator</button>
        </>
      )}
      {enrollment && (
        <div className="mfa-enrollment">
          <p>Scan this QR code using an authenticator app.</p>
          <img src={enrollment.qr_code} alt="Authenticator enrollment QR code" width="180" height="180" />
          <details><summary>Enter setup key manually</summary><code>{enrollment.secret}</code></details>
        </div>
      )}
      {factorId && (
        <form onSubmit={verify}>
          <div className="auth-fields">
            {factors?.length > 1 && (
              <label>Authenticator device<select value={factorId} onChange={(event) => setFactorId(event.target.value)}>
                {factors.map((factor) => <option key={factor.id} value={factor.id}>{factor.friendly_name || factor.id}</option>)}
              </select></label>
            )}
            <label>Authenticator code<input name="code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" required /></label>
          </div>
          <button className="primary" disabled={pending}>{pending ? 'Verifying…' : 'Verify code'}</button>
        </form>
      )}
    </Panel>
  )
}

function SignOut() {
  const [error, setError] = useState('')
  async function signOut() {
    try {
      const { error } = await supabase.auth.signOut()
      if (error) throw error
      clearAdminWindow(sessionStorage)
      setError('')
    } catch (failure) { setError(failure.message) }
  }
  return <><button onClick={signOut}>Sign out</button>{error && <p role="alert">{error}</p>}</>
}

function AuthenticatedAdmin({ children }) {
  const [session, setSession] = useState(undefined)
  const [access, setAccess] = useState(null)
  const [error, setError] = useState('')
  const [windowRevision, setWindowRevision] = useState(0)

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, value) => {
      if (event === 'SIGNED_OUT') clearAdminWindow(sessionStorage)
      const userId = value?.user?.id || ''
      try {
        if (sessionStorage.getItem('arrow-admin-history-user') !== userId) {
          sessionStorage.removeItem('arrow-admin-test-calculations-v1')
          sessionStorage.setItem('arrow-admin-history-user', userId)
        }
      } catch {
        // Browser storage may be unavailable.
      }
      setSession(value)
    })
    return () => subscription.unsubscribe()
  }, [])

  const token = session?.access_token
  useEffect(() => {
    if (!token) return
    const controller = new AbortController()
    async function checkAccess() {
      try {
        const { data, error } =
          await supabase.auth.mfa.getAuthenticatorAssuranceLevel()

        if (error) throw error
        if (!data) throw new Error('Unable to check MFA status.')
        if (controller.signal.aborted) return

        if (data.currentLevel === 'aal1' || data.currentLevel === null) {
          setAccess({ token, needsMfa: true })
          return
        }

        if (data.currentLevel !== 'aal2') {
          throw new Error('Unsupported authentication level.')
        }

        const profile = await request('/auth/session', {
          signal: controller.signal
        })

        if (!controller.signal.aborted) {
          setAccess({ token, profile })
        }
      } catch (failure) {
        if (!controller.signal.aborted) {
          setAccess({ token, error: failure.message })
        }
      }
    }

    checkAccess()
    return () => controller.abort()
  }, [token])

  const current = access?.token === token ? access : null
  // The window survives token refresh and page reload, but is never extended by either.
  const adminWindow = readAdminWindow(sessionStorage, session?.user?.id)
  const expiresAt = adminWindow?.expiresAt ?? null

  useEffect(() => {
    if (!expiresAt) return
    let active = true
    const expireIfNeeded = () => {
      if (!active || readAdminWindow(sessionStorage, session?.user?.id)) return
      clearAdminWindow(sessionStorage)
      setWindowRevision((value) => value + 1)
      supabase.auth.signOut().catch(() => setError('Session expired. Please sign in again.'))
    }
    const timer = window.setTimeout(expireIfNeeded, Math.max(0, expiresAt - Date.now()))
    window.addEventListener('focus', expireIfNeeded)
    document.addEventListener('visibilitychange', expireIfNeeded)
    return () => {
      active = false
      window.clearTimeout(timer)
      window.removeEventListener('focus', expireIfNeeded)
      document.removeEventListener('visibilitychange', expireIfNeeded)
    }
  }, [expiresAt, session?.user?.id, windowRevision])

  const canAlert = current?.profile?.role === 'ADMIN' && current.profile.aal === 'aal2' && Boolean(adminWindow)
  useEffect(() => {
    if (canAlert) request('/auth/login-alert', { method: 'POST' }).catch(() => {})
  }, [canAlert, session?.user?.id])

  if (current?.profile?.role === 'ADMIN' && current.profile.aal === 'aal2' && adminWindow) {
    return (
      <div>
        <div className="session-bar"><span>Administrator · MFA verified</span><SignOut /></div>
        {children}
      </div>
    )
  }

  return (
    <div className="auth-screen">
      <h1>Project Arrow</h1>
      {session === undefined || (session && !current) ? <p role="status">Checking your session…</p>
        : !session ? <Login onError={setError} />
        : current.needsMfa ? <Mfa key={session.user.id} userId={session.user.id} onError={setError} onVerified={() => setWindowRevision((value) => value + 1)} />
        : current.error ? <p className="error" role="alert">{current.error}</p>
        : current.profile.role !== 'ADMIN' ? <p className="error" role="alert">This account has no active administrator role.</p>
        : current.profile.aal === 'aal2' ? <p role="alert">Your 30-minute admin window has expired or is unavailable. Sign out and sign in again.</p>
        : <Mfa key={session.user.id} userId={session.user.id} onError={setError} onVerified={() => setWindowRevision((value) => value + 1)} />}
      {error && <p className="error" role="alert">{error}</p>}
      {session && <SignOut />}
    </div>
  )
}

export default function AuthGate({ children }) {
  const config = useResource('/auth/config')

  if (config.loading) return <div className="auth-screen"><p role="status">Connecting to Project Arrow…</p></div>
  if (config.error) return <div className="auth-screen"><p className="error" role="alert">{config.error}</p><button onClick={config.reload}>Retry</button></div>
  if (config.data?.mode === 'prototype') return children
  if (config.data?.mode !== 'supabase' || !supabase) {
    return <div className="auth-screen"><h1>Project Arrow</h1><p className="error" role="alert">Configure shared Supabase Auth to sign in.</p></div>
  }
  return <AuthenticatedAdmin>{children}</AuthenticatedAdmin>
}
