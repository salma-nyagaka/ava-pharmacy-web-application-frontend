const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')

const root = path.resolve(__dirname, '../..')
function load(file, dependencies = {}, globals = {}) {
  const source = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText
  const module = { exports: {} }
  vm.runInNewContext(source, {
    module, exports: module.exports, ...globals,
    require(name) {
      if (!(name in dependencies)) throw new Error(`Unexpected dependency: ${name}`)
      return dependencies[name]
    },
  })
  return module.exports
}

const { mergePrescriptionFiles } = load('src/utils/prescriptionFiles.ts')
const pdf = (name, lastModified = 100) => new File(['%PDF-1.4 synthetic'], name, { type: 'application/pdf', lastModified })

test('multiple files accumulate across file picker selections', () => {
  const first = pdf('page-1.pdf'), second = pdf('page-2.pdf'), third = pdf('page-3.pdf')
  const selected = mergePrescriptionFiles([], [first, second])
  assert.deepEqual(Array.from(mergePrescriptionFiles(selected, [third])), [first, second, third])
  assert.deepEqual(Array.from(selected), [first, second])
})

test('reselecting a file does not duplicate it, while different files with the same name are retained', () => {
  const first = pdf('prescription.pdf', 100), second = pdf('prescription.pdf', 200)
  const selected = mergePrescriptionFiles([first], [pdf('prescription.pdf', 100), second])
  assert.deepEqual(Array.from(selected), [first, second])
})

test('five documents are allowed and a sixth leaves the current selection intact', () => {
  const five = Array.from({ length: 5 }, (_, i) => pdf(`page-${i}.pdf`))
  assert.equal(mergePrescriptionFiles([], five).length, 5)
  assert.throws(() => mergePrescriptionFiles(five, [pdf('sixth.pdf')]), /up to 5 files/)
  assert.equal(five.length, 5)
})

test('editing counts existing uploads toward the five document limit', () => {
  const selected = mergePrescriptionFiles([], [pdf('new-1.pdf'), pdf('new-2.pdf')], 3)
  assert.equal(selected.length, 2)
  assert.throws(() => mergePrescriptionFiles(selected, [pdf('new-3.pdf')], 3), /including existing uploads/)
})

test('an unsupported or oversized incoming file rejects the batch without losing earlier documents', () => {
  const current = [pdf('earlier.pdf')]
  const invalid = new File(['text'], 'notes.txt', { type: 'text/plain' })
  const oversized = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'large.pdf', { type: 'application/pdf' })
  assert.throws(() => mergePrescriptionFiles(current, [pdf('valid.pdf'), invalid]), /Unsupported file type/)
  assert.throws(() => mergePrescriptionFiles(current, [oversized]), /5 MB or smaller/)
  assert.equal(current.length, 1)
  assert.equal(current[0].name, 'earlier.pdf')
})

function serviceHarness({ failure } = {}) {
  const storage = new Map()
  const localStorage = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
  }
  const records = load('src/data/prescriptions.ts', {}, { window: { localStorage } })
  const requests = []
  const { prescriptionService } = load('src/services/prescriptionService.ts', {
    '../lib/apiClient': { apiClient: { post: async (url, body) => {
      requests.push({ url, body })
      if (failure) throw failure
      return { data: {
        id: 101, reference: 'RX-MULTI', patient_name: 'Synthetic patient', doctor_name: 'Synthetic doctor',
        status: 'pending', files: [{ file: '/synthetic/page-1.pdf' }, { file: '/synthetic/page-2.pdf' }],
        items: [
          { id: 1, name: 'First medicine', product_id: 11, variant_id: 101, quantity: 1 },
          { id: 2, name: 'Second medicine', product_id: 12, variant_id: 102, quantity: 1 },
        ],
      } }
    } } },
    '../data/prescriptions': records,
    './botProtectionService': { appendBotPayload: () => {} },
    './cartService': { cartService: {} },
  }, { FormData, localStorage })
  return { prescriptionService, requests }
}

const requestedItems = [
  { name: 'First medicine', productId: 11, variantId: 101 },
  { name: 'Second medicine', productId: 12, variantId: 102 },
]
const upload = () => ({
  patient: 'Synthetic patient', doctor: 'Synthetic doctor',
  requestedItems, files: [pdf('page-1.pdf'), pdf('page-2.pdf')],
})

test('one upload sends every selected medicine and document to the API', async () => {
  const { prescriptionService, requests } = serviceHarness()
  const response = await prescriptionService.upload(upload())
  assert.equal(requests.length, 1)
  assert.equal(requests[0].url, '/prescriptions/upload/')
  const form = requests[0].body
  assert.deepEqual(form.getAll('files').map(file => file.name), ['page-1.pdf', 'page-2.pdf'])
  const items = JSON.parse(form.get('items_json'))
  assert.deepEqual(items.map(item => [item.name, item.product_id, item.variant_id, item.quantity]), [
    ['First medicine', 11, 101, 1], ['Second medicine', 12, 102, 1],
  ])
  assert.deepEqual(Array.from(response.data[0].items, item => item.variantId), [101, 102])
  assert.equal(response.data[0].files.length, 2)
})

test('local fallback retains all selected medicines and documents', async () => {
  const { prescriptionService } = serviceHarness({ failure: { response: { status: 503 } } })
  const response = await prescriptionService.upload(upload())
  assert.deepEqual(Array.from(response.data[0].items, item => item.variantId), [101, 102])
  assert.deepEqual(Array.from(response.data[0].files), ['page-1.pdf', 'page-2.pdf'])
})
