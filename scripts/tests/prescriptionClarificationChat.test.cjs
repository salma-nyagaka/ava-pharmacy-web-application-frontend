const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const root = path.resolve(__dirname, '../..')
function load(file, dependencies, globals = {}) {
  const source = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText
  const module = { exports: {} }
  vm.runInNewContext(source, {
    module, exports: module.exports, Error, ...globals,
    require(name) {
      if (name.endsWith('.css')) return {}
      if (!(name in dependencies)) throw Error(`Unexpected dependency: ${name}`)
      return dependencies[name]
    },
  })
  return module.exports
}
const conversation = load('src/utils/prescriptionConversation.ts', {})
const ownership = load('src/utils/chatMessageOwnership.ts', {})
const prescriptionFiles = load('src/utils/prescriptionFiles.ts', {})
const message = (id, senderRole, text, minute) => ({ id, senderId: senderRole === 'patient' ? 2 : 1, senderRole, senderDisplay: senderRole === 'patient' ? 'Synthetic customer' : 'Synthetic pharmacist', message: text, createdAt: `2026-11-30T07:${minute}:00Z` })
const prescription = {
  id: 'RX-SYNTHETIC', patient: 'Synthetic customer', pharmacist: 'Synthetic pharmacist', status: 'Clarification',
  submitted: '2026-11-30', audit: [], files: [], clarificationMessage: '',
  clarificationMessages: [message(2, 'patient', 'Here is the missing detail.', '42'), message(1, 'pharmacist', 'Please confirm the date.', '40')],
}

test('conversation is chronological without mutating the saved message order', () => {
  assert.deepEqual(Array.from(conversation.buildClarificationThread(prescription), entry => entry.id), [1, 2])
  assert.equal(prescription.clarificationMessages[0].id, 2)
})
test('legacy clarification text stays visible without duplicating persisted staff messages', () => {
  assert.equal(conversation.buildClarificationThread({ ...prescription, clarificationMessage: 'Legacy' }).length, 2)
  const legacy = conversation.buildClarificationThread({ ...prescription, clarificationMessage: 'Please include page two.', clarificationMessages: [] })
  assert.equal(legacy[0].message, 'Please include page two.')
})

function harness(props = {}) {
  const states = [], refs = [], changes = []
  let stateCursor = 0, refCursor = 0, nodes = []
  const jsx = (type, props) => ({ type, props })
  const { default: Component } = load('src/components/PrescriptionClarificationChat.tsx', {
    react: {
      useEffect: () => {}, useId: () => 'synthetic-composer',
      useRef: initial => { const index = refCursor++; return refs[index] ||= { current: initial } },
      useState: initial => {
        const index = stateCursor++
        if (!(index in states)) states[index] = initial
        return [states[index], value => { states[index] = typeof value === 'function' ? value(states[index]) : value }]
      },
    },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    '../utils/chatMessageOwnership': ownership,
    '../utils/prescriptionConversation': conversation,
    '../utils/prescriptionFiles': prescriptionFiles,
    '../utils/downloadAttachment': { downloadAttachment: async () => {} },
  })
  const render = () => {
    stateCursor = 0; refCursor = 0; nodes = []
    const tree = Component({ prescription, viewer: 'patient', currentUser: {id: 2, name: 'Synthetic customer'}, value: '  My response  ', onChange: value => changes.push(value), onSend: async () => {}, ...props })
    function visit(node) {
      if (!node || typeof node !== 'object') return
      if (Array.isArray(node)) return node.forEach(visit)
      nodes.push(node)
      visit(node.props?.children)
    }
    visit(tree)
  }
  render()
  return { states, changes, render, find: type => nodes.find(node => node.type === type), get nodes() { return nodes } }
}

const flush = () => new Promise(resolve => setImmediate(resolve))

