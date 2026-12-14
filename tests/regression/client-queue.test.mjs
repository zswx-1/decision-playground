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

const timeoutSettings = { ...initial, timeoutMs: 30000 }
const timeoutInput = (ui) => byId(ui.settings(), 'dp-timeout')
const timeoutValue = (ui) => String(timeoutInput(ui).props.value)

function blurTimeout(ui) {
  const input = timeoutInput(ui)
  input.props.onBlur({ target: { value: input.props.value } })
}

function focusTimeout(ui) {
  const input = timeoutInput(ui)
  input.props.onFocus?.({ target: { value: input.props.value } })
}

function enterTimeout(ui, value) {
  focusTimeout(ui)
  change(ui.settings, 'dp-timeout', value)
  blurTimeout(ui)
}

test('refused second timeout restores the committed first value without another write on blur', async () => {
  const first = deferred()
  const second = deferred()
  let started = 0
  const ui = setup(timeoutSettings, { queued: true, beforeMutate: () => [first.promise, second.promise][started++] })
  enterTimeout(ui, '41000')
  await nextTurn()
  enterTimeout(ui, '52000')
  first.resolve(true)
  await nextTurn()
  assert.equal(started, 2)
  assert.equal(ui.hostValue().timeoutMs, 41000)
  ui.settings() // Render the intermediate accepted snapshot before the second write settles.
  second.resolve(false)
  await nextTurn()
  const displayedAfterRefusal = timeoutValue(ui)
  focusTimeout(ui)
  blurTimeout(ui)
  await nextTurn()
  assert.deepEqual({ displayedAfterRefusal, writes: ui.mutations.map(([op]) => op.value), timeoutMs: ui.hostValue().timeoutMs },
    { displayedAfterRefusal: '41000', writes: [41000, 52000], timeoutMs: 41000 })
})

for (const accepted of [true, false]) {
  test(`an unsubmitted timeout draft survives the pending write ${accepted ? 'succeeding' : 'being refused'}`, async () => {
    const gate = deferred()
    const ui = setup(timeoutSettings, { queued: true, beforeMutate: () => gate.promise })
    enterTimeout(ui, '41000')
    await nextTurn()
    focusTimeout(ui)
    change(ui.settings, 'dp-timeout', '52000')
    gate.resolve(accepted)
    await nextTurn()
    ui.settings()
    assert.equal(ui.hostValue().timeoutMs, accepted ? 41000 : 30000)
    assert.equal(timeoutValue(ui), '52000')
    assert.equal(ui.mutations.length, 1)
    assert.doesNotMatch(text(ui.settings()), /globalSaved/)
  })
}

test('editing a draft after timeout saves hides the previous success', async () => {
  const ui = setup(timeoutSettings, { queued: true })
  enterTimeout(ui, '41000')
  await nextTurn()
  const saved = text(ui.settings())
  assert.match(saved, /globalSaved/)
  focusTimeout(ui)
  change(ui.settings, 'dp-timeout', '52000')
  await nextTurn()
  assert.equal(timeoutValue(ui), '52000')
  assert.equal(ui.hostValue().timeoutMs, 41000)
  assert.deepEqual(ui.mutations.map(([op]) => op.value), [41000])
  assert.doesNotMatch(text(ui.settings()), /globalSaved/)
})

for (const accepted of [true, false]) {
  test(`blurring the original timeout during a pending write ${accepted ? 'restores it after success' : 'does not write it after refusal'}`, async () => {
    const first = deferred()
    let started = 0
    const ui = setup(timeoutSettings, { queued: true, beforeMutate: () => {
      if (++started === 1) return first.promise
    } })
    enterTimeout(ui, '41000')
    await nextTurn()
    enterTimeout(ui, '30000')
    first.resolve(accepted)
    await nextTurn()
    assert.equal(timeoutValue(ui), '30000')
    assert.equal(ui.hostValue().timeoutMs, 30000)
    const feedback = text(ui.settings())
    assert.deepEqual({ writes: ui.mutations.map(([op]) => op.value), saved: /globalSaved/.test(feedback) },
      { writes: accepted ? [41000, 30000] : [41000], saved: accepted })
  })
}

test('typing the original timeout without blur leaves it as a draft when the pending write commits', async () => {
  const gate = deferred()
  const ui = setup(timeoutSettings, { queued: true, beforeMutate: () => gate.promise })
  enterTimeout(ui, '41000')
  await nextTurn()
  focusTimeout(ui)
  change(ui.settings, 'dp-timeout', '30000')
  gate.resolve(true)
  await nextTurn()
  assert.equal(timeoutValue(ui), '30000')
  assert.equal(ui.hostValue().timeoutMs, 41000)
  assert.deepEqual(ui.mutations.map(([op]) => op.value), [41000])
  assert.doesNotMatch(text(ui.settings()), /globalSaved/)
  blurTimeout(ui)
  await nextTurn()
  assert.equal(ui.hostValue().timeoutMs, 30000)
  assert.deepEqual(ui.mutations.map(([op]) => op.value), [41000, 30000])
})

