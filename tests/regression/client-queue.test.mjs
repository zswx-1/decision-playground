import assert from 'node:assert/strict'
import test from 'node:test'
import { setup, nextTurn, deferred, byId, button, row, click, change, text, elements } from './client-harness.mjs'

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

const agentBoxes = (ui) => [...elements(byId(ui.settings(), 'dp-agent-models'))].filter((node) => node.type === 'input' && node.props.type === 'checkbox')
const saveAgent = (ui) => click(byId(ui.settings(), 'dp-agent-save'), 'dp-agent-save')

test('a queued provider edit preserves a revoked grant instead of restoring it', async () => {
  const gate = deferred()
  const authorized = { ...alpha, models: [{ ...alpha.models[0], agentEnabled: true }, alpha.models[1]] }
  const ui = setup({ ...initial, providers: [authorized, beta] }, { queued: true, beforeMutate: () => gate.promise })
  click(button(row(ui.settings(), 'Alpha'), 'edit'))
  change(ui.settings, 'dp-name', 'Stale edit')
  press(ui.settings, 'save')
  await nextTurn()
  assert.equal(ui.mutations.length, 1)
  ui.publish(initial)
  gate.resolve(true)
  await nextTurn()
  assert.deepEqual(ui.hostValue(), initial)
  press(ui.settings, 'save')
  await nextTurn()
  assert.equal(ui.mutations.length, 2)
  const saved = ui.hostValue()
  assert.equal(saved.providers[0].displayName, 'Stale edit')
  assert.equal(Object.hasOwn(saved.providers[0].models[0], 'agentEnabled'), false)
  assert.equal(Object.hasOwn(saved.providers[0].models[1], 'agentEnabled'), false)
  assert.equal(Object.hasOwn(saved, 'agentCallsEnabled'), false)
})

test('manual runs remember an unauthorized model while an existing grant is revoked', async () => {
  const pendingRun = deferred()
  const requests = []
  const authorized = { ...alpha, models: [{ ...alpha.models[0], agentEnabled: true }, alpha.models[1]] }
  const ui = setup({ ...initial, providers: [authorized, beta] }, {
    queued: true, run: (_channel, _route, request) => { requests.push(request); return pendingRun.promise }
  })
  const panel = ui.panel()
  change(panel, 'dp-run-model', 'a2')
  change(panel, 'dp-q-0-instructions', 'Ready?')
  click(byId(panel(), 'dp-run-submit'))
  assert.equal(requests.length, 1)
  assert.equal(requests[0].provider, 'alpha')
  assert.equal(requests[0].model, 'a2')
  assert.equal(Object.hasOwn(requests[0], 'agentEnabled'), false)
  const boxes = agentBoxes(ui)
  assert.deepEqual(boxes.map((node) => node.props.checked), [true, false, false])
  boxes[0].props.onChange({ target: { checked: false } })
  saveAgent(ui)
  await nextTurn()
  assert.equal(ui.mutations.length, 1)
  assert.equal(ui.value().agentCallsEnabled, true)
  assert.deepEqual(ui.value().providers, [alpha, beta])
  pendingRun.resolve(success)
  await nextTurn()
  assert.deepEqual(ui.hostValue().providers, [alpha, beta])
  assert.deepEqual(ui.hostValue().defaultModels, { alpha: 'a2', beta: 'b1' })
  assert.equal(ui.hostValue().agentCallsEnabled, true)
})

