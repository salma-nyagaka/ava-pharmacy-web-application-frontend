const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')

const source = ts.transpileModule(fs.readFileSync(path.resolve(__dirname, '../../src/services/labPartnerDashboardService.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText

function service(payload, status = 200) {
  const module = { exports: {} }
  vm.runInNewContext(source, {
    module, exports: module.exports,
    window: { localStorage: { getItem: () => null } },
    require: name => name.includes('apiFetch')
      ? { apiFetch: async () => new Response(JSON.stringify(payload), { status }) }
      : { apiClient: { defaults: { baseURL: 'http://localhost:8000/api/v1' } } },
  })
  return module.exports.labPartnerDashboardService
}

const dashboard = {
  partner: { id: 6, name: 'Synthetic Partner', reference: 'LP-QA', technicians: [] },
  facilities: [{ id: 5, name: 'Synthetic Lab', reference: 'LAB-QA', status: 'pending' }],
  stats: { facilities_total: 1, facilities_verified: 0 },
}

test('wrapped dashboard retains partner identity and pending laboratories', async () => {
  const result = await service({ success: true, data: dashboard }).getDashboard()
  assert.equal(result.partner.id, 6)
  assert.equal(result.partner.name, 'Synthetic Partner')
  assert.equal(result.facilities.length, 1)
  assert.equal(result.facilities[0].id, 5)
  assert.equal(result.facilities[0].status, 'pending')
  assert.equal(result.stats.facilitiesTotal, 1)
})

test('raw responses remain supported', async () => {
  assert.equal((await service(dashboard).getDashboard()).facilities[0].name, 'Synthetic Lab')
})

test('registration returns the saved ID used for document upload and opening the workspace', async () => {
  const result = await service({ success: true, data: { id: 5, name: 'Synthetic Lab' } }).addFacility({ name: 'Synthetic Lab' })
  assert.equal(result.id, 5)
})

test('missing partner data produces an error instead of an empty successful dashboard', async () => {
  await assert.rejects(service({ success: true, data: {} }).getDashboard(), /incomplete/)
})

test('standardized validation errors preserve the message and field errors', async () => {
  await assert.rejects(service({ success: false, error: { message: 'Correct the form.', details: { errors: { name: ['Required.'] } } } }, 400).addFacility({}), error => {
    assert.equal(error.message, 'Correct the form.')
    assert.equal(error.fieldErrors.name, 'Required.')
    return true
  })
})
