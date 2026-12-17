const {test} = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const root = require('node:path').resolve(__dirname, '../..')
const ts = require(root + '/node_modules/typescript')
const transpile = file => ts.transpileModule(fs.readFileSync(root + file, 'utf8'), {
  compilerOptions: {module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX},
}).outputText
const jsx = (type, props) => ({type, props})

function authHarness(responses, { stored = [], clock } = {}) {
  const storage = new Map(stored), requests = [], saved = [], merged = []
  const listeners = new Map()
  const timers = new Map()
  const revoked = []
  let timerId = 0
  function fire(event) {
    for (const listener of listeners.get(event) ?? []) listener()
  }
  const eventTarget = {
    addEventListener(event, listener) {
      if (!listeners.has(event)) listeners.set(event, new Set())
      listeners.get(event).add(listener)
    },
    removeEventListener(event, listener) { listeners.get(event)?.delete(listener) },
  }
  let value
  const module = {exports: {}}
  vm.runInNewContext(transpile('/src/context/AuthContext.tsx'), {
    module, exports: module.exports,
    Date: clock ? { now: () => clock.now } : Date,
    Event: class { constructor(type) { this.type = type } },
    window: {
      ...eventTarget,
      setTimeout(callback, delay) {
        timers.set(++timerId, { callback, deadline: clock.now + delay })
        return timerId
      },
      clearTimeout(id) { timers.delete(id) },
      dispatchEvent(event) { fire(event.type) },
    },
    document: { ...eventTarget, visibilityState: 'visible' },
    localStorage: {getItem: k => storage.get(k) ?? null, setItem: (k,v) => storage.set(k,v), removeItem: k => storage.delete(k)},
    require: name => {
      if (name === 'react') return {
        createContext: () => ({Provider: 'provider'}), useContext: () => value,
        useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}],
        useCallback: cb => cb, useEffect: effect => { if (clock) effect() },
      }
      if (name === 'react/jsx-runtime') return {jsx}
      if (name.includes('apiClient')) return {
        apiClient: {post: async (url, payload) => {
          requests.push({url,payload})
          const result = responses.shift()
          if (result instanceof Error) throw result
          return {data: result}
        }},
        extractAuthTokens: data => data.tokens ?? {}, saveTokens: (...tokens) => saved.push(tokens),
        clearTokens: () => { storage.delete('ava_access_token'); storage.delete('ava_refresh_token') },
        revokeIdleRefreshToken: async (...tokens) => revoked.push(tokens),
      }
      if (name.includes('botProtection')) return {buildBotPayload: () => ({})}
      if (name.includes('cartService')) return {cartService: {mergeLocalCart: async () => merged.push(true)}}
      throw Error(name)
    },
  })
  value = module.exports.AuthProvider({children: null}).props.value
  function advance(ms) {
    clock.now += ms
    for (const [id, timer] of [...timers]) {
      if (timer.deadline <= clock.now && timers.delete(id)) timer.callback()
    }
  }
  return {value, storage, requests, saved, merged, advance, fire, revoked}
}
const challenge = {otp_required:true, challenge_id:'challenge-uuid', delivery_channel:'email', email_hint:'p***@example.com', expires_in:300, resend_after:60}
const success = {user:{id:1,email:'patient@example.com',role:'customer'}, tokens:{access:'access',refresh:'refresh'}}

test('OTP challenge does not save tokens, a user, or merge the cart', async () => {
  const h = authHarness([{data:challenge}])
  assert.equal((await h.value.login(' PATIENT@example.com ', 'secret')).challenge_id, challenge.challenge_id)
  assert.equal(h.requests[0].payload.email, 'patient@example.com')
  assert.equal(h.storage.size, 0)
  assert.equal(h.saved.length, 0)
  assert.equal(h.merged.length, 0)
})
test('OTP success saves tokens and user, preserves leading zeroes and merges cart', async () => {
  const h = authHarness([{data:success}])
  const user = await h.value.verifyLoginOTP(challenge.challenge_id, '012345')
  assert.equal(h.requests[0].url, '/auth/login/verify-otp/')
  assert.equal(h.requests[0].payload.code, '012345')
  assert.equal(user.role, 'customer')
  assert.deepEqual(h.saved[0], ['access','refresh'])
  assert.equal(JSON.parse(h.storage.get('ava_user')).id, 1)
  assert.equal(h.merged.length, 1)
})
test('failed OTP and incomplete response never create a session', async () => {
  for (const response of [new Error('Invalid code'), {user:success.user}]) {
    const h = authHarness([response])
    await assert.rejects(h.value.verifyLoginOTP(challenge.challenge_id, '012345'))
    assert.equal(h.saved.length, 0)
    assert.equal(h.storage.size, 0)
  }
})
test('password-only rollout response remains supported', async () => {
  const h = authHarness([success])
  assert.equal((await h.value.login('patient@example.com','secret')).id, 1)
  assert.equal(h.saved.length, 1)
})