test('a queued stale Agent save cannot restore a revoked grant after a hot update', async () => {
  const gate = deferred()
  const multi = provider('multi', 'Multi', ['one', 'two'])
  const authorized = { ...multi, models: [{ ...multi.models[0], agentEnabled: true }, multi.models[1]] }
  const initialWithAuth = { providers: [authorized], defaultProvider: 'multi', defaultModels: { multi: 'one' } }
  const revoked = { providers: [{ ...multi, models: [multi.models[0], multi.models[1]] }], defaultProvider: 'multi', defaultModels: { multi: 'one' } }
  const ui = setup(initialWithAuth, { queued: true, beforeMutate: () => gate.promise })
  agentBoxes(ui)[1].props.onChange({ target: { checked: true } })
  saveAgent(ui)
  await nextTurn()
  assert.equal(ui.mutations.length, 1)
  ui.publish(revoked)
  gate.resolve(true)
  await nextTurn()
  assert.deepEqual(ui.hostValue(), revoked)
  assert.deepEqual(ui.value().providers, revoked.providers)
  assert.equal(Object.hasOwn(ui.value(), 'agentCallsEnabled'), false)
  const tree = ui.settings()
  assert.match(text(tree), /agentDraftChanged/)
  assert.equal(byId(tree, 'dp-agent-save').props.disabled, true)
  assert.deepEqual(agentBoxes(ui).map((node) => node.props.checked), [false, false])
  assert.equal(ui.mutations.length, 1)
})

for (const { outcome, renderBetween } of [
  { outcome: 'revision refusal', renderBetween: true },
  { outcome: 'exception', renderBetween: true },
  { outcome: 'revision refusal', renderBetween: false },
  { outcome: 'exception', renderBetween: false }
]) {
  test(`a catalog round trip ${renderBetween ? 'with' : 'without'} an intermediate render expires a pending Agent save after ${outcome}`, async () => {
    const gate = deferred()
    const multi = provider('multi', 'Multi', ['a', 'b'])
    const starting = { providers: [multi], defaultProvider: 'multi', agentCallsEnabled: true }
    let started = 0
    const ui = setup(starting, {
      queued: true,
      beforeMutate: async () => {
        if (++started !== 1) return true
        await gate.promise
        if (outcome === 'exception') throw new Error('Synthetic configuration failure')
        return true // The older revision still causes the Host to refuse the write.
      }
    })
    const checks = () => agentBoxes(ui).map((box) => box.props.checked)
    agentBoxes(ui)[1].props.onChange({ target: { checked: true } })
    assert.deepEqual(checks(), [false, true])
    saveAgent(ui)
    await nextTurn()
    assert.equal(started, 1)
    assert.equal(ui.mutations.length, 1)
    ui.publish({ ...starting, providers: [{ ...multi, models: multi.models.slice(0, 1) }] })
    if (renderBetween) {
      assert.equal(text(byId(ui.settings(), 'dp-agent-feedback')), 'agentDraftChanged')
      assert.deepEqual(checks(), [false])
    }
    ui.publish(structuredClone(starting))
    const restoredWhilePending = checks()
    gate.resolve()
    await nextTurn()
    assert.deepEqual(ui.hostValue(), starting)
    assert.deepEqual(checks(), [false, false])
    assert.deepEqual(restoredWhilePending, [false, false])
    assert.equal(text(byId(ui.settings(), 'dp-agent-feedback')), 'agentDraftChanged')
    assert.equal(byId(ui.settings(), 'dp-agent-save').props.disabled, true)
    assert.equal(byId(ui.settings(), 'dp-agent-cancel').props.disabled, true)
    assert.equal(byId(ui.settings(), 'dp-agent-retry-status'), undefined)
    assert.equal(ui.mutations.length, 1)

    // A fresh choice on the restored catalog still saves normally.
    agentBoxes(ui)[1].props.onChange({ target: { checked: true } })
    assert.deepEqual(checks(), [false, true])
    saveAgent(ui)
    await nextTurn()
    assert.equal(ui.mutations.length, 2)
    assert.deepEqual(ui.hostValue().providers[0].models, [multi.models[0], { ...multi.models[1], agentEnabled: true }])
    assert.equal(text(byId(ui.settings(), 'dp-agent-feedback')), 'agentSaved')
  })
}

