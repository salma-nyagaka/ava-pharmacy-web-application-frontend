import { STAFF_DASHBOARDS } from '../../utils/roleNavigation'
import { useEffect, useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { TurnstileChallenge } from '../../components/Security/TurnstileChallenge'
import { useAuth, type LoginChallenge } from '../../context/AuthContext'
import { buildBotPayload, isBotChallengeEnabled } from '../../services/botProtectionService'
import favicon from '../../assets/images/logos/favicon.png'
import '../../styles/pages/AuthPage.css'


function getPostLoginPath(role: string, redirect: string) {
  const normalizedRole = role.toLowerCase()
  const staffDashboard = STAFF_DASHBOARDS[normalizedRole]

  if (staffDashboard) {
    return staffDashboard
  }

  return redirect || '/'
}

function LoginPage() {
  const { login, verifyLoginOTP, isLoggedIn, user } = useAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const redirect = searchParams.get('redirect') ?? ''

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(false)
  const [rememberMe, setRememberMe] = useState(false)
  const [website, setWebsite] = useState('')
  const [challengeToken, setChallengeToken] = useState('')
  const [challengeResetKey, setChallengeResetKey] = useState(0)
  const [serverRequiresChallenge, setServerRequiresChallenge] = useState(false)
  const challengeRequired = isBotChallengeEnabled() || serverRequiresChallenge

  const [otp, setOtp] = useState<LoginChallenge | null>(null)
  const [code, setCode] = useState('')
  const [resendNotice, setResendNotice] = useState('')
  const [expiresAt, setExpiresAt] = useState(0)
  const [resendAt, setResendAt] = useState(0)
  const [now, setNow] = useState(Date.now())

  useEffect(() => {
    if (!otp) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [otp])

  const beginOTP = (challenge: LoginChallenge) => {
    const started = Date.now()
    setOtp(challenge)
    setCode('')
    setNow(started)
    setExpiresAt(started + challenge.expires_in * 1000)
    setResendAt(started + challenge.resend_after * 1000)
    setChallengeToken('')
    setChallengeResetKey((key) => key + 1)
  }
  const resendSeconds = Math.max(0, Math.ceil((resendAt - now) / 1000))
  const expirySeconds = Math.max(0, Math.ceil((expiresAt - now) / 1000))

  if (isLoggedIn && user) {
    return <Navigate to={getPostLoginPath(user.role, redirect)} replace />
  }

  const clearField = (field: string) =>
    setFieldErrors((prev) => { const n = { ...prev }; delete n[field]; return n })

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!email.trim() || !password.trim()) {
      setError('Please enter your email and password.')
      return
    }

    if (challengeRequired && !challengeToken) {
      setError('Please complete the security verification before signing in.')
      return
    }

    setLoading(true)
    setError('')
    setFieldErrors({})

    try {
      const loggedInUser = await login(email.trim().toLowerCase(), password, buildBotPayload(website, challengeToken))

      if ('otp_required' in loggedInUser) {
        beginOTP(loggedInUser)
      } else {
        setPassword('')
        navigate(getPostLoginPath(loggedInUser.role, redirect), { replace: true })
      }
    } catch (err: unknown) {
      setChallengeToken('')
      setChallengeResetKey((key) => key + 1)
      type ApiErr = { response?: { data?: { error?: { message?: string; details?: { errors?: { details?: Record<string, string[]> } } } } } }
      const axiosErr = err as ApiErr
      // A backend challenge requirement must remain visible even when the build lacks a site key.
      if (JSON.stringify(axiosErr?.response?.data ?? {}).includes('BOT_CHALLENGE_REQUIRED')) {
        setServerRequiresChallenge(true)
      }
      const details = axiosErr?.response?.data?.error?.details?.errors?.details
      if (details && typeof details === 'object') {
        const mapped: Record<string, string> = {}
        const leftover: string[] = []
        for (const [field, msgs] of Object.entries(details)) {
          const msg = Array.isArray(msgs) ? msgs[0] : String(msgs)
          if (field === 'email' || field === 'password') {
            mapped[field] = msg
          } else {
            leftover.push(msg)
          }
        }
        setFieldErrors(mapped)
        if (leftover.length) setError(leftover.join(' '))
      } else {
        setError(axiosErr?.response?.data?.error?.message ?? 'Invalid email or password.')
      }
    } finally {
      setLoading(false)
    }
  }

  const otpError = (err: unknown, fallback = 'Unable to verify your code. Please try again.') => {
    const data = (err as { response?: { data?: { detail?: string; error?: { message?: string } } } })?.response?.data
    return data?.error?.message ?? data?.detail ?? fallback
  }

  const handleVerify = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!otp || loading) return
    if (!/^[0-9]{6}$/.test(code)) {
      setError('Enter the six-digit verification code.')
      return
    }
    setError('')
    setLoading(true)
    try {
      const loggedInUser = await verifyLoginOTP(otp.challenge_id, code)
      setPassword('')
      setCode('')
      navigate(getPostLoginPath(loggedInUser.role, redirect), { replace: true })
    } catch (err) {
      setError(otpError(err))
    } finally {
      setLoading(false)
    }
  }

  const handleResend = async (byEmail = false) => {
    if (!otp || loading || resendSeconds > 0) return
    // Reuse the credential step, with a fresh CAPTCHA when configured.
    setError('')
    setResendNotice('')
    if (challengeRequired && !challengeToken) {
      setError('Complete the security verification to resend your code.')
      return
    }
    setLoading(true)
    try {
      const result = await login(email.trim().toLowerCase(), password, {
        ...buildBotPayload(website, challengeToken),
        ...(byEmail || otp.delivery_channel === 'email' ? { email_fallback_challenge_id: otp.challenge_id } : {}),
      })
      if ('otp_required' in result) {
        beginOTP(result)
        setResendNotice(result.delivery_channel === 'both'
          ? 'A new code was sent to your email and phone. Use the latest code you receive.'
          : result.delivery_channel === 'sms'
          ? 'A new text was requested. Use the latest code you receive.'
          : 'A new email was requested. Use the latest code you receive.')
      } else {
        setPassword('')
        navigate(getPostLoginPath(result.role, redirect), { replace: true })
      }
    } catch (err) {
      const response = (err as { response?: { status?: number; headers?: Record<string, string> } }).response
      if (response?.status === 429) {
        const retryAfter = Number(response.headers?.['retry-after'])
        const started = Date.now()
        setNow(started)
        setResendAt(started + (Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 60) * 1000)
      }
      setError(otpError(err, 'Unable to request a new code. Please try again.'))
      if (JSON.stringify((err as { response?: { data?: unknown } })?.response?.data ?? {}).includes('BOT_CHALLENGE_REQUIRED')) {
        setServerRequiresChallenge(true)
      }
      setChallengeToken('')
      setChallengeResetKey((key) => key + 1)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="login-page">
      {/* Left brand panel */}
      <div className="login-brand">
        <div className="login-brand__inner">
          <div className="login-brand__logo-wrap">
            <img src={favicon} alt="AVA Health" className="login-brand__logo" />
            <span className="login-brand__name">AVA Health</span>
          </div>

          <div className="login-brand__body">
            <h1 className="login-brand__headline">
              Your health,<br />delivered.
            </h1>
            <p className="login-brand__sub">
              Kenya's trusted pharmacy and telemedicine platform_ prescriptions, consultations, and lab tests in one place.
            </p>

            <ul className="login-brand__features">
              {[
                'Track orders and deliveries in real time',
                'Upload and manage prescription approvals',
                'Book doctor & pediatric consultations',
                'Access lab results and health records',
              ].map((feat) => (
                <li key={feat}>
                  <span className="login-brand__feat-icon">
                    <svg viewBox="0 0 16 16" fill="none">
                      <circle cx="8" cy="8" r="8" fill="rgba(255,255,255,0.18)"/>
                      <path d="M4.5 8l2.5 2.5 4.5-4.5" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/>
                    </svg>
                  </span>
                  {feat}
                </li>
              ))}
            </ul>
          </div>

          <div className="login-brand__stats">
            <div className="login-brand__stat">
              <strong>Pharmacy</strong>
              <span>Support</span>
            </div>
            <div className="login-brand__stat-divider" />
            <div className="login-brand__stat">
              <strong>Lab</strong>
              <span>Test booking</span>
            </div>
            <div className="login-brand__stat-divider" />
            <div className="login-brand__stat">
              <strong>Online</strong>
              <span>Support</span>
            </div>
          </div>
        </div>
      </div>

      {/* Right form panel */}
      <div className="login-form-panel">
        <div className={otp ? "login-form-inner login-otp" : "login-form-inner"}>
          <div className="login-form-header">
            <h2 className="login-form-header__title">{otp ? (otp.delivery_channel === 'both' ? 'Check your email and phone' : otp.delivery_channel === 'sms' ? 'Check your phone' : 'Check your email') : 'Welcome back'}</h2>
            <p className="login-form-header__sub">{otp ? `Enter the code sent to ${otp.delivery_channel === 'both' ? `${otp.email_hint} and ${otp.phone_hint}` : otp.delivery_channel === 'sms' ? otp.phone_hint : otp.email_hint}` : 'Sign in to your AVA Health account'}</p>
          </div>

          {otp ? (
            <form className="login-form login-otp__form" onSubmit={handleVerify} noValidate>
              <div className="login-field">
                <label htmlFor="login-otp">Verification code</label>
                <div className="login-field__input-wrap">
                  <input id="login-otp" type="text" inputMode="numeric" autoComplete="one-time-code"
                    autoFocus maxLength={6} pattern="[0-9]{6}" value={code}
                    onChange={(event) => { setCode(event.target.value.replace(/[^0-9]/g, '').slice(0, 6)); setError('') }}
                    aria-describedby="login-otp-status" aria-invalid={Boolean(error)} disabled={loading}
                    placeholder="Enter six-digit code" />
                </div>
              </div>
              <p id="login-otp-status" className="login-otp__expiry">
                {expirySeconds > 0 ? `Code expires in ${Math.floor(expirySeconds / 60)}:${String(expirySeconds % 60).padStart(2, '0')}.` : 'Your code has expired. Request a new code.'}
              </p>
              {error && <div className="login-error" role="alert">{error}</div>}
              {resendNotice && <p className="login-otp__notice" role="status">{resendNotice}</p>}
              <button type="submit" className="login-submit" disabled={loading || code.length !== 6 || expirySeconds === 0}>
                {loading ? 'Please wait…' : 'Verify and sign in'}
              </button>
              <div className="login-otp__resend" role="group" aria-label="Request another verification code">
                <p className="login-otp__resend-title">Didn’t get a code?</p>
                {challengeRequired && (
                  <div className="login-otp__security" aria-label="Security check">
                    <span className="login-captcha__label">Security check for resending</span>
                    <TurnstileChallenge action="login" onToken={setChallengeToken} resetKey={challengeResetKey} />
                  </div>
                )}
                <div className="login-otp__options">
                  <button type="button" className="login-otp__action" onClick={() => handleResend()}
                    disabled={loading || resendSeconds > 0}>
                    {resendSeconds > 0 ? `Resend code in ${resendSeconds}s` : 'Resend code'}
                  </button>
                  {otp.delivery_channel === 'sms' && (
                    <button type="button" className="login-otp__action" onClick={() => handleResend(true)}
                      disabled={loading || resendSeconds > 0}>
                      Email me a code instead
                    </button>
                  )}
                </div>
              </div>
              <div className="login-otp__footer">
                <button type="button" className="login-otp__action" disabled={loading} onClick={() => {
                  setOtp(null); setCode(''); setResendNotice(''); setPassword(''); setError(''); setFieldErrors({})
                  setChallengeToken(''); setChallengeResetKey((key) => key + 1)
                }}>Back to sign in</button>
                <Link className="login-otp__action" to="/contact">Contact support</Link>
              </div>
            </form>
          ) : (
          <form className="login-form" onSubmit={handleSubmit} noValidate>
            <input
              type="text"
              name="website"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
              style={{ position: 'absolute', left: '-10000px', width: 1, height: 1, opacity: 0 }}
            />
            <div className="login-field">
              <label htmlFor="login-email">Email address</label>
              <div className="login-field__input-wrap">
                <span className="login-field__icon">
                  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6">
                    <path d="M2.5 5.5h15v10a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1v-10z"/>
                    <path d="M2.5 5.5l7.5 6 7.5-6"/>
                  </svg>
                </span>
                <input
                  id="login-email"
                  type="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => { setEmail(e.target.value.toLowerCase()); clearField('email') }}
                  autoComplete="email"
                  autoFocus
                  aria-invalid={Boolean(fieldErrors.email)}
                  aria-describedby={fieldErrors.email ? 'login-email-error' : undefined}
                  className={fieldErrors.email ? 'login-field__input--error' : ''}
                />
              </div>
              {fieldErrors.email && <span id="login-email-error" className="login-field__error">{fieldErrors.email}</span>}
            </div>

            <div className="login-field">
              <div className="login-field__label-row">
                <label htmlFor="login-password">Password</label>
                <Link to="/auth/forgot-password" className="login-field__forgot">Forgot password?</Link>
              </div>
              <div className="login-field__input-wrap">
                <span className="login-field__icon">
                  <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6">
                    <rect x="3.5" y="9" width="13" height="9" rx="1.5"/>
                    <path d="M7 9V6.5a3 3 0 0 1 6 0V9"/>
                  </svg>
                </span>
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => { setPassword(e.target.value); clearField('password') }}
                  autoComplete="current-password"
                  aria-invalid={Boolean(fieldErrors.password)}
                  aria-describedby={fieldErrors.password ? 'login-password-error' : undefined}
                  className={fieldErrors.password ? 'login-field__input--error' : ''}
                />
                <button
                  type="button"
                  className="login-field__toggle"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? (
                    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6">
                      <path d="M2 10s3-6 8-6 8 6 8 6-3 6-8 6-8-6-8-6z"/>
                      <circle cx="10" cy="10" r="2.5"/>
                      <path d="M3 3l14 14" strokeLinecap="round"/>
                    </svg>
                  ) : (
                    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6">
                      <path d="M2 10s3-6 8-6 8 6 8 6-3 6-8 6-8-6-8-6z"/>
                      <circle cx="10" cy="10" r="2.5"/>
                    </svg>
                  )}
                </button>
              </div>
              {fieldErrors.password && <span id="login-password-error" className="login-field__error">{fieldErrors.password}</span>}
            </div>

            {challengeRequired && (
              <div className="login-captcha" aria-label="Security verification">
                <span className="login-captcha__label">Security verification</span>
                <TurnstileChallenge action="login" onToken={setChallengeToken} resetKey={challengeResetKey} />
                {isBotChallengeEnabled() && <p>{challengeToken ? 'Verification complete. You can sign in.' : 'Complete the check above to continue.'}</p>}
              </div>
            )}

            {error && (
              <div className="login-error">
                <svg viewBox="0 0 16 16" fill="currentColor">
                  <path d="M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1zm0 4a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-3.5A.75.75 0 0 1 8 5zm0 7a1 1 0 1 1 0-2 1 1 0 0 1 0 2z"/>
                </svg>
                {error}
              </div>
            )}

            <label className="login-remember">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
              />
              Remember me
            </label>

            <button type="submit" className="login-submit" disabled={loading || (challengeRequired && !challengeToken)}>
              {loading ? <><span className="login-spinner" />Signing in…</> : 'Sign in'}
            </button>

            <div className="login-divider"><span>or</span></div>

            <Link to="/register" className="login-guest">
              Create an account
            </Link>
          </form>
          )}

          {!otp && <p className="login-professional">
            Are you a medical professional?{' '}
            <Link to="/professional/register">Join AVA Health</Link>
          </p>}
        </div>
      </div>
    </div>
  )
}

export default LoginPage
