import { createContext, useContext, useState, useCallback, useEffect } from 'react'
import { apiClient, extractAuthTokens, refreshAccessToken, saveTokens, clearTokens, revokeIdleRefreshToken } from '../lib/apiClient'
import { buildBotPayload, type BotProtectionPayload } from '../services/botProtectionService'
import { cartService } from '../services/cartService'

export type UserRole = 'patient' | 'customer' | 'doctor' | 'pediatrician' | 'pharmacist' | 'admin' | 'lab_partner' | 'lab_technician' | 'ppb_inspector' | 'inventory_staff'

export interface User {
  id: number
  name: string
  email: string
  role: UserRole
  phone?: string
  labPartnerId?: string
  labPartnerName?: string
  labTechId?: string
}

export interface LoginChallenge {
  otp_required: true
  challenge_id: string
  delivery_channel: 'email' | 'sms' | 'both'
  email_hint?: string
  phone_hint?: string
  expires_in: number
  resend_after: number
}

type LoginOptions = Partial<BotProtectionPayload> & { email_fallback_challenge_id?: string }

interface AuthContextType {
  user: User | null
  isLoggedIn: boolean
  isLoading: boolean
  login: (email: string, password: string, botPayload?: LoginOptions) => Promise<User | LoginChallenge>
  verifyLoginOTP: (challengeId: string, code: string) => Promise<User>
  logout: () => Promise<void>
  updateUser: (updates: Partial<User>) => void
}

const IDLE_TIMEOUT_MS = 60 * 60 * 1000
const LAST_ACTIVITY_KEY = 'ava_last_activity'

function lastActivity(): number {
  return Number(localStorage.getItem(LAST_ACTIVITY_KEY)) || 0
}

function isIdle(): boolean {
  const last = lastActivity()
  return last > 0 && Date.now() - last >= IDLE_TIMEOUT_MS
}