test('a hot update before a queued Agent save starts expires the draft without writing', async () => {
  const multi = provider('multi', 'Multi', ['one', 'two'])
  const authorized = { ...multi, models: [{ ...multi.models[0], agentEnabled: true }, multi.models[1]] }
  const initialWithAuth = { providers: [authorized], defaultProvider: 'multi', defaultModels: { multi: 'one' } }
  const revoked = { providers: [{ ...multi, models: [multi.models[0], multi.models[1]] }], defaultProvider: 'multi', defaultModels: { multi: 'one' } }
  const ui = setup(initialWithAuth, { queued: true })
  agentBoxes(ui)[1].props.onChange({ target: { checked: true } })
  click(byId(ui.settings(), 'dp-agent-save'), 'dp-agent-save')
  ui.publish(revoked)
  await nextTurn()
  assert.equal(ui.mutations.length, 0)
  assert.deepEqual(ui.hostValue(), revoked)
  const tree = ui.settings()
  assert.match(text(tree), /agentDraftChanged/)
  assert.equal(byId(tree, 'dp-agent-save').props.disabled, true)
  assert.deepEqual(agentBoxes(ui).map((node) => node.props.checked), [false, false])
})

test('a committed Agent save stays displayed until the delayed authoritative snapshot arrives', async () => {
  const first = deferred()
  const second = deferred()
  let started = 0
  const initialOff = { ...initial, agentCallsEnabled: false }
  const ui = setup(initialOff, {
    queued: true,
    beforeMutate: () => (++started === 1 ? first.promise : second.promise)
  })
  byId(ui.settings(), 'dp-agent-calls-enabled').props.onChange({ target: { checked: true } })
  agentBoxes(ui)[0].props.onChange({ target: { checked: true } })
  saveAgent(ui)
  await nextTurn()
  assert.equal(started, 1)
  assert.equal(ui.mutations.length, 1)
  const follow = ui.form.mutate([{ op: 'set', path: ['defaultModels'], value: { alpha: 'a2', beta: 'b1' } }])
  assert.equal(ui.mutations.length, 2)
  first.resolve(true)
  await nextTurn()
  assert.equal(started, 2)
  // First mutation committed to the Host, but the mirror still carries the old snapshot.
  assert.equal(ui.hostValue().agentCallsEnabled, true)
  assert.equal(ui.hostValue().providers[0].models[0].agentEnabled, true)
  assert.equal(ui.value().agentCallsEnabled, false)
  assert.equal(ui.value().providers[0].models[0].agentEnabled, undefined)
  let tree = ui.settings()
  assert.equal(byId(tree, 'dp-agent-calls-enabled').props.checked, true)
  assert.equal(byId(tree, 'dp-agent-calls-enabled').props.disabled, true)
  assert.deepEqual(agentBoxes(ui).map((node) => node.props.checked), [true, false, false])
  assert.ok(agentBoxes(ui).every((node) => node.props.disabled === true))
  assert.equal(byId(tree, 'dp-agent-save').props.disabled, true)
  assert.equal(byId(tree, 'dp-agent-cancel').props.disabled, true)
  assert.match(text(tree), /agentSaved/)
  assert.doesNotMatch(text(tree), /agentDraftChanged|saveRefused/)
  assert.equal(ui.mutations.length, 2)
  second.resolve(true)
  await nextTurn()
  assert.equal(await follow, true)
  assert.deepEqual(ui.value(), ui.hostValue())
  assert.equal(ui.value().defaultModels.alpha, 'a2')
  assert.equal(ui.value().agentCallsEnabled, true)
  assert.equal(ui.value().providers[0].models[0].agentEnabled, true)
  tree = ui.settings()
  assert.equal(byId(tree, 'dp-agent-calls-enabled').props.checked, true)
  assert.equal(byId(tree, 'dp-agent-calls-enabled').props.disabled, false)
  assert.deepEqual(agentBoxes(ui).map((node) => node.props.checked), [true, false, false])
  assert.ok(agentBoxes(ui).every((node) => node.props.disabled === false))
  assert.match(text(tree), /agentSaved/)
  assert.doesNotMatch(text(tree), /agentDraftChanged|saveRefused/)
  assert.equal(byId(tree, 'dp-agent-save').props.disabled, true)
  assert.equal(byId(tree, 'dp-agent-cancel').props.disabled, true)
  assert.equal(ui.mutations.length, 2)
})