function pageHarness() {
  let states = [], cursor = 0, navigated = [], verify = [], timers = [], time = 100000
  const module = {exports:{}}
  class Clock extends Date { static now() { return time } }
  vm.runInNewContext(transpile('/src/pages/Auth/LoginPage.tsx'), {
    module, exports:module.exports, Date:Clock,
    window:{setInterval:cb=>{timers.push(cb);return 1},clearInterval:()=>{}},
    require: name => {
      if (name === 'react') return {
        useState: initial => {
          const i = cursor++
          if (!(i in states)) states[i] = typeof initial === 'function' ? initial() : initial
          return [states[i], v => { states[i] = typeof v === 'function' ? v(states[i]) : v }]
        }, useEffect:effect=>{effect()},
      }
      if (name === 'react/jsx-runtime') return {jsx,jsxs:jsx}
      if (name.includes('react-router')) return {Link:'link',Navigate:'navigate',useNavigate:()=> (...args)=>navigated.push(args),useSearchParams:()=>[new URLSearchParams('redirect=/checkout')]}
      if (name.includes('AuthContext')) return {useAuth:()=>({
        isLoggedIn:false,user:null,login:async()=>challenge,
        verifyLoginOTP:async(id,code)=>{verify.push([id,code]);return success.user},
      })}
      if (name.includes('roleNavigation')) return {STAFF_DASHBOARDS:{admin:'/admin'}}
      if (name.includes('botProtectionService')) return {isBotChallengeEnabled:()=>false,buildBotPayload:()=>({})}
      return {}
    }, URLSearchParams,
  })
  const render = () => {cursor=0;return module.exports.default()}
  function nodes(tree) {
    if (!tree || typeof tree !== 'object') return []
    return [tree,...[tree.props?.children].flat(Infinity).flatMap(nodes)]
  }
  const find = predicate => nodes(render()).find(predicate)
  return {find,navigated,verify,advance:seconds=>{time+=seconds*1000;timers.forEach(cb=>cb())}, render}
}

test('login page switches to OTP and redirects only after code verification', async () => {
  const h = pageHarness()
  h.find(n=>n.props?.id==='login-email').props.onChange({target:{value:'patient@example.com'}})
  h.find(n=>n.props?.id==='login-password').props.onChange({target:{value:'secret'}})
  await h.find(n=>n.type==='form').props.onSubmit({preventDefault(){}})
  assert.equal(h.navigated.length,0)
  assert.ok(h.find(n=>n.props?.id==='login-otp'))
  const submit = h.find(n=>n.type==='button' && n.props.type==='submit')
  assert.equal(submit.props.disabled,true)
  h.find(n=>n.props?.id==='login-otp').props.onChange({target:{value:'01a2345'}})
  assert.equal(h.find(n=>n.props?.id==='login-otp').props.value,'012345')
  await h.find(n=>n.type==='form').props.onSubmit({preventDefault(){}})
  assert.equal(h.verify[0][1],'012345')
  assert.equal(h.navigated[0][0],'/checkout')
})
test('back to sign in clears password and OTP', async () => {
  const h = pageHarness()
  h.find(n=>n.props?.id==='login-email').props.onChange({target:{value:'patient@example.com'}})
  h.find(n=>n.props?.id==='login-password').props.onChange({target:{value:'secret'}})
  await h.find(n=>n.type==='form').props.onSubmit({preventDefault(){}})
  h.find(n=>n.type==='button' && n.props.children==='Back to sign in').props.onClick()
  assert.equal(h.find(n=>n.props?.id==='login-password').props.value,'')
  assert.equal(h.find(n=>n.props?.id==='login-otp'),undefined)
})


test('resend cooldown and code expiry update the available actions', async () => {
  const h = pageHarness()
  h.find(n=>n.props?.id==='login-email').props.onChange({target:{value:'patient@example.com'}})
  h.find(n=>n.props?.id==='login-password').props.onChange({target:{value:'secret'}})
  await h.find(n=>n.type==='form').props.onSubmit({preventDefault(){}})
  assert.equal(h.find(n=>n.type==='button' && n.props.children==='Resend code in 60s').props.disabled,true)
  h.advance(61)
  assert.equal(h.find(n=>n.type==='button' && n.props.children==='Resend code').props.disabled,false)
  h.advance(240)
  assert.equal(h.find(n=>n.type==='button' && n.props.type==='submit').props.disabled,true)
  await h.find(n=>n.type==='button' && n.props.children==='Resend code').props.onClick()
  assert.ok(h.find(n=>n.type==='button' && n.props.children==='Resend code in 60s'))
  assert.ok(h.find(n=>n.props?.children==='A new email was requested. Use the latest code you receive.'))
  assert.equal(h.navigated.length,0)
})


test('activity extends the hour and a resumed idle tab clears the session before recording activity', () => {
  const hour = 60 * 60 * 1000
  const clock = { now: 1000 }
  const h = authHarness([], { clock, stored: [
    ['ava_user', JSON.stringify(success.user)],
    ['ava_access_token', 'access'],
    ['ava_refresh_token', 'refresh'],
    ['ava_last_activity', String(clock.now)],
  ] })

  h.advance(hour - 1000)
  h.fire('keydown')
  h.advance(1000)
  assert.equal(h.storage.get('ava_access_token'), 'access')

  // A sleeping or background tab may resume before its timer callback runs.
  clock.now += hour
  h.fire('pointerdown')
  assert.equal(h.storage.has('ava_access_token'), false)
  assert.equal(h.storage.has('ava_refresh_token'), false)
  assert.equal(h.storage.has('ava_user'), false)
  assert.deepEqual(h.revoked, [['refresh', 'access']])
})