test('sending trims the message, prevents duplicate submissions, and clears a successful draft', async () => {
  const sent = []
  let resolveSend
  const h = harness({ onSend: text => { sent.push(text); return new Promise(resolve => { resolveSend = resolve }) } })
  const submit = () => h.find('form').props.onSubmit({ preventDefault() {} })
  submit(); submit()
  assert.deepEqual(sent, ['My response'])
  assert.deepEqual(h.changes, [])
  resolveSend()
  await flush()
  assert.deepEqual(h.changes, [''])
})
test('send failures keep the draft and display a useful error for retry', async () => {
  const h = harness({ onSend: async () => { throw { response: { data: { detail: 'The prescription changed. Refresh and try again.' } } } } })
  h.find('form').props.onSubmit({ preventDefault() {} })
  await flush()
  assert.deepEqual(h.changes, [])
  assert.equal(h.states[1], 'The prescription changed. Refresh and try again.')
})
test('blank messages and Enter used for composition or a new line do not send', async () => {
  const sent = []
  const h = harness({ value: '  ', onSend: async text => sent.push(text) })
  h.find('form').props.onSubmit({ preventDefault() {} })
  for (const event of [{ shiftKey: true, nativeEvent: {} }, { shiftKey: false, nativeEvent: { isComposing: true } }]) {
    h.find('textarea').props.onKeyDown({ key: 'Enter', preventDefault() {}, ...event })
  }
  await flush()
  assert.deepEqual(sent, [])
})
test('Enter sends a reply while review-complete conversations remain readable', async () => {
  const sent = []
  const h = harness({ onSend: async text => sent.push(text) })
  h.find('textarea').props.onKeyDown({ key: 'Enter', shiftKey: false, nativeEvent: {}, preventDefault() {} })
  await flush()
  assert.deepEqual(sent, ['My response'])
  const review = harness({ prescription: { ...prescription, status: 'Pending' } })
  assert.equal(review.find('textarea'), undefined)
  assert.equal(review.nodes.filter(node => node.type === 'article').length, 2)
})
test('staff can start a conversation before any clarification messages exist', () => {
  const h = harness({ viewer: 'staff', value: '', prescription: { ...prescription, status: 'Pending', clarificationMessages: [] } })
  assert.ok(h.find('textarea'))
  assert.equal(h.find('button').props.disabled, true)
})

function apiHarness() {
  const requests = []
  const { prescriptionService } = load('src/services/prescriptionService.ts', {
    '../lib/apiClient': { apiClient: { patch: async (url, body) => { requests.push({ url, body }); return { data: { id: 7, reference: 'RX-7', status: 'clarification', files: [], items: [] } } } } },
    '../data/prescriptions': {}, './botProtectionService': {}, './cartService': {},
  }, { FormData, localStorage: { getItem: () => null } })
  return { prescriptionService, requests }
}

test('a reply and selected files are submitted together in one request', async () => {
  const { prescriptionService, requests } = apiHarness()
  await prescriptionService.resubmit(7, [new File(['synthetic'], 'page-two.pdf', { type: 'application/pdf' })], '  Here is page two.  ')
  assert.equal(requests.length, 1)
  assert.equal(requests[0].url, '/prescriptions/7/resubmit/')
  assert.equal(requests[0].body.get('notes'), 'Here is page two.')
  assert.equal(requests[0].body.getAll('files')[0].name, 'page-two.pdf')
})

test('admin clarification sends the actual message text and returns the saved prescription', async () => {
  const { prescriptionService, requests } = apiHarness()
  const result = await prescriptionService.adminClarification(7, '  Please confirm the date.  ')
  assert.equal(requests[0].url, '/prescriptions/7/update/')
  assert.equal(requests[0].body.pharmacist_notes, 'Please confirm the date.')
  assert.equal(requests[0].body.status, 'clarification')
  assert.equal(result.data.id, 'RX-7')
})


test('attachment-only replies enable Send and send the chosen image in the same operation', async () => {
  const sent = []
  const h = harness({ value: '', onSend: async (text, files) => sent.push({ text, files }) })
  const image = new File(['synthetic image'], 'page-two.png', { type: 'image/png' })
  h.find('input').props.onChange({ target: { files: [image], value: 'selected' } })
  h.render()
  const sendButton = h.nodes.find(node => node.type === 'button' && node.props.type === 'submit')
  assert.equal(sendButton.props.disabled, false)
  h.find('form').props.onSubmit({ preventDefault() {} })
  await flush()
  assert.equal(sent[0].text, '')
  assert.equal(sent[0].files[0].name, 'page-two.png')
  assert.equal(h.states[2].length, 0)
})

test('a failed image reply retains both its caption and selected files', async () => {
  const h = harness({ value: 'Here is page two.', onSend: async () => { throw { response: { data: { detail: 'Try again.' } } } } })
  h.find('input').props.onChange({ target: { files: [new File(['synthetic'], 'page.png', { type: 'image/png' })], value: '' } })
  h.render()
  h.find('form').props.onSubmit({ preventDefault() {} })
  await flush()
  assert.deepEqual(h.changes, [])
  assert.equal(h.states[2].length, 1)
  assert.equal(h.states[1], 'Try again.')
})