for (const stage of ['editing', 'queued']) {
  test(`consecutive catalog notifications expire an Agent draft while ${stage} before the next render`, async () => {
    const multi = provider('multi', 'Multi', ['a', 'b'])
    const starting = { providers: [multi], defaultProvider: 'multi', agentCallsEnabled: true }
    const ui = setup(starting, { queued: true })
    agentBoxes(ui)[1].props.onChange({ target: { checked: true } })
    if (stage === 'queued') saveAgent(ui)

    // Neither notification is followed by a render, UI read, or await until both are delivered.
    ui.publish({ ...starting, providers: [{ ...multi, models: [multi.models[0]] }] })
    ui.publish(structuredClone(starting))
    await nextTurn()
    const tree = ui.settings()
    assert.deepEqual({
      writes: ui.mutations.length,
      stored: ui.hostValue(),
      checks: agentBoxes(ui).map((node) => node.props.checked),
      saveDisabled: byId(tree, 'dp-agent-save').props.disabled,
      feedback: text(byId(tree, 'dp-agent-feedback'))
    }, {
      writes: 0, stored: starting, checks: [false, false], saveDisabled: true,
      feedback: 'agentDraftChanged'
    })

    agentBoxes(ui)[1].props.onChange({ target: { checked: true } })
    saveAgent(ui)
    await nextTurn()
    assert.equal(ui.mutations.length, 1)
    assert.deepEqual(ui.hostValue().providers[0].models, [multi.models[0], { ...multi.models[1], agentEnabled: true }])
    assert.equal(text(byId(ui.settings(), 'dp-agent-feedback')), 'agentSaved')
  })
}

test('consecutive timeout-only notifications preserve a queued Agent save and its snapshot echo', async () => {
  const starting = { ...initial, agentCallsEnabled: true, timeoutMs: 30000 }
  const ui = setup(starting, { queued: true })
  agentBoxes(ui)[1].props.onChange({ target: { checked: true } })
  saveAgent(ui)
  ui.publish({ ...starting, timeoutMs: 41000 })
  ui.publish({ ...starting, timeoutMs: 52000 })
  await nextTurn()

  assert.equal(ui.mutations.length, 1)
  assert.equal(ui.hostValue().timeoutMs, 52000)
  assert.deepEqual(ui.hostValue().providers[0].models, [alpha.models[0], { ...alpha.models[1], agentEnabled: true }])
  assert.deepEqual(ui.value(), ui.hostValue())
  assert.deepEqual(agentBoxes(ui).map((node) => node.props.checked), [false, true, false])
  assert.equal(text(byId(ui.settings(), 'dp-agent-feedback')), 'agentSaved')
  assert.equal(byId(ui.settings(), 'dp-agent-save').props.disabled, true)
})

test('a committed Agent projection yields to a delayed external revocation snapshot', async () => {
  const first = deferred()
  const second = deferred()
  let started = 0
  const multi = provider('multi', 'Multi', ['one'])
  const authorized = { ...multi, models: [{ ...multi.models[0], agentEnabled: true }] }
  const initialGrant = {
    providers: [authorized],
    defaultProvider: 'multi',
    defaultModels: { multi: 'one' },
    agentCallsEnabled: false
  }
  const ui = setup(initialGrant, {
    queued: true,
    beforeMutate: () => (++started === 1 ? first.promise : second.promise)
  })
  let tree = ui.settings()
  assert.equal(byId(tree, 'dp-agent-calls-enabled').props.checked, false)
  assert.equal(agentBoxes(ui)[0].props.checked, true)
  assert.equal(agentBoxes(ui)[0].props.disabled, true)
  byId(tree, 'dp-agent-calls-enabled').props.onChange({ target: { checked: true } })
  saveAgent(ui)
  await nextTurn()
  assert.equal(started, 1)
  assert.equal(ui.mutations.length, 1)
  const follow = ui.form.mutate([{ op: 'set', path: ['agentCallsEnabled'], value: false }])
  assert.equal(ui.mutations.length, 2)
  first.resolve(true)
  await nextTurn()
  assert.equal(started, 2)
  // The old mirror still has agentCallsEnabled false while the first write committed true.
  assert.equal(ui.hostValue().agentCallsEnabled, true)
  assert.equal(ui.value().agentCallsEnabled, false)
  tree = ui.settings()
  assert.equal(byId(tree, 'dp-agent-calls-enabled').props.checked, true)
  assert.equal(byId(tree, 'dp-agent-calls-enabled').props.disabled, true)
  assert.equal(agentBoxes(ui)[0].props.checked, true)
  assert.equal(agentBoxes(ui)[0].props.disabled, true)
  assert.equal(byId(tree, 'dp-agent-save').props.disabled, true)
  assert.equal(byId(tree, 'dp-agent-cancel').props.disabled, true)
  assert.match(text(tree), /agentSaved/)
  assert.doesNotMatch(text(tree), /agentDraftChanged|saveRefused/)
  second.resolve(true)
  await nextTurn()
  assert.equal(await follow, true)
  // The authoritative snapshot returns to the exact old grant fingerprint; it must win anyway.
  assert.deepEqual(ui.hostValue(), initialGrant)
  assert.deepEqual(ui.value(), initialGrant)
  tree = ui.settings()
  assert.equal(byId(tree, 'dp-agent-calls-enabled').props.checked, false)
  assert.equal(agentBoxes(ui)[0].props.checked, true)
  assert.equal(agentBoxes(ui)[0].props.disabled, true)
  assert.match(text(tree), /agentSaved/)
  assert.doesNotMatch(text(tree), /agentDraftChanged|saveRefused/)
  assert.equal(byId(tree, 'dp-agent-save').props.disabled, true)
  assert.equal(byId(tree, 'dp-agent-cancel').props.disabled, true)
  assert.equal(ui.mutations.length, 2)
})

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