test('timeout with an external revision conflict displays the latest Host value', async () => {
  const gate = deferred()
  const ui = setup(timeoutSettings, { queued: true, beforeMutate: () => gate.promise })
  enterTimeout(ui, '41000')
  await nextTurn()
  assert.equal(ui.mutations.length, 1)
  ui.publish({ ...timeoutSettings, timeoutMs: 63000 })
  gate.resolve(true)
  await nextTurn()
  assert.equal(timeoutValue(ui), '63000')
  assert.equal(ui.hostValue().timeoutMs, 63000)
  assert.match(text(ui.settings()), /saveRefused/)
})

test('timeout rejects nonpositive input and commits the minimum positive value', async () => {
  const ui = setup(timeoutSettings, { queued: true })
  enterTimeout(ui, '0')
  await nextTurn()
  assert.equal(timeoutValue(ui), '30000')
  assert.equal(ui.mutations.length, 0)
  enterTimeout(ui, '1')
  await nextTurn()
  assert.equal(ui.hostValue().timeoutMs, 1)
  assert.deepEqual(ui.mutations.map(([op]) => op.value), [1])
})

test('timeout rounds fractional input and accepts the largest supported integer', async () => {
  const ui = setup(timeoutSettings, { queued: true })
  enterTimeout(ui, '41000.6')
  await nextTurn()
  assert.equal(timeoutValue(ui), '41001')
  assert.equal(ui.hostValue().timeoutMs, 41001)
  enterTimeout(ui, '2147483647')
  await nextTurn()
  assert.equal(timeoutValue(ui), '2147483647')
  assert.equal(ui.hostValue().timeoutMs, 2147483647)
  assert.deepEqual(ui.mutations.map(([op]) => op.value), [41001, 2147483647])
})

test('timeout above the upper limit does not write or replace the saved value', async () => {
  const ui = setup(timeoutSettings, { queued: true })
  enterTimeout(ui, '2147483648')
  await nextTurn()
  assert.equal(ui.hostValue().timeoutMs, 30000)
  assert.equal(timeoutValue(ui), '30000')
  assert.deepEqual(ui.mutations, [])
})

test('a stored timeout above the upper limit shows the fallback until explicitly corrected', async () => {
  const ui = setup({ ...timeoutSettings, timeoutMs: 2147483648 }, { queued: true })
  assert.equal(timeoutValue(ui), '30000')
  focusTimeout(ui)
  blurTimeout(ui)
  await nextTurn()
  assert.equal(ui.hostValue().timeoutMs, 2147483648)
  assert.deepEqual(ui.mutations, [])
  assert.equal(timeoutValue(ui), '30000')

  focusTimeout(ui)
  change(ui.settings, 'dp-timeout', '41000')
  change(ui.settings, 'dp-timeout', '30000')
  blurTimeout(ui)
  await nextTurn()
  assert.equal(ui.hostValue().timeoutMs, 30000)
  assert.equal(timeoutValue(ui), '30000')
  assert.deepEqual(ui.mutations.map(([op]) => op.value), [30000])
  assert.match(text(ui.settings()), /globalSaved/)
})

for (const rejected of ['timeoutMs', 'defaultProvider']) {
  test(`a refused ${rejected} write remains visible through a successful write to the other field`, async () => {
    const first = deferred()
    const second = deferred()
    let started = 0
    const ui = setup(timeoutSettings, { queued: true, beforeMutate: () => [first.promise, second.promise][started++] })
    const writeTimeout = () => enterTimeout(ui, '41000')
    const writeProvider = () => change(ui.settings, 'dp-default-provider', 'beta')
    const [reject, accept] = rejected === 'timeoutMs' ? [writeTimeout, writeProvider] : [writeProvider, writeTimeout]
    reject()
    await nextTurn()
    accept()
    first.resolve(false)
    await nextTurn()
    assert.equal(started, 2)
    assert.match(text(ui.settings()), /saveRefused/)
    second.resolve(true)
    await nextTurn()
    assert.equal(ui.hostValue().timeoutMs, rejected === 'timeoutMs' ? 30000 : 41000)
    assert.equal(ui.hostValue().defaultProvider, rejected === 'defaultProvider' ? 'alpha' : 'beta')
    assert.match(text(ui.settings()), /saveRefused/)
    reject()
    await nextTurn()
    assert.doesNotMatch(text(ui.settings()), /saveRefused/)
    assert.match(text(ui.settings()), /globalSaved/)
    assert.equal(ui.hostValue().timeoutMs, 41000)
    assert.equal(ui.hostValue().defaultProvider, 'beta')
  })
}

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