test('selected files accumulate and validation errors do not discard an earlier image', () => {
  const h = harness()
  const pick = files => { h.find('input').props.onChange({ target: { files, value: '' } }); h.render() }
  pick([new File(['one'], 'one.png', { type: 'image/png' })])
  pick([new File(['two'], 'two.png', { type: 'image/png' })])
  pick([new File(['text'], 'invalid.txt', { type: 'text/plain' })])
  assert.deepEqual(Array.from(h.states[2], file => file.name), ['one.png', 'two.png'])
  assert.match(h.states[1], /Unsupported file type/)
})

test('sent images are rendered inside their own message bubble', () => {
  const h = harness({ prescription: { ...prescription, clarificationMessages: [{ ...message(4, 'patient', 'Here is the second page.', '45'), attachments: [{ id: 9, url: '/private/page.png?token=synthetic', name: 'page.png' }] }] } })
  assert.equal(h.find('img').props.src, '/private/page.png?token=synthetic')
  assert.equal(h.find('a').props.target, '_blank')
  assert.ok(h.nodes.find(node => node.type === 'button' && node.props['aria-label'] === 'Download page.png'))
})

test('attachment download saves the returned bytes with the filename and cleans up the temporary link', async () => {
  const events = []
  const link = { click() { events.push(['click', this.href, this.download]) }, remove() { events.push(['remove']) } }
  const { downloadAttachment } = load('src/utils/downloadAttachment.ts', {}, {
    fetch: async url => { events.push(['fetch', url]); return { ok: true, blob: async () => 'file bytes' } },
    URL: { createObjectURL: bytes => { assert.equal(bytes, 'file bytes'); return 'blob:download' }, revokeObjectURL: url => events.push(['revoke', url]) },
    document: { createElement: () => link, body: { appendChild: () => events.push(['append']) } },
    window: { setTimeout: fn => fn() },
  })
  await downloadAttachment('https://media.example/page.png', 'prescription.png')
  assert.deepEqual(events, [['fetch', 'https://media.example/page.png'], ['append'], ['click', 'blob:download', 'prescription.png'], ['remove'], ['revoke', 'blob:download']])
})

test('an unavailable attachment fails instead of downloading an error response', async () => {
  const { downloadAttachment } = load('src/utils/downloadAttachment.ts', {}, {
    fetch: async () => ({ ok: false }),
  })
  await assert.rejects(downloadAttachment('/missing.pdf', 'prescription.pdf'), /could not be downloaded/)
})

test('chat ownership uses account identity and never treats another staff member as You', () => {
  const { isOwnChatMessage: own } = ownership
  assert.equal(own(4, '4'), true)
  assert.equal(own(5, 4, 'Same name', 'Same name'), false)
  assert.equal(own(null, 4, 'Staff', 'Staff'), false)
  assert.equal(own(undefined, undefined), false)
  assert.equal(own(undefined, 4, ' Staff ', 'staff'), true)
  assert.equal(own(undefined, 4, 'Other staff', 'Staff'), false)
  const h = harness({ viewer: 'staff', currentUser: { id: 1, name: 'Synthetic pharmacist' }, prescription: { ...prescription, clarificationMessages: [...prescription.clarificationMessages, { ...message(3, 'admin', 'Another colleague', '43'), senderId: 3 }] } })
  assert.deepEqual(h.nodes.filter(node => node.type === 'article').map(node => node.props['data-chat-side']), ['outgoing', 'incoming', 'incoming'])
  const customer = harness()
  assert.deepEqual(customer.nodes.filter(node => node.type === 'article').map(node => node.props['data-chat-side']), ['incoming', 'outgoing'])
})

test('pharmacist chat exposes older prescription file downloads without duplicating message attachments', () => {
  const rx = { ...prescription, files: ['/files/original%20scan.pdf', '/files/reply.png'], clarificationMessages: [{ ...message(4, 'patient', 'Updated scan', '45'), attachments: [{url:'/files/reply.png',name:'reply.png'}] }] }
  const staff = harness({viewer:'staff', currentUser:{id:1,name:'Synthetic pharmacist'}, prescription:rx})
  const buttons = staff.nodes.filter(node => node.type === 'button' && node.props['aria-label']?.startsWith('Download '))
  assert.deepEqual(buttons.map(node => node.props['aria-label']), ['Download original scan.pdf', 'Download reply.png'])
  const patient = harness({prescription:rx})
  assert.equal(patient.nodes.some(node => node.props?.className === 'rx-chat__shared-files'), false)
})