test('a model recreated while provider configuration is pending does not inherit the submitted row grant', async () => {
  const gate = deferred()
  let writes = 0
  const ui = setup({ ...initial, agentCallsEnabled: true }, {
    queued: true, beforeMutate: () => ++writes === 1 ? gate.promise : true, beforeSet: () => false
  })
  click(button(row(ui.settings(), 'Alpha'), 'edit'))
  const control = (label) => [...elements(ui.settings())].find((node) => node.props['aria-label'] === label)
  press(ui.settings, 'addModel')
  control('modelId 3').props.onChange({ target: { value: 'a3' } })
  change(ui.settings, 'dp-secret', 'synthetic-key')
  press(ui.settings, 'save')
  await nextTurn()
  assert.equal(writes, 1)
  assert.deepEqual(ui.hostValue().providers[0].models.map(({ id }) => id), ['a1', 'a2'])
  click(control('removeModel 3'))
  press(ui.settings, 'addModel')
  control('modelId 3').props.onChange({ target: { value: 'a3' } })
  gate.resolve(true)
  await nextTurn()
  assert.ok(byId(ui.settings(), 'dp-retry-credential-save'))
  assert.deepEqual(ui.hostValue().providers[0].models.map(({ id }) => id), ['a1', 'a2', 'a3'])
  agentBoxes(ui)[2].props.onChange({ target: { checked: true } })
  saveAgent(ui)
  await nextTurn()
  assert.equal(ui.hostValue().providers[0].models[2].agentEnabled, true)
  change(ui.settings, 'dp-secret', '')
  press(ui.settings, 'save')
  await nextTurn()
  assert.equal(writes, 3)
  assert.deepEqual(ui.hostValue().providers[0].models[2], { id: 'a3', label: 'a3' })
  assert.equal(agentBoxes(ui)[2].props.checked, false)
})

