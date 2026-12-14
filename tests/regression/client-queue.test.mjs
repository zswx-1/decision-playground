import assert from 'node:assert/strict'
import test from 'node:test'
import { setup, nextTurn, deferred, byId, button, row, click, change, text } from './client-harness.mjs'

const provider = (id, displayName, models) => ({
  id, displayName, kind: 'system-one', baseUrl: 'https://example.invalid', endpoint: '/v1/systemone',
  credentialRef: `TEST_${id.toUpperCase()}_KEY`, models: models.map((id) => ({ id, label: id }))
})
const alpha = provider('alpha', 'Alpha', ['a1', 'a2'])
const beta = provider('beta', 'Beta', ['b1'])
const initial = { providers: [alpha, beta], defaultProvider: 'alpha', defaultModels: { alpha: 'a1', beta: 'b1' } }
const success = { ok: true, value: { answers: [{ id: 'q1', type: 'noul', noul: 0.5 }] } }
const run = async () => success
const press = (render, name) => click(button(render(), name), name)

test('a refused write does not prevent its queued successor from committing', async () => {
  const gate = deferred()
  let started = 0
  const ui = setup(initial, { queued: true, beforeMutate: () => {
    if (++started === 1) return gate.promise
  } })
  const first = ui.form.mutate([{ op: 'set', path: ['defaultProvider'], value: 'beta' }])
  const second = ui.form.mutate([{ op: 'set', path: ['defaultModels'], value: { alpha: 'a2', beta: 'b1' } }])
  gate.resolve(false)
  assert.equal(await first, false)
  assert.equal(await second, true)
  assert.equal(ui.value().defaultProvider, 'alpha')
  assert.equal(ui.value().defaultModels.alpha, 'a2')
  assert.deepEqual(ui.hostValue(), ui.value())
})

test('the DSH queue can commit a write before publishing its snapshot', async () => {
  const firstGate = deferred()
  const secondGate = deferred()
  let started = 0
  const ui = setup(initial, { queued: true, beforeMutate: () => (++started === 1 ? firstGate : secondGate).promise })
  const revision = ui.form.getSnapshot().revision
  const ops = [{ op: 'set', path: ['defaultProvider'], value: 'beta' }]
  const first = ui.form.mutate(ops, revision)
  ops[0].value = 'alpha'
  const second = ui.form.mutate([{ op: 'set', path: ['defaultModels'], value: { alpha: 'a2', beta: 'b1' } }])
  firstGate.resolve(true)
  assert.equal(await first, true)
  assert.equal(ui.value().defaultProvider, 'alpha')
  assert.equal(ui.hostValue().defaultProvider, 'beta')
  secondGate.resolve(true)
  assert.equal(await second, true)
  assert.deepEqual(ui.hostValue(), ui.value())
  assert.equal(ui.value().defaultModels.alpha, 'a2')
})

function startModelMemory(ui) {
  const panel = ui.panel()
  change(panel, 'dp-run-model', 'a2')
  change(panel, 'dp-q-0-instructions', 'Test decision')
  click(byId(panel(), 'dp-run-submit'))
}

function editBeta(ui, credential = false) {
  click(button(row(ui.settings(), 'Beta'), 'edit'))
  change(ui.settings, 'dp-name', 'Beta renamed')
  if (credential) change(ui.settings, 'dp-secret', 'synthetic-key')
  press(ui.settings, 'save')
}

for (const first of ['default provider', 'model memory']) {
  test(`renaming Beta preserves a pending ${first} write`, async () => {
    const gate = deferred()
    let started = 0
    const ui = setup(initial, { queued: true, run, beforeMutate: () => {
      if (++started === 1) return gate.promise
    } })
    if (first === 'default provider') change(ui.settings, 'dp-default-provider', 'beta')
    else startModelMemory(ui)
    await nextTurn()
    assert.equal(started, 1)
    editBeta(ui)
    await nextTurn()
    assert.deepEqual(ui.value(), initial)
    gate.resolve(true)
    await nextTurn()
    assert.equal(ui.value().defaultProvider, first === 'default provider' ? 'beta' : 'alpha')
    assert.equal(ui.value().defaultModels.alpha, first === 'model memory' ? 'a2' : 'a1')
    assert.equal(ui.value().providers[1].displayName, 'Beta renamed')
    assert.deepEqual(ui.hostValue(), ui.value())
  })
}

test('Beta rename with a staged credential and Alpha model memory both succeed', async () => {
  const gate = deferred()
  const ui = setup(initial, { queued: true, run, beforeMutate: () => gate.promise })
  editBeta(ui, true)
  await nextTurn()
  assert.equal(ui.mutations.length, 1)
  startModelMemory(ui)
  await nextTurn()
  assert.deepEqual(ui.sets, [])
  gate.resolve(true)
  await nextTurn()
  assert.equal(ui.value().providers[1].displayName, 'Beta renamed')
  assert.equal(ui.value().defaultModels.alpha, 'a2')
  assert.deepEqual(ui.sets, [[beta.credentialRef, 'synthetic-key']])
  assert.doesNotMatch(text(ui.settings()), /credentialRefChanged/)
})

for (const changeTarget of ['remove', 'replace']) {
  test(`refused credential retry stops after external Beta ${changeTarget}`, async () => {
    const ui = setup(initial, { queued: true, beforeSet: () => false })
    editBeta(ui, true)
    await nextTurn()
    assert.equal(ui.sets.length, 1)
    const current = ui.value()
    const replacement = { ...beta, credentialRef: 'TEST_REPLACEMENT_KEY' }
    ui.publish({ ...current, providers: changeTarget === 'remove' ? [alpha] : [alpha, replacement] })
    press(ui.settings, 'retryCredentialSave')
    await nextTurn()
    assert.equal(ui.sets.length, 1)
    assert.match(text(ui.settings()), /credentialRefChanged/)
  })
}