const AuthContext = createContext<AuthContextType | null>(null)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(() => isIdle() ? null : getStoredUser())
  const [isLoading, setIsLoading] = useState(() => shouldRestoreSession())

  // Listen for token expiry dispatched by apiClient interceptor
  useEffect(() => {
    const handleExpired = () => setUser(null)
    const syncSignOut = (event: StorageEvent) => {
      if ((event.key === 'ava_user' || event.key === null) && !getStoredUser()) setUser(null)
    }
    window.addEventListener('ava:session-expired', handleExpired)
    window.addEventListener('storage', syncSignOut)
    return () => {
      window.removeEventListener('ava:session-expired', handleExpired)
      window.removeEventListener('storage', syncSignOut)
    }
  }, [])

  useEffect(() => {
    let isMounted = true

    const restoreSession = async () => {
      if (isIdle()) {
        expireIdleSession()
        setIsLoading(false)
        return
      }
      const accessToken = localStorage.getItem('ava_access_token')
      const refreshToken = localStorage.getItem('ava_refresh_token')
      const storedUser = getStoredUser()
      const needsAccessToken = !accessToken && !!refreshToken
      const needsUserHydration = (!!accessToken || needsAccessToken) && !storedUser

      if (!needsAccessToken && !needsUserHydration) {
        if (isMounted) setIsLoading(false)
        return
      }

      if (isMounted) setIsLoading(true)

      try {
        let nextAccessToken = accessToken
        if (!nextAccessToken && refreshToken) {
          nextAccessToken = await refreshAccessToken(refreshToken)
        }

        if (!storedUser && nextAccessToken) {
          const res = await apiClient.get('/auth/me/')
          const data = res.data?.data ?? res.data
          if (!isMounted || !localStorage.getItem('ava_access_token')) return
          const mapped = mapApiUser(data)
          localStorage.setItem('ava_user', JSON.stringify(mapped))
          if (isMounted) setUser(mapped)
        }
      } catch {
        // clearSession() dispatches ava:session-expired which sets user to null
      } finally {
        if (isMounted) setIsLoading(false)
      }
    }

    void restoreSession()

    return () => {
      isMounted = false
    }
  }, [])

  useEffect(() => {
    if (!user) return
    if (!lastActivity()) localStorage.setItem(LAST_ACTIVITY_KEY, String(Date.now()))

    let timer: number
    const checkIdle = () => {
      window.clearTimeout(timer)
      if (!localStorage.getItem('ava_user')) return
      if (isIdle()) {
        expireIdleSession()
        return
      }
      timer = window.setTimeout(checkIdle, IDLE_TIMEOUT_MS - (Date.now() - lastActivity()))
    }

    const recordActivity = () => {
      if (!localStorage.getItem('ava_user') || document.visibilityState !== 'visible') return
      if (isIdle()) {
        checkIdle()
        return
      }
      if (Date.now() - lastActivity() >= 1000) {
        localStorage.setItem(LAST_ACTIVITY_KEY, String(Date.now()))
      }
    }

    const events = ['pointerdown', 'pointermove', 'keydown', 'scroll']
    for (const event of events) window.addEventListener(event, recordActivity, { passive: true, capture: true })
    document.addEventListener('visibilitychange', checkIdle)
    window.addEventListener('focus', checkIdle)
    checkIdle()
    return () => {
      window.clearTimeout(timer)
      for (const event of events) window.removeEventListener(event, recordActivity, true)
      document.removeEventListener('visibilitychange', checkIdle)
      window.removeEventListener('focus', checkIdle)
    }
  }, [user])

  const completeLogin = useCallback(async (data: Record<string, unknown>): Promise<User> => {
    const { access, refresh } = extractAuthTokens(data)
    if (!access || !refresh || !data.user) throw new Error('Incomplete login response. Please try again.')
    localStorage.setItem(LAST_ACTIVITY_KEY, String(Date.now()))
    saveTokens(access, refresh)
    const mapped = mapApiUser(data.user as Record<string, unknown>)
    setUser(mapped)
    localStorage.setItem('ava_user', JSON.stringify(mapped))
    await cartService.mergeLocalCart()
    return mapped
  }, [])

  const login = useCallback(async (
    email: string,
    password: string,
    botPayload: LoginOptions = {},
  ): Promise<User | LoginChallenge> => {
    setIsLoading(true)
    try {
      const res = await apiClient.post('/auth/login/', { email: email.trim().toLowerCase(), password, ...buildBotPayload(), ...botPayload })
      const data = res.data?.data ?? res.data
      if (data.otp_required === true) return data as LoginChallenge
      return await completeLogin(data)
    } finally {
      setIsLoading(false)
    }
  }, [completeLogin])

  const verifyLoginOTP = useCallback(async (challengeId: string, code: string): Promise<User> => {
    setIsLoading(true)
    try {
      const res = await apiClient.post('/auth/login/verify-otp/', { challenge_id: challengeId, code })
      return await completeLogin(res.data?.data ?? res.data)
    } finally {
      setIsLoading(false)
    }
  }, [completeLogin])

  const logout = useCallback(async () => {
    const refresh = localStorage.getItem('ava_refresh_token')
    try {
      if (refresh) await apiClient.post('/auth/logout/', { refresh })
    } catch {
      // Local session cleanup must still complete if server-side logout fails.
    }
    clearTokens()
    localStorage.removeItem('ava_user')
    localStorage.removeItem(LAST_ACTIVITY_KEY)
    setUser(null)
  }, [])

  const updateUser = useCallback((updates: Partial<User>) => {
    setUser((prev) => {
      const next = prev ? { ...prev, ...updates } : (updates as User)
      localStorage.setItem('ava_user', JSON.stringify(next))
      return next
    })
  }, [])

  return (
    <AuthContext.Provider value={{ user, isLoggedIn: !!user, isLoading, login, verifyLoginOTP, logout, updateUser }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}

function expireIdleSession() {
  const refresh = localStorage.getItem('ava_refresh_token')
  const access = localStorage.getItem('ava_access_token')
  clearTokens()
  localStorage.removeItem('ava_user')
  localStorage.removeItem(LAST_ACTIVITY_KEY)
  window.dispatchEvent(new Event('ava:session-expired'))
  if (refresh) {
    void revokeIdleRefreshToken(refresh, access)
  }
}

function mapApiUser(data: Record<string, unknown>): User {
  return {
    id: data.id as number,
    name: (data.full_name ?? data.name ?? (data.email as string)?.split('@')[0] ?? '') as string,
    email: data.email as string,
    role: (data.role ?? 'patient') as UserRole,
    phone: data.phone as string | undefined,
  }
}

function getStoredUser(): User | null {
  const stored = localStorage.getItem('ava_user')
  if (!stored) return null

  try {
    return JSON.parse(stored) as User
  } catch {
    localStorage.removeItem('ava_user')
    return null
  }
}

function shouldRestoreSession() {
  const accessToken = localStorage.getItem('ava_access_token')
  const refreshToken = localStorage.getItem('ava_refresh_token')
  return (!accessToken && !!refreshToken) || (!!accessToken && !getStoredUser())
}