test('the panel uses each effective provider’s remembered model even when catalogs share the previous selection', async () => {
  const a = provider('alpha', 'Alpha', ['shared', 'a'])
  const b = provider('beta', 'Beta', ['shared', 'b'])
  const memory = { alpha: 'a', beta: 'b' }
  const requests = []
  const ui = setup({ providers: [a, b], defaultProvider: a.id, defaultModels: memory }, {
    queued: true, run: async (_channel, _route, request) => { requests.push(request); return success }
  })
  const panel = ui.panel()
  const selection = () => ['dp-run-provider', 'dp-run-model'].map((id) => byId(panel(), id).props.value)
  assert.deepEqual(selection(), ['alpha', 'a'])
  change(panel, 'dp-run-model', 'shared')
  assert.deepEqual(selection(), ['alpha', 'shared'])
  change(ui.settings, 'dp-default-provider', 'beta')
  await nextTurn()
  assert.deepEqual(selection(), ['beta', 'b'])
  change(panel, 'dp-q-0-instructions', 'Ready?')
  click(byId(panel(), 'dp-run-submit'))
  await nextTurn()
  assert.deepEqual(requests.map(({ provider, model }) => [provider, model]), [['beta', 'b']])
  assert.deepEqual(ui.hostValue().defaultModels, memory)
  change(panel, 'dp-run-provider', 'alpha')
  assert.deepEqual(selection(), ['alpha', 'a'])
  change(panel, 'dp-run-model', 'shared')
  click(byId(panel(), 'dp-run-submit'))
  await nextTurn()
  assert.deepEqual(requests.map(({ provider, model }) => [provider, model]), [['beta', 'b'], ['alpha', 'shared']])
  assert.deepEqual(ui.hostValue().defaultModels, { alpha: 'shared', beta: 'b' })
})

for (const outcome of ['resolve after cancel', 'reject on cancel', 'complete normally']) {
  test(`two panels share successful model ordering when the newer run will ${outcome}`, async () => {
    const timeoutGate = deferred()
    const olderResponse = deferred()
    const newerResponse = Promise.withResolvers()
    const multi = provider('multi', 'Multi', ['a', 'b', 'c'])
    const starting = { providers: [multi], defaultProvider: 'multi', defaultModels: { multi: 'a' }, timeoutMs: 30000 }
    const calls = []
    const ui = setup(starting, {
      queued: true,
      beforeMutate: ([op]) => op.path[0] === 'timeoutMs' ? timeoutGate.promise : true,
      run: (_channel, _route, { model }, signal) => {
        calls.push({ model, signal })
        if (model === 'b') return olderResponse.promise
        if (outcome === 'reject on cancel') {
          signal.addEventListener('abort', () => newerResponse.reject(new Error('Synthetic abort')), { once: true })
        }
        return newerResponse.promise
      }
    })
    enterTimeout(ui, '41000')
    await nextTurn()
    const older = ui.panel()
    const newer = ui.panel()
    function start(panel, model) {
      change(panel, 'dp-run-model', model)
      change(panel, 'dp-q-0-instructions', 'Ready?')
      click(byId(panel(), 'dp-run-submit'))
    }
    start(older, 'b')
    start(newer, 'c')
    const cancelled = outcome !== 'complete normally'
    if (cancelled) click(byId(newer(), 'dp-run-submit'))
    assert.deepEqual(calls.map(({ model, signal }) => [model, signal.aborted]), [['b', false], ['c', cancelled]])

    // Hold the queue until both runs settle, so a spurious newer success can suppress the older write.
    olderResponse.resolve(success)
    if (outcome !== 'reject on cancel') newerResponse.resolve(success)
    await nextTurn()
    assert.deepEqual(ui.mutations.map(([op]) => op.path[0]), ['timeoutMs'])
    assert.equal(ui.hostValue().defaultModels.multi, 'a')
    timeoutGate.resolve(true)
    await nextTurn()

    const result = (panel) => [...elements(panel())].find(({ props }) => Object.hasOwn(props, 'run') && Object.hasOwn(props, 'running')).props
    const olderResult = result(older)
    const newerResult = result(newer)
    const remembered = ui.mutations.filter(([op]) => op.path[0] === 'defaultModels').map(([op]) => op.value.multi)
    const expectedModel = cancelled ? 'b' : 'c'
    assert.deepEqual({
      olderAnswer: olderResult.run.value,
      newerAnswer: newerResult.run.value,
      newerError: newerResult.run.error?.code,
      running: [olderResult.running, newerResult.running],
      remembered,
      stored: ui.hostValue().defaultModels.multi
    }, {
      olderAnswer: success.value,
      newerAnswer: cancelled ? undefined : success.value,
      newerError: cancelled ? 'cancelled' : undefined,
      running: [false, false],
      remembered: [expectedModel],
      stored: expectedModel
    })
  })
}
