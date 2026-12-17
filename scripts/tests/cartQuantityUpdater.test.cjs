const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const ts = require('typescript')

const filename = path.resolve(__dirname, '../../src/services/cartQuantityUpdater.ts')
const source = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText
const compiled = new Module(filename, module)
compiled._compile(source, filename)
const { createCartQuantityUpdater, cartItemKey } = compiled.exports

const product = { id: 1, serverItemId: 10, name: 'Example product', brand: 'Example', price: 1250, quantity: 1 }
const tick = () => new Promise(resolve => setImmediate(resolve))

function setup(items = [product]) {
  let state = { items: [], pending: false }
  const requests = []
  const errors = []
  const updater = createCartQuantityUpdater({
    update: (item, quantity) => new Promise((resolve, reject) => requests.push({ item, quantity, resolve, reject })),
    onChange: (items, pending) => { state = { items, pending } },
    onError: (item, error) => errors.push({ item, error }),
  })
  updater.replaceItems(items)
  return { updater, requests, errors, get state() { return state } }
}

test('quantity, line price and subtotal change before the save finishes', async () => {
  const cart = setup()
  cart.updater.change(product, 1)
  assert.equal(cart.state.items[0].quantity, 2)
  assert.equal(cart.state.items.reduce((sum, item) => sum + item.price * item.quantity, 0), 2500)
  assert.equal(cart.state.pending, true)
  cart.requests[0].resolve({ data: [{ ...product, quantity: 2 }] })
  await tick()
  assert.equal(cart.state.pending, false)
  assert.equal(cart.state.items[0].quantity, 2)
})

test('rapid clicks accumulate and coalesce without being overwritten by an earlier response', async () => {
  const cart = setup()
  cart.updater.change(product, 1)
  cart.updater.change(product, 1)
  cart.updater.change(product, 1)
  cart.updater.change(product, 1)
  assert.equal(cart.state.items[0].quantity, 5)
  assert.equal(cart.requests.length, 1)
  cart.requests[0].resolve({ data: [{ ...product, quantity: 2 }] })
  await tick()
  assert.equal(cart.state.items[0].quantity, 5)
  assert.equal(cart.requests.length, 2)
  assert.equal(cart.requests[1].quantity, 5)
  cart.requests[1].resolve({ data: [{ ...product, quantity: 5 }] })
  await tick()
  assert.equal(cart.state.pending, false)
  assert.equal(cart.state.items[0].quantity, 5)
})

test('mixed plus and minus clicks save the final quantity and stay above zero', async () => {
  const cart = setup()
  cart.updater.change(product, -1)
  assert.equal(cart.requests.length, 0)
  cart.updater.change(product, 1)
  cart.updater.change(product, 1)
  cart.updater.change(product, -1)
  cart.updater.change(product, -1)
  cart.updater.change(product, -1)
  assert.equal(cart.state.items[0].quantity, 1)
  cart.requests[0].resolve({ data: [{ ...product, quantity: 2 }] })
  await tick()
  assert.equal(cart.requests[1].quantity, 1)
  cart.requests[1].resolve({ data: [product] })
  await tick()
  assert.equal(cart.state.items[0].quantity, 1)
  assert.equal(cart.state.pending, false)
})

test('a rejected update restores the last confirmed quantity and exposes the error', async () => {
  const cart = setup()
  cart.updater.change(product, 1)
  cart.updater.change(product, 1)
  cart.requests[0].resolve({ data: [{ ...product, quantity: 2 }] })
  await tick()
  const error = new Error('Only 2 units available.')
  cart.requests[1].reject(error)
  await tick()
  assert.equal(cart.state.items[0].quantity, 2)
  assert.equal(cart.state.pending, false)
  assert.equal(cart.errors[0].error, error)
})

test('a failed earlier request still saves a newer quantity', async () => {
  const cart = setup()
  cart.updater.change(product, 1)
  cart.updater.change(product, 1)
  cart.requests[0].reject(new Error('Temporary connection failure'))
  await tick()
  assert.equal(cart.requests[1].quantity, 3)
  assert.equal(cart.state.items[0].quantity, 3)
  cart.requests[1].resolve({ data: [{ ...product, quantity: 3 }] })
  await tick()
  assert.equal(cart.state.pending, false)
  assert.equal(cart.errors.length, 0)
})

test('out-of-order responses for different lines preserve both confirmed changes', async () => {
  const second = { ...product, id: 2, serverItemId: 20, price: 500 }
  const cart = setup([product, second])
  cart.updater.change(product, 1)
  cart.updater.change(second, 1)
  cart.requests[1].resolve({ data: [product, { ...second, quantity: 2 }] })
  await tick()
  cart.requests[0].resolve({ data: [{ ...product, quantity: 2 }, second] })
  await tick()
  assert.deepEqual(cart.state.items.map(item => item.quantity), [2, 2])
  assert.equal(cart.state.pending, false)
})

test('a cart reload started before a quantity change cannot undo the change', async () => {
  const cart = setup()
  const oldRevision = cart.updater.revision
  cart.updater.change(product, 1)
  cart.updater.replaceItems([product], cart.updater.revision)
  assert.equal(cart.state.items[0].quantity, 2)
  cart.requests[0].resolve({ data: [{ ...product, quantity: 2 }] })
  await tick()
  cart.updater.replaceItems([product], oldRevision)
  assert.equal(cart.state.items[0].quantity, 2)
})

test('prescription lines for the same product stay independent', async () => {
  const direct = { ...product, serverItemId: undefined }
  const prescription = { ...direct, prescriptionId: 'RX-100' }
  const cart = setup([direct, prescription])
  assert.notEqual(cartItemKey(direct), cartItemKey(prescription))
  cart.updater.change(prescription, 1)
  assert.deepEqual(cart.state.items.map(item => item.quantity), [1, 2])
  assert.equal(cart.requests[0].item.prescriptionId, 'RX-100')
  cart.requests[0].resolve({ data: [direct, { ...prescription, quantity: 2 }] })
  await tick()
  assert.deepEqual(cart.state.items.map(item => item.quantity), [1, 2])
})
