import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { setup, nextTurn, deferred, byId, button, row, click, change, text, elements } from './client-harness.mjs'
import { readAgentModelCatalog, validateProviderList } from '../../index.js'

const provider = (id, displayName, ...models) => ({
  id, displayName, kind: 'system-one', baseUrl: 'https://example.invalid', endpoint: '/v1/systemone',
  credentialRef: `TEST_${id.toUpperCase()}_KEY`, models: models.map((id) => ({ id, label: id }))
})
const alpha = provider('alpha', 'Alpha', 'old')
const beta = provider('beta', 'Beta', 'new')
const config = (providers, defaultProvider = providers[0]?.id ?? '', defaultModels = {}) => ({ providers, defaultProvider, defaultModels })
const press = (render, label) => click(button(render(), label), label)
const pressId = (render, id) => click(byId(render(), id), id)
const edit = (render, name) => click(button(row(render(), name), 'edit'), `Edit ${name}`)
const field = (render, id) => byId(render(), id)?.props.value

const modelField = (render, key) => [...elements(render())].find((node) => node.props['aria-label'] === `${key} 1`)
const agentTree = (render) => byId(render(), 'dp-agent-access')
const agentSwitch = (render) => byId(render(), 'dp-agent-calls-enabled')
const agentFieldset = (render) => byId(render(), 'dp-agent-models')
const agentSaveButton = (render) => byId(render(), 'dp-agent-save')
const agentCancelButton = (render) => byId(render(), 'dp-agent-cancel')
const resultProps = (render) => [...elements(render())].find((node) => Object.hasOwn(node.props, 'run') && Object.hasOwn(node.props, 'running'))?.props

test('the narrow decision-panel layout queries its named panel container', () => {
  const source = readFileSync(new URL('../../client.js', import.meta.url), 'utf8')
  const panel = source.slice(source.indexOf('/* ---- M4: right-sidebar decision panel'))
  assert.match(panel, /\.dp-play \{ container-type: inline-size; container-name: dp-play;/)
  assert.match(panel, /@container dp-play \(max-width: 520px\) \{\s*\.dp-opt-row/)
  assert.doesNotMatch(panel, /@media \(max-width: 520px\)/)
})

test('package, lockfile, and public current-version copy agree on the accepted 1.6.2 release', () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
  const pkg = JSON.parse(read('../../package.json'))
  const lock = JSON.parse(read('../../package-lock.json'))
  assert.equal(pkg.version, '1.6.2')
  assert.equal(pkg.engines.dsh, '0.3.0-rc.5 || 0.4.0-rc.1 || 0.4.0-rc.2')
  assert.equal(lock.version, pkg.version)
  assert.equal(lock.packages[''].version, pkg.version)
  assert.match(read('../../README.md'), /从 1\.6\.1 升级到 1\.6\.2/)
  assert.match(read('../../README.md'), /从 1\.5\.1 升级到 1\.6\.1/)
  const detail = read('../../docs/DETAIL.md')
  assert.match(detail, /\| M5 \| 独立授权区、逐模型授权、工具目录与显式选模 \| 1\.6\.1 \|/)
  assert.match(detail, /1\.6\.0 起 Agent 工具入口/)
  assert.match(detail, /从 1\.6\.1 升级到 1\.6\.2/)
  assert.match(detail, /从 1\.5\.1 升级到 1\.6\.1/)
})

test('state, model deletion, save, read, and validation feedback expose accessible semantics', async () => {
  const ui = setup(config([alpha, beta]))
  edit(ui.settings, 'Alpha')
  const remove = [...elements(ui.settings())].find((node) => node.type === 'button' && text(node) === '🗑')
  assert.equal(remove.props['aria-label'], 'removeModel 1')
  change(ui.settings, 'dp-name', 'Alpha updated')
  press(ui.settings, 'save')
  await nextTurn()
  const saved = [...elements(ui.settings())].find((node) => node.props.className === 'dp-ok' && text(node) === 'globalSaved')
  assert.equal(saved.props.role, 'status')

  const panel = ui.panel()
  const stateLabel = [...elements(panel())].find((node) => node.type === 'label' && node.props.htmlFor === 'dp-run-state')
  assert.equal(text(stateLabel), 'stateLabel')
  pressId(panel, 'dp-run-submit')
  const validation = [...elements(panel())].find((node) => node.props.className === 'dp-error' && text(node) === 'missingInstructions')
  assert.equal(validation.props.role, 'alert')

  const readFailure = setup(config([alpha]), { beforeDescribe: () => false })
  await nextTurn()
  const readError = [...elements(readFailure.settings())].find((node) => node.props.className === 'dp-error' && text(node) === 'credChecksFailed')
  assert.equal(readError.props.role, 'alert')
})
const agentBoxes = (render) => [...elements(agentFieldset(render))].filter((node) => node.type === 'input' && node.props.type === 'checkbox')
const setAgentSwitch = (render, checked) => {
  const node = agentSwitch(render)
  assert.ok(node && !node.props.disabled, 'Agent switch must be enabled')
  node.props.onChange({ target: { checked } })
}
const setAgentCheck = (render, index, checked) => {
  const node = agentBoxes(render)[index]
  assert.ok(node && !node.props.disabled, `Agent checkbox ${index} must be enabled`)
  node.props.onChange({ target: { checked } })
}
const saveAgent = (render) => click(agentSaveButton(render), 'dp-agent-save')
const cancelAgent = (render) => click(agentCancelButton(render), 'dp-agent-cancel')

test('a legacy duplicate catalog allows pure revocation from the Agent section without normalizing rows', async () => {
  const models = [
    { id: 'x', label: ' X ' },
    { id: ' x ', label: 'Alias', agentEnabled: false },
    { id: ' y ', label: ' Y ', agentEnabled: true }
  ]
  const initial = config([{ ...alpha, models }], alpha.id, { alpha: ' y ' })
  const ui = setup(initial, { queued: true })
  assert.equal(agentSwitch(ui.settings).props.checked, true)
  const boxes = agentBoxes(ui.settings)
  assert.equal(boxes.length, 3)
  assert.deepEqual(boxes.map((node) => node.props.checked), [false, false, true])
  assert.deepEqual(boxes.map((node) => node.props.disabled), [true, true, false])
  assert.equal(boxes[0].props['aria-description'], 'agentConflictHint')
  // A revocation is accepted; trying to enable a duplicate is ignored and locked.
  boxes[2].props.onChange({ target: { checked: false } })
  boxes[0].props.onChange({ target: { checked: true } })
  assert.equal(agentBoxes(ui.settings)[0].props.checked, false)
  saveAgent(ui.settings)
  await nextTurn()
  assert.equal(ui.mutations.length, 1)
  const expectedProviders = [{ ...alpha, models: [...models.slice(0, 2), { id: ' y ', label: ' Y ' }] }]
  assert.deepEqual(ui.mutations[0], [
    { op: 'set', path: ['providers'], value: expectedProviders },
    { op: 'set', path: ['agentCallsEnabled'], value: true }
  ])
  assert.deepEqual(ui.hostValue(), { ...initial, providers: expectedProviders, agentCallsEnabled: true })
  assert.match(text(ui.settings()), /agentSaved/)
  assert.doesNotMatch(text(ui.settings()), /providerDraftUnsaved/)
  // The legacy duplicate catalog remains visible in the provider editor.
  edit(ui.settings, 'Alpha')
  assert.match(text(ui.settings()), /duplicateModelId/)
  assert.ok(![...elements(ui.settings())].some((node) => node.props.className === 'dp-model-agent'))
})

test('duplicate model IDs cannot be newly enabled while an existing duplicate grant can be revoked', async () => {
  const models = [
    { id: 'x', label: 'X', agentEnabled: true },
    { id: 'x', label: 'X alias' },
    { id: 'y', label: 'Y' }
  ]
  const initial = config([{ ...alpha, models }], alpha.id)
  const ui = setup(initial)
  assert.equal(agentSwitch(ui.settings).props.checked, true)
  let boxes = agentBoxes(ui.settings)
  assert.equal(boxes.length, 3)
  assert.deepEqual(boxes.map((node) => node.props.checked), [true, false, false])
  assert.deepEqual(boxes.map((node) => node.props.disabled), [false, true, false])
  assert.equal(boxes[0].props['aria-description'], 'agentConflictHint')
  boxes[1].props.onChange({ target: { checked: true } })
  boxes = agentBoxes(ui.settings)
  assert.equal(boxes[1].props.checked, false)
  assert.equal(agentSaveButton(ui.settings).props.disabled, true)
  setAgentCheck(ui.settings, 0, false)
  saveAgent(ui.settings)
  await nextTurn()
  assert.equal(ui.mutations.length, 1)
  const expected = [{ ...alpha, models: [{ id: 'x', label: 'X' }, { id: 'x', label: 'X alias' }, { id: 'y', label: 'Y' }] }]
  assert.deepEqual(ui.hostValue(), { ...initial, providers: expected, agentCallsEnabled: true })
  assert.deepEqual(ui.mutations[0], [
    { op: 'set', path: ['providers'], value: expected },
    { op: 'set', path: ['agentCallsEnabled'], value: true }
  ])
  boxes = agentBoxes(ui.settings)
  assert.equal(boxes[0].props.checked, false)
  assert.equal(boxes[0].props.disabled, true)
})

test('saved model grants are opt-in, persist on save, survive label edits and clear on ID changes', async () => {
  const ui = setup(config([alpha]))
  let tree = ui.settings()
  assert.equal(agentSwitch(ui.settings).props.checked, false)
  assert.ok(agentBoxes(ui.settings).every((node) => node.props.checked === false && node.props.disabled === true))
  assert.equal(agentSaveButton(ui.settings).props.disabled, true)
  setAgentSwitch(ui.settings, true)
  tree = ui.settings()
  assert.equal(agentSwitch(ui.settings).props.checked, true)
  assert.ok(agentBoxes(ui.settings).every((node) => node.props.disabled === false))
  setAgentCheck(ui.settings, 0, true)
  saveAgent(ui.settings)
  await nextTurn()
  assert.equal(ui.hostValue().agentCallsEnabled, true)
  assert.deepEqual(ui.hostValue().providers[0].models, [{ id: 'old', label: 'old', agentEnabled: true }])
  assert.match(text(ui.settings()), /agentSaved/)
  // The provider editor has no inline authorization checkbox; its ID hint stays.
  edit(ui.settings, 'Alpha')
  assert.equal(modelField(ui.settings, 'modelId').props.type, 'text')
  assert.equal(modelField(ui.settings, 'modelId').props['aria-description'], 'agentGrantReset')
  assert.equal([...elements(ui.settings())].filter((node) => node.type === 'input' && node.props.type === 'checkbox').length, 2)
  modelField(ui.settings, 'modelName').props.onChange({ target: { value: 'renamed label' } })
  press(ui.settings, 'save')
  await nextTurn()
  assert.deepEqual(ui.value().providers[0].models, [{ id: 'old', label: 'renamed label', agentEnabled: true }])
  assert.equal(agentSwitch(ui.settings).props.checked, true)
  assert.equal(agentBoxes(ui.settings)[0].props.checked, true)
  // Changing the model ID clears its grant in the saved configuration.
  edit(ui.settings, 'Alpha')
  modelField(ui.settings, 'modelId').props.onChange({ target: { value: 'renamed-id' } })
  press(ui.settings, 'save')
  await nextTurn()
  assert.deepEqual(ui.value().providers[0].models, [{ id: 'renamed-id', label: 'renamed label' }])
  assert.equal(ui.value().agentCallsEnabled, true)
  tree = ui.settings()
  assert.match(agentBoxes(ui.settings)[0].props['aria-label'], /renamed-id/)
  assert.equal(agentBoxes(ui.settings)[0].props.checked, false)
})

test('cancel discards independent grant edits and recreating the same model requires fresh authorization', async () => {
  const authorized = { ...alpha, models: [{ ...alpha.models[0], agentEnabled: true }] }
  const ui = setup({ ...config([authorized]), agentCallsEnabled: true })
  assert.equal(agentSwitch(ui.settings).props.checked, true)
  assert.equal(agentBoxes(ui.settings)[0].props.checked, true)
  setAgentCheck(ui.settings, 0, false)
  setAgentSwitch(ui.settings, false)
  assert.equal(agentBoxes(ui.settings)[0].props.checked, false)
  assert.equal(agentSwitch(ui.settings).props.checked, false)
  cancelAgent(ui.settings)
  assert.equal(ui.mutations.length, 0)
  assert.equal(agentSwitch(ui.settings).props.checked, true)
  assert.equal(agentBoxes(ui.settings)[0].props.checked, true)
  setAgentSwitch(ui.settings, false)
  cancelAgent(ui.settings)
  assert.equal(ui.mutations.length, 0)
  assert.equal(agentSwitch(ui.settings).props.checked, true)
  edit(ui.settings, 'Alpha')
  click([...elements(ui.settings())].find((node) => node.props.title === 'removeModel'))
  press(ui.settings, 'addModel')
  modelField(ui.settings, 'modelId').props.onChange({ target: { value: 'old' } })
  // The independent section still reflects the saved model until the editor commits.
  assert.equal(agentBoxes(ui.settings)[0].props.checked, true)
  press(ui.settings, 'save')
  await nextTurn()
  assert.deepEqual(ui.value().providers[0].models, alpha.models)
  assert.equal(ui.value().agentCallsEnabled, true)
  assert.equal(agentBoxes(ui.settings)[0].props.checked, false)
  assert.equal(agentSwitch(ui.settings).props.checked, true)
})

test('a refused Agent save shows pending and effective access before retry commits the visible draft', async () => {
  let attempts = 0
  const ui = setup(config([alpha]), { beforeMutate: () => ++attempts > 1 })
  setAgentSwitch(ui.settings, true)
  setAgentCheck(ui.settings, 0, true)
  saveAgent(ui.settings)
  await nextTurn()
  assert.equal(ui.mutations.length, 1)
  let tree = ui.settings()
  assert.equal(agentSwitch(ui.settings).props.checked, true)
  assert.equal(agentBoxes(ui.settings)[0].props.checked, true)
  assert.equal(agentSwitch(ui.settings).props.disabled, false)
  assert.equal(agentBoxes(ui.settings)[0].props.disabled, false)
  assert.equal(agentSaveButton(ui.settings).props.disabled, false)
  const currentStatus = byId(tree, 'dp-agent-retry-status')
  assert.equal(text(currentStatus), 'agentEffectiveOff')
  assert.equal(currentStatus.props.role, 'status')
  assert.equal(text(byId(tree, 'dp-agent-check-0-0-effective')), 'agentEffectiveNotGranted')
  assert.match(text(ui.settings()), /saveRefused/)
  assert.ok([...elements(tree)].some((node) => node.props.id === 'dp-agent-feedback' && node.props.role === 'alert' && text(node) === 'saveRefused'))
  assert.deepEqual(ui.value().providers[0].models, alpha.models)
  assert.equal(Object.hasOwn(ui.value(), 'agentCallsEnabled'), false)
  saveAgent(ui.settings)
  await nextTurn()
  assert.equal(ui.mutations.length, 2)
  assert.deepEqual(ui.mutations[1], ui.mutations[0])
  assert.equal(ui.value().agentCallsEnabled, true)
  assert.equal(ui.value().providers[0].models[0].agentEnabled, true)
  tree = ui.settings()
  assert.equal(byId(tree, 'dp-agent-retry-status'), undefined)
  assert.equal(byId(tree, 'dp-agent-check-0-0-effective'), undefined)
  assert.match(text(ui.settings()), /agentSaved/)
  assert.doesNotMatch(text(ui.settings()), /saveRefused/)
})

test('cancel is disabled while an Agent save is pending and works after refusal', async () => {
  let attempts = 0
  const gate = deferred()
  const ui = setup(config([alpha]), {
    queued: true,
    beforeMutate: () => {
      attempts++
      return attempts === 1 ? gate.promise : true
    }
  })
  setAgentSwitch(ui.settings, true)
  setAgentCheck(ui.settings, 0, true)
  const oldCancel = agentCancelButton(ui.settings)
  assert.equal(oldCancel.props.disabled, false)
  saveAgent(ui.settings)
  await nextTurn()
  assert.equal(ui.mutations.length, 1)
  let tree = ui.settings()
  assert.equal(agentCancelButton(() => tree).props.disabled, true)
  assert.equal(agentSaveButton(() => tree).props.disabled, true)
  assert.equal(agentSwitch(() => tree).props.disabled, true)
  // The handler captured before the pending render is inert as well.
  oldCancel.props.onClick()
  assert.equal(agentSwitch(ui.settings).props.checked, true)
  assert.equal(agentBoxes(ui.settings)[0].props.checked, true)
  assert.equal(agentCancelButton(ui.settings).props.disabled, true)
  gate.resolve(false)
  await nextTurn()
  tree = ui.settings()
  assert.match(text(tree), /saveRefused/)
  assert.equal(agentCancelButton(() => tree).props.disabled, false)
  assert.equal(agentSaveButton(() => tree).props.disabled, false)
  assert.equal(agentSwitch(ui.settings).props.checked, true)
  assert.equal(agentBoxes(ui.settings)[0].props.checked, true)
  assert.equal(text(byId(tree, 'dp-agent-retry-status')), 'agentEffectiveOff')
  cancelAgent(ui.settings)
  await nextTurn()
  tree = ui.settings()
  assert.equal(agentSwitch(() => tree).props.checked, false)
  assert.equal(agentBoxes(ui.settings)[0].props.checked, false)
  assert.equal(agentBoxes(ui.settings)[0].props.disabled, true)
  assert.doesNotMatch(text(tree), /saveRefused/)
  assert.equal(byId(tree, 'dp-agent-retry-status'), undefined)
  assert.equal(byId(tree, 'dp-agent-check-0-0-effective'), undefined)
  assert.equal(agentSaveButton(ui.settings).props.disabled, true)
  assert.equal(agentCancelButton(ui.settings).props.disabled, true)
  assert.equal(ui.mutations.length, 1)
  setAgentSwitch(ui.settings, true)
  setAgentCheck(ui.settings, 0, true)
  saveAgent(ui.settings)
  await nextTurn()
  assert.equal(ui.mutations.length, 2)
  assert.equal(ui.value().agentCallsEnabled, true)
  assert.equal(ui.value().providers[0].models[0].agentEnabled, true)
  assert.match(text(ui.settings()), /agentSaved/)
})

test('after an Agent save rejection, later edits and save apply only the visible checks', async () => {
  const multi = provider('multi', 'Multi', 'a', 'b')
  const initial = { ...config([multi]), agentCallsEnabled: true }
  let attempts = 0
  const ui = setup(initial, { queued: true, beforeMutate: () => ++attempts > 1 })
  const visibleChecks = () => agentBoxes(ui.settings).map((box) => box.props.checked)
  setAgentCheck(ui.settings, 0, true)
  saveAgent(ui.settings)
  await nextTurn()
  assert.deepEqual(ui.hostValue(), initial)
  assert.deepEqual(visibleChecks(), [true, false])
  assert.equal(text(byId(ui.settings(), 'dp-agent-retry-status')), 'agentEffectiveOn')
  assert.equal(text(byId(ui.settings(), 'dp-agent-check-0-0-effective')), 'agentEffectiveNotGranted')
  setAgentCheck(ui.settings, 1, true)
  assert.deepEqual(visibleChecks(), [true, true])
  assert.equal(text(byId(ui.settings(), 'dp-agent-check-0-1-effective')), 'agentEffectiveNotGranted')
  setAgentCheck(ui.settings, 0, false)
  assert.deepEqual(visibleChecks(), [false, true])
  assert.equal(byId(ui.settings(), 'dp-agent-check-0-0-effective'), undefined)
  assert.equal(text(byId(ui.settings(), 'dp-agent-check-0-1-effective')), 'agentEffectiveNotGranted')
  saveAgent(ui.settings)
  await nextTurn()
  assert.equal(ui.mutations.length, 2)
  assert.deepEqual(ui.hostValue(), {
    ...initial, providers: [{ ...multi, models: [multi.models[0], { ...multi.models[1], agentEnabled: true }] }]
  })
  assert.deepEqual(visibleChecks(), [false, true])
  assert.equal(byId(ui.settings(), 'dp-agent-retry-status'), undefined)
  assert.equal(text(byId(ui.settings(), 'dp-agent-feedback')), 'agentSaved')
})

test('after a rejected Agent shutdown the visible draft can be reopened and edited', async () => {
  const multi = provider('multi', 'Multi', 'a', 'b')
  const initiallyGranted = [{ ...multi.models[0], agentEnabled: true }, multi.models[1]]
  const initial = { ...config([{ ...multi, models: initiallyGranted }]), agentCallsEnabled: true }
  let attempts = 0
  const ui = setup(initial, { queued: true, beforeMutate: () => ++attempts > 1 })
  setAgentSwitch(ui.settings, false)
  saveAgent(ui.settings)
  await nextTurn()
  assert.deepEqual(ui.hostValue(), initial)
  assert.equal(agentSwitch(ui.settings).props.checked, false)
  assert.ok(agentBoxes(ui.settings).every((box) => box.props.disabled))
  assert.equal(text(byId(ui.settings(), 'dp-agent-retry-status')), 'agentEffectiveOn')
  setAgentSwitch(ui.settings, true)
  setAgentCheck(ui.settings, 0, false)
  setAgentCheck(ui.settings, 1, true)
  assert.deepEqual(agentBoxes(ui.settings).map((box) => box.props.checked), [false, true])
  assert.equal(text(byId(ui.settings(), 'dp-agent-check-0-0-effective')), 'agentEffectiveGranted')
  assert.equal(text(byId(ui.settings(), 'dp-agent-check-0-1-effective')), 'agentEffectiveNotGranted')
  saveAgent(ui.settings)
  await nextTurn()
  assert.equal(ui.hostValue().agentCallsEnabled, true)
  assert.deepEqual(ui.hostValue().providers[0].models, [multi.models[0], { ...multi.models[1], agentEnabled: true }])
  assert.equal(byId(ui.settings(), 'dp-agent-retry-status'), undefined)
})

test('missing or explicit Agent call flag never grants a model and false keeps checks disabled', async () => {
  let ui = setup(config([alpha]))
  assert.equal(agentSwitch(ui.settings).props.checked, false)
  assert.equal(agentSwitch(ui.settings).props.disabled, false)
  assert.equal(agentBoxes(ui.settings)[0].props.checked, false)
  assert.equal(agentBoxes(ui.settings)[0].props.disabled, true)
  assert.equal(agentFieldset(ui.settings).props.disabled, true)
  setAgentSwitch(ui.settings, true)
  assert.equal(agentSwitch(ui.settings).props.checked, true)
  assert.equal(agentFieldset(ui.settings).props.disabled, false)
  assert.equal(agentBoxes(ui.settings)[0].props.checked, false)
  assert.equal(agentBoxes(ui.settings)[0].props.disabled, false)
  saveAgent(ui.settings)
  await nextTurn()
  assert.deepEqual(ui.hostValue(), { ...config([alpha]), agentCallsEnabled: true })
  assert.equal(Object.hasOwn(ui.value().providers[0].models[0], 'agentEnabled'), false)
  assert.deepEqual(ui.mutations, [[{ op: 'set', path: ['agentCallsEnabled'], value: true }]])

  const explicitOn = setup({ ...config([alpha]), agentCallsEnabled: true })
  assert.equal(agentSwitch(explicitOn.settings).props.checked, true)
  assert.equal(agentBoxes(explicitOn.settings)[0].props.checked, false)
  assert.equal(agentBoxes(explicitOn.settings)[0].props.disabled, false)
  assert.equal(agentSaveButton(explicitOn.settings).props.disabled, true)
  assert.equal(explicitOn.mutations.length, 0)

  const legacy = {
    ...config([alpha]),
    agentCallsEnabled: false,
    providers: [{ ...alpha, models: [{ ...alpha.models[0], agentEnabled: true }] }]
  }
  ui = setup(legacy)
  assert.equal(agentSwitch(ui.settings).props.checked, false)
  assert.equal(agentBoxes(ui.settings)[0].props.checked, true)
  assert.equal(agentBoxes(ui.settings)[0].props.disabled, true)
  assert.equal(agentFieldset(ui.settings).props.disabled, true)
  assert.equal(agentSwitch(ui.settings).props['aria-describedby'], 'dp-agent-off-hint')
  assert.match(text(ui.settings()), /agentOffHint/)
  assert.equal(agentSaveButton(ui.settings).props.disabled, true)
  setAgentSwitch(ui.settings, true)
  assert.equal(agentBoxes(ui.settings)[0].props.checked, true)
  assert.equal(agentBoxes(ui.settings)[0].props.disabled, false)
  saveAgent(ui.settings)
  await nextTurn()
  assert.equal(ui.value().agentCallsEnabled, true)
  assert.equal(ui.value().providers[0].models[0].agentEnabled, true)
  assert.deepEqual(ui.mutations, [[{ op: 'set', path: ['agentCallsEnabled'], value: true }]])
})

test('turning Agent calls off keeps checked models disabled and turning back on restores them', async () => {
  const multi = provider('multi', 'Multi', 'one', 'two')
  const initial = {
    ...config([multi], 'multi', { multi: 'one' }),
    providers: [{ ...multi, models: [{ id: 'one', label: 'one', agentEnabled: true }, { id: 'two', label: 'two' }] }]
  }
  const ui = setup(initial)
  assert.equal(agentSwitch(ui.settings).props.checked, true)
  assert.deepEqual(agentBoxes(ui.settings).map((node) => node.props.checked), [true, false])
  setAgentSwitch(ui.settings, false)
  let tree = ui.settings()
  assert.equal(agentSwitch(ui.settings).props.checked, false)
  assert.equal(agentFieldset(ui.settings).props.disabled, true)
  assert.deepEqual(agentBoxes(ui.settings).map((node) => node.props.checked), [true, false])
  assert.ok(agentBoxes(ui.settings).every((node) => node.props.disabled === true))
  assert.equal(agentSwitch(ui.settings).props['aria-describedby'], 'dp-agent-off-hint')
  assert.equal(agentSaveButton(ui.settings).props.disabled, false)
  saveAgent(ui.settings)
  await nextTurn()
  assert.deepEqual(ui.hostValue(), { ...initial, agentCallsEnabled: false })
  assert.deepEqual(ui.value().providers, initial.providers)
  assert.deepEqual(ui.mutations, [[{ op: 'set', path: ['agentCallsEnabled'], value: false }]])
  // Saved off with legacy checks still renders them checked and disabled.
  assert.equal(agentSwitch(ui.settings).props.checked, false)
  assert.deepEqual(agentBoxes(ui.settings).map((node) => node.props.checked), [true, false])
  assert.ok(agentBoxes(ui.settings).every((node) => node.props.disabled === true))
  setAgentSwitch(ui.settings, true)
  tree = ui.settings()
  assert.equal(agentSwitch(ui.settings).props.checked, true)
  assert.equal(agentFieldset(ui.settings).props.disabled, false)
  assert.deepEqual(agentBoxes(ui.settings).map((node) => node.props.checked), [true, false])
  assert.ok(agentBoxes(ui.settings).every((node) => node.props.disabled === false))
  saveAgent(ui.settings)
  await nextTurn()
  assert.deepEqual(ui.hostValue(), { ...initial, agentCallsEnabled: true })
  assert.deepEqual(ui.value().providers, initial.providers)
  assert.equal(ui.mutations.length, 2)
  assert.deepEqual(ui.mutations[1], [{ op: 'set', path: ['agentCallsEnabled'], value: true }])
  // Off then on within one draft leaves no net change to save.
  setAgentSwitch(ui.settings, false)
  setAgentSwitch(ui.settings, true)
  assert.equal(agentSaveButton(ui.settings).props.disabled, true)
  assert.equal(agentCancelButton(ui.settings).props.disabled, false)
  cancelAgent(ui.settings)
  assert.equal(ui.mutations.length, 2)
})

test('Agent save is independent of provider drafts, defaults, and credentials', async () => {
  const multi = provider('multi2', 'Multi', 'one', 'two')
  const other = provider('beta2', 'Beta', 'b')
  const withModels = { ...multi, models: [{ id: 'one', label: 'one' }, { id: 'two', label: 'two' }] }
  const initial = { ...config([withModels, other], 'multi2', { multi2: 'one' }), timeoutMs: 17000 }
  const ui = setup(initial, { configured: [multi.credentialRef], queued: true })
  await nextTurn()
  edit(ui.settings, 'Beta')
  change(ui.settings, 'dp-name', 'Beta draft')
  change(ui.settings, 'dp-secret', 'beta-staged')
  setAgentSwitch(ui.settings, true)
  setAgentCheck(ui.settings, 0, true)
  cancelAgent(ui.settings)
  assert.equal(agentSwitch(ui.settings).props.checked, false)
  assert.equal(agentBoxes(ui.settings)[0].props.checked, false)
  assert.equal(field(ui.settings, 'dp-name'), 'Beta draft')
  assert.equal(field(ui.settings, 'dp-secret'), 'beta-staged')
  assert.equal(ui.mutations.length, 0)
  setAgentSwitch(ui.settings, true)
  setAgentCheck(ui.settings, 0, true)
  saveAgent(ui.settings)
  await nextTurn()
  assert.equal(ui.mutations.length, 1)
  const ops = ui.mutations[0]
  assert.deepEqual(ops.map((op) => op.path), [['providers'], ['agentCallsEnabled']])
  assert.doesNotMatch(JSON.stringify(ops), /defaultModels|defaultProvider|timeoutMs/)
  assert.doesNotMatch(JSON.stringify(ops), /beta-staged|submitted-value/)
  assert.ok(!ops.some((op) => ['defaultModels', 'defaultProvider', 'timeoutMs'].includes(op.path[0])))
  assert.equal(ui.hostValue().timeoutMs, 17000)
  assert.equal(ui.hostValue().defaultProvider, 'multi2')
  assert.deepEqual(ui.hostValue().defaultModels, { multi2: 'one' })
  assert.deepEqual(ui.value().providers.map((entry) => entry.displayName), ['Multi', 'Beta'])
  assert.equal(ui.value().providers[0].models[0].agentEnabled, true)
  assert.equal(field(ui.settings, 'dp-name'), 'Beta draft')
  assert.equal(field(ui.settings, 'dp-secret'), 'beta-staged')
  assert.match(text(ui.settings()), /agentSaved/)
  assert.doesNotMatch(text(ui.settings()), /globalSaved/)
  assert.deepEqual(ui.sets, [])
  assert.deepEqual(ui.unsets, [])
  press(ui.settings, 'cancel')
  assert.equal(field(ui.settings, 'dp-name'), undefined)
  assert.match(text(ui.settings()), /agentSaved/)
})

test('a staged Agent draft expires on a hot catalog update and cannot overwrite a revocation', async () => {
  const multi = provider('multi', 'Multi', 'one', 'two')
  const initial = {
    ...config([multi], 'multi', { multi: 'one' }),
    agentCallsEnabled: true,
    providers: [{ ...multi, models: [{ id: 'one', label: 'one', agentEnabled: true }, { id: 'two', label: 'two' }] }]
  }
  const ui = setup(initial)
  setAgentCheck(ui.settings, 1, true)
  assert.equal(agentBoxes(ui.settings)[1].props.checked, true)
  assert.equal(agentSaveButton(ui.settings).props.disabled, false)
  const revoked = { ...initial, providers: [{ ...multi, models: [{ id: 'one', label: 'one' }, { id: 'two', label: 'two' }] }] }
  ui.publish(revoked)
  let tree = ui.settings()
  assert.equal(agentBoxes(ui.settings)[0].props.checked, false)
  assert.equal(agentBoxes(ui.settings)[1].props.checked, false)
  assert.equal(agentSaveButton(ui.settings).props.disabled, true)
  assert.match(text(ui.settings()), /agentDraftChanged/)
  assert.ok([...elements(tree)].some((node) => node.props.id === 'dp-agent-feedback' && node.props.role === 'alert' && text(node) === 'agentDraftChanged'))
  assert.equal(ui.mutations.length, 0)
  setAgentCheck(ui.settings, 1, true)
  assert.doesNotMatch(text(ui.settings()), /agentDraftChanged/)
  saveAgent(ui.settings)
  await nextTurn()
  assert.equal(ui.mutations.length, 1)
  assert.deepEqual(ui.value().providers[0].models, [{ id: 'one', label: 'one' }, { id: 'two', label: 'two', agentEnabled: true }])
  assert.equal(ui.value().agentCallsEnabled, true)
})

test('an Agent save preserves newer defaults, provider metadata, and manual model choices', async () => {
  const multi = provider('multi', 'Multi', 'one', 'two')
  const withModels = { ...multi, models: [{ id: 'one', label: 'one' }, { id: 'two', label: 'two' }] }
  const initial = { ...config([withModels], 'multi', { multi: 'one' }), timeoutMs: 15000 }
  const ui = setup(initial, { queued: true })
  setAgentSwitch(ui.settings, true)
  setAgentCheck(ui.settings, 1, true)
  const latest = {
    ...initial,
    defaultModels: { multi: 'two' },
    defaultProvider: 'multi',
    timeoutMs: 19000,
    providers: [{ ...withModels, displayName: 'Multi renamed' }]
  }
  ui.publish(latest)
  assert.equal(agentBoxes(ui.settings)[1].props.checked, true)
  saveAgent(ui.settings)
  await nextTurn()
  assert.equal(ui.mutations.length, 1)
  assert.deepEqual(ui.mutations[0].map((op) => op.path), [['providers'], ['agentCallsEnabled']])
  assert.equal(ui.hostValue().defaultModels.multi, 'two')
  assert.equal(ui.hostValue().timeoutMs, 19000)
  assert.equal(ui.hostValue().providers[0].displayName, 'Multi renamed')
  assert.equal(ui.hostValue().providers[0].models[1].agentEnabled, true)
  assert.equal(ui.hostValue().agentCallsEnabled, true)
})

test('an open provider draft preserves grants saved or revoked in the Agent section', async () => {
  const multi = provider('multi', 'Multi', 'one', 'two')
  const initial = {
    ...config([multi], 'multi', { multi: 'one' }),
    providers: [{ ...multi, models: [{ id: 'one', label: 'one', agentEnabled: true }, { id: 'two', label: 'two' }] }]
  }
  const ui = setup(initial)
  edit(ui.settings, 'Multi')
  change(ui.settings, 'dp-name', 'Multi edited')
  assert.equal(agentSwitch(ui.settings).props.checked, true)
  assert.deepEqual(agentBoxes(ui.settings).map((node) => node.props.checked), [true, false])
  setAgentCheck(ui.settings, 0, false)
  setAgentCheck(ui.settings, 1, true)
  saveAgent(ui.settings)
  await nextTurn()
  assert.equal(ui.mutations.length, 1)
  assert.deepEqual(ui.value().providers[0].models, [{ id: 'one', label: 'one' }, { id: 'two', label: 'two', agentEnabled: true }])
  assert.equal(field(ui.settings, 'dp-name'), 'Multi edited')
  assert.equal(agentBoxes(ui.settings)[0].props.checked, false)
  assert.equal(agentBoxes(ui.settings)[1].props.checked, true)
  press(ui.settings, 'save')
  await nextTurn()
  assert.equal(ui.mutations.length, 2)
  assert.equal(ui.value().providers[0].displayName, 'Multi edited')
  assert.deepEqual(ui.value().providers[0].models, [{ id: 'one', label: 'one' }, { id: 'two', label: 'two', agentEnabled: true }])
  assert.equal(ui.hostValue().agentCallsEnabled, true)
})

test('the Agent section is labelled, grouped, scrollable, and read-only aware', async () => {
  const multi = provider('multi', 'Multi', 'one', 'two')
  const initial = {
    ...config([multi, beta], 'multi', { multi: 'one' }),
    agentCallsEnabled: true,
    providers: [{ ...multi, models: [{ id: 'one', label: 'one', agentEnabled: true }, { id: 'two', label: 'two' }] }, beta]
  }
  const ui = setup(initial)
  const tree = ui.settings()
  const access = agentTree(() => tree)
  assert.equal(tree.children.at(-1), access)
  const list = [...elements(tree)]
  assert.ok(list.indexOf(button(tree, 'addProvider')) < list.indexOf(access))
  const sw = agentSwitch(ui.settings)
  assert.equal(sw.props.type, 'checkbox')
  assert.equal(sw.props.role, 'switch')
  assert.equal(sw.props.checked, true)
  const title = [...elements(access)].find((node) => node.type === 'label' && node.props.id === 'dp-agent-switch-label')
  assert.equal(title.props.htmlFor, 'dp-agent-calls-enabled')
  assert.equal(text(title), 'agentEnabled')
  assert.equal(sw.props['aria-labelledby'], 'dp-agent-switch-label')
  const fieldset = [...elements(access)].find((node) => node.type === 'fieldset')
  assert.ok(fieldset)
  assert.equal(fieldset.props.id, 'dp-agent-models')
  const legend = [...elements(fieldset)].find((node) => node.type === 'legend')
  assert.equal(legend.props.id, 'dp-agent-models-legend')
  assert.equal(text(legend), 'agentModelsLegend')
  const scroller = byId(tree, 'dp-agent-models-scroll')
  assert.equal(scroller.props.tabIndex, 0)
  assert.equal(scroller.props.role, 'group')
  assert.equal(scroller.props['aria-labelledby'], 'dp-agent-models-legend')
  const scrollerEls = [...elements(scroller)]
  const groups = scrollerEls.filter((node) => node !== scroller && node.props.role === 'group')
  assert.equal(groups.length, 2)
  groups.forEach((group) => assert.ok(group.props['aria-labelledby']))
  assert.deepEqual(scrollerEls.filter((node) => String(node.props.className || '').startsWith('dp-agent-provider')).map(text), ['Multi', 'Beta'])
  const rows = scrollerEls.filter((node) => node.type === 'label' && String(node.props.className || '').startsWith('dp-agent-row'))
  assert.equal(rows.length, 3)
  assert.match(text(rows[0]), /one\s*Multi · multi\/one/)
  assert.match(text(rows[1]), /two\s*Multi · multi\/two/)
  assert.match(text(rows[2]), /new\s*Beta · beta\/new/)
  assert.equal(byId(tree, 'dp-agent-check-0-0').props.type, 'checkbox')
  assert.equal(byId(tree, 'dp-agent-check-0-0').props['aria-label'], 'one · Multi · multi/one')
  assert.equal(byId(tree, 'dp-agent-save').props.type, 'button')
  assert.equal(text(byId(tree, 'dp-agent-save')), 'save')
  assert.equal(text(byId(tree, 'dp-agent-cancel')), 'cancel')
  const readOnly = setup(initial, { writable: false })
  assert.equal(agentSwitch(readOnly.settings).props.disabled, true)
  assert.ok(agentBoxes(readOnly.settings).every((node) => node.props.disabled === true))
  assert.equal(agentSaveButton(readOnly.settings).props.disabled, true)
  assert.equal(agentCancelButton(readOnly.settings).props.disabled, true)
})

test('an external row removal cannot redirect an open editor into Beta', async () => {
  const ui = setup(config([alpha, beta]))
  edit(ui.settings, 'Alpha')
  change(ui.settings, 'dp-name', 'Alpha draft')
  ui.publish(config([beta]))
  const save = button(ui.settings(), 'save')
  if (save && !save.props.disabled) click(save)
  await nextTurn()
  assert.deepEqual(ui.value().providers, [beta])
  assert.equal(ui.mutations.length, 0)
  assert.match(text(ui.settings()), /conflict|changed|structure|stale/i)
})

for (const deleted of [false, true]) {
  test(`Clef success respects a newer Jev default${deleted ? ' and Clef removal' : ''}`, async () => {
    const clef = { ...provider('clef', 'Clef', 'first', 'chosen'), kind: 'clef' }
    const jev = { ...provider('jev', 'Jev', 'before', 'after'), kind: 'jev' }
    const gate = deferred()
    const requests = []
    const ui = setup(config([clef, jev], 'clef', { clef: 'first', jev: 'before' }), {
      run: (_channel, _route, request) => { requests.push(request); return gate.promise }
    })
    const panel = ui.panel()
    change(panel, 'dp-run-model', 'chosen')
    change(panel, 'dp-q-0-instructions', 'Is this a test?')
    pressId(panel, 'dp-run-submit')
    assert.equal(requests.length, 1)
    const latest = deleted ? config([jev], 'jev', { jev: 'after' }) : config([clef, jev], 'clef', { clef: 'first', jev: 'after' })
    ui.publish(latest)
    gate.resolve({ ok: true, value: { answers: [{ id: 'q1', type: 'noul', noul: 0.5 }] } })
    await nextTurn()
    assert.deepEqual(ui.value(), { ...latest, defaultModels: deleted ? { jev: 'after' } : { clef: 'chosen', jev: 'after' } })
  })
}

function fillCreate(render) {
  press(render, 'addProvider')
  press(render, 'customApi')
  change(render, 'dp-new-name', 'New provider')
  change(render, 'dp-new-id', 'new-provider')
  change(render, 'dp-new-base-url', 'https://new.example.invalid')
  change(render, 'dp-new-secret', 'submitted-value')
}

for (const stage of ['configuration', 'credential']) {
  test(`typing during the ${stage} save keeps the same draft as an existing row`, async () => {
    const gate = deferred()
    const pause = () => gate.promise
    const ui = setup(config([beta]), stage === 'configuration' ? { beforeMutate: pause } : { beforeSet: pause })
    fillCreate(ui.settings)
    press(ui.settings, 'save')
    await nextTurn()
    assert.ok(stage === 'configuration' ? ui.mutations.length : ui.sets.length, `Pending ${stage} write`)
    const secret = byId(ui.settings(), 'dp-secret') ? 'dp-secret' : 'dp-new-secret'
    change(ui.settings, secret, 'typed-while-saving')
    gate.resolve(true)
    await nextTurn()
    assert.equal(field(ui.settings, 'dp-new-id'), undefined)
    assert.equal(field(ui.settings, 'dp-secret'), 'typed-while-saving')
    assert.ok(ui.sets.every(([, value]) => value === 'submitted-value'))
    assert.doesNotMatch(JSON.stringify(ui.mutations), /submitted-value|typed-while-saving/)
    press(ui.settings, 'save')
    await nextTurn()
    assert.deepEqual(ui.value().providers.map(({ id }) => id), ['beta', 'new-provider'])
    assert.equal(ui.sets.at(-1)?.[1], 'typed-while-saving')
    assert.equal(ui.refusals.length, 0)
  })
}

for (const action of ['switch', 'close']) {
  test(`a delayed create result leaves the editor alone after ${action}`, async () => {
    const gate = deferred()
    const ui = setup(config([beta]), { beforeSet: () => gate.promise })
    fillCreate(ui.settings)
    press(ui.settings, 'save')
    await nextTurn()
    assert.equal(ui.sets.length, 1)
    if (action === 'switch') {
      edit(ui.settings, 'Beta')
      change(ui.settings, 'dp-secret', 'beta-draft')
    } else {
      press(ui.settings, 'cancel')
    }
    gate.resolve(false)
    await nextTurn()
    assert.equal(field(ui.settings, 'dp-new-id'), undefined)
    assert.equal(field(ui.settings, 'dp-name'), action === 'switch' ? 'Beta' : undefined)
    assert.equal(field(ui.settings, 'dp-secret'), action === 'switch' ? 'beta-draft' : undefined)
    assert.equal(byId(ui.settings(), 'dp-credential-save-failed'), undefined)
    assert.deepEqual(ui.value().providers.map(({ id }) => id), ['beta', 'new-provider'])
    assert.deepEqual(ui.sets, [[ui.value().providers[1].credentialRef, 'submitted-value']])
  })
}

test('keeping Beta in a duplicate repair atomically reconciles its default model', async () => {
  const kept = { ...beta, id: alpha.id }
  const ui = setup(config([alpha, kept], alpha.id, { alpha: 'old' }))
  change(ui.settings, 'dp-dup-keep-1', '')
  pressId(ui.settings, 'dp-dup-apply')
  await nextTurn()
  assert.equal(ui.mutations.length, 1)
  assert.equal(ui.refusals.length, 0)
  assert.deepEqual(ui.value(), config([kept], alpha.id, { alpha: 'new' }))
})

test('repair can empty a legacy list and preserves credentials of invalid IDs', async () => {
  const first = provider('1old', 'Legacy one', 'one')
  const second = { ...provider('2old', 'Legacy two', 'two'), kind: 'clef', extraCredentialRef: 'LEGACY_ACCOUNT' }
  const ui = setup(config([first, second], first.id, { [first.id]: 'one', [second.id]: 'two' }), {
    configured: [first.credentialRef, second.credentialRef, second.extraCredentialRef]
  })
  const repair = byId(ui.settings(), 'dp-duplicate-providers')
  assert.match(text(repair), /1old/)
  assert.match(text(repair), /2old/)
  assert.equal(ui.mutations.length, 0)
  pressId(ui.settings, 'dp-dup-apply')
  await nextTurn()
  assert.equal(ui.mutations.length, 1)
  assert.equal(ui.refusals.length, 0)
  assert.deepEqual(ui.value(), config([]))
  assert.deepEqual(ui.unsets, [])
})

test('an external reorder invalidates the previous duplicate repair choice', async () => {
  const kept = { ...beta, id: alpha.id, models: [{ id: 'first', label: 'First' }, ...beta.models] }
  const ui = setup(config([alpha, kept], alpha.id, { alpha: 'new' }))
  change(ui.settings, 'dp-dup-keep-1', '')
  ui.publish(config([kept, alpha], alpha.id, { alpha: 'new' }))
  pressId(ui.settings, 'dp-dup-apply')
  await nextTurn()
  assert.equal(ui.mutations.length, 0)
  change(ui.settings, 'dp-dup-keep-0', '')
  pressId(ui.settings, 'dp-dup-apply')
  await nextTurn()
  assert.equal(ui.mutations.length, 1)
  assert.deepEqual(ui.value(), config([kept], kept.id, { alpha: 'new' }))
})

for (const mixed of [false, true]) {
  test(`explicit repair removes all invalid IDs${mixed ? ' and resolves a legal duplicate' : ''}`, async () => {
    const kept = mixed ? { ...beta, id: 'a' } : beta
    const bad = [provider('1old', 'Legacy one', 'old')]
    const others = mixed ? [{ ...alpha, id: 'a' }, kept] : [provider('2old', 'Legacy two'), kept]
    const ui = setup(config([...bad, ...others], '1old', { '1old': 'old', [kept.id]: 'new' }))
    const tree = ui.settings()
    assert.match(text(byId(tree, 'dp-duplicate-providers')), /1old/)
    if (mixed) {
      pressId(ui.settings, 'dp-dup-apply')
      await nextTurn()
      assert.equal(ui.mutations.length, 0)
      change(ui.settings, 'dp-dup-keep-2', '')
    } else {
      assert.match(text(byId(tree, 'dp-duplicate-providers')), /2old/)
    }
    assert.equal(ui.mutations.length, 0)
    pressId(ui.settings, 'dp-dup-apply')
    await nextTurn()
    assert.equal(ui.mutations.length, 1)
    assert.equal(ui.refusals.length, 0)
    assert.deepEqual(ui.value(), config([kept], kept.id, { [kept.id]: 'new' }))
  })
}

test('deleting Gamma preserves an empty default and replaces a removed default', async () => {
  const gamma = provider('gamma', 'Gamma', 'third')
  for (const defaultProvider of ['', gamma.id]) {
    const ui = setup(config([alpha, beta, gamma], defaultProvider, { gamma: 'third' }))
    click(button(row(ui.settings(), 'Gamma'), 'remove'))
    await nextTurn()
    assert.deepEqual(ui.value(), config([alpha, beta], defaultProvider === '' ? '' : alpha.id))
  }
})

test('duplicate repair preserves an empty provider default', async () => {
  const kept = { ...beta, id: alpha.id }
  const ui = setup(config([alpha, kept], '', { alpha: 'old' }))
  change(ui.settings, 'dp-dup-keep-1', '')
  pressId(ui.settings, 'dp-dup-apply')
  await nextTurn()
  assert.deepEqual(ui.value(), config([kept], '', { alpha: 'new' }))
})

for (const action of ['cancel', 'switch', 'retry then switch']) {
  test(`a late credential success refreshes Alpha after ${action}`, async () => {
    const gate = deferred()
    const retry = action === 'retry then switch'
    let attempts = 0
    const ui = setup(config([alpha, beta]), { beforeSet: () => ++attempts === 1 && retry ? false : gate.promise })
    await nextTurn()
    assert.match(text(row(ui.settings(), 'Alpha')), /credUnset/)
    edit(ui.settings, 'Alpha')
    change(ui.settings, 'dp-secret', 'alpha-draft')
    press(ui.settings, 'save')
    await nextTurn()
    if (retry) {
      pressId(ui.settings, 'dp-retry-credential-save')
      await nextTurn()
    }
    assert.equal(ui.sets.length, retry ? 2 : 1)
    if (action === 'cancel') {
      press(ui.settings, 'cancel')
    } else {
      edit(ui.settings, 'Beta')
      change(ui.settings, 'dp-secret', 'beta-draft')
    }
    const descriptionsBefore = ui.descriptions.length
    gate.resolve(true)
    await nextTurn()
    ui.settings()
    await nextTurn()
    assert.equal(field(ui.settings, 'dp-name'), action === 'cancel' ? undefined : 'Beta')
    assert.equal(field(ui.settings, 'dp-secret'), action === 'cancel' ? undefined : 'beta-draft')
    assert.ok(ui.descriptions.slice(descriptionsBefore).flat().includes(alpha.credentialRef))
    assert.match(text(row(ui.settings(), 'Alpha')), /credStored/)
    edit(ui.settings, 'Alpha')
    const clear = button(ui.settings(), 'clearCredential')
    assert.ok(clear && !clear.props.disabled)
  })
}

test('removing a legacy empty ID preserves the no-default option', async () => {
  const legacy = provider('', 'Legacy row', 'old')
  for (const repair of [false, true]) {
    const ui = setup(config([legacy, beta], '', { '': 'old' }))
    if (repair) {
      assert.equal(byId(ui.settings(), 'dp-dup-undo'), undefined)
      pressId(ui.settings, 'dp-dup-apply')
    } else {
      click(button(row(ui.settings(), 'Legacy row'), 'remove'))
    }
    await nextTurn()
    assert.deepEqual(ui.value(), config([beta], ''))
    if (repair) assert.match(text(ui.settings()), /duplicateRepaired/)
  }
})

test('late credential clearing refreshes Alpha without changing the Beta draft', async () => {
  const gate = deferred()
  const ui = setup(config([alpha, beta]), { configured: [alpha.credentialRef], beforeUnset: () => gate.promise })
  await nextTurn()
  assert.match(text(row(ui.settings(), 'Alpha')), /credStored/)
  edit(ui.settings, 'Alpha')
  press(ui.settings, 'clearCredential')
  edit(ui.settings, 'Beta')
  change(ui.settings, 'dp-secret', 'beta-draft')
  gate.resolve(true)
  await nextTurn()
  ui.settings()
  await nextTurn()
  assert.deepEqual(ui.unsets, [alpha.credentialRef])
  assert.match(text(row(ui.settings(), 'Alpha')), /credUnset/)
  assert.equal(field(ui.settings, 'dp-secret'), 'beta-draft')
  assert.doesNotMatch(text(ui.settings()), /credentialCleared/)
})

test('a new draft cannot clear a saved row\'s derived credential, even through a stale handler', async () => {
  const storedAlpha = { ...alpha, credentialRef: undefined }
  const ref = 'DECISION_PLAYGROUND_ALPHA_8ed3f6_API_KEY'
  const ui = setup(config([beta]), { configured: [ref] })
  press(ui.settings, 'addProvider')
  press(ui.settings, 'customApi')
  change(ui.settings, 'dp-new-id', 'alpha')
  await nextTurn()
  ui.settings()
  await nextTurn()
  const staleClear = button(ui.settings(), 'clearCredential')
  assert.ok(staleClear && !staleClear.props.disabled)

  ui.publish(config([storedAlpha, beta]))
  assert.equal(button(ui.settings(), 'clearCredential'), undefined)
  click(staleClear, 'stale new-draft clear')
  await nextTurn()
  assert.deepEqual(ui.unsets, [])
  assert.match(text(ui.settings()), /duplicateId/)
})

test('a new native Clef draft colliding with the saved row cannot clear shared credentials', async () => {
  const clef = { ...provider('clef', 'Clef', 'clef'), kind: 'clef', credentialRef: 'CLOUDFLARE_AUTH_TOKEN', extraCredentialRef: 'CLOUDFLARE_ACCOUNT_ID' }
  const ui = setup(config([clef]), { configured: ['CLOUDFLARE_AUTH_TOKEN', 'CLOUDFLARE_ACCOUNT_ID'] })
  await nextTurn()
  press(ui.settings, 'addProvider')
  press(ui.settings, 'Clef · Cloudflare')
  change(ui.settings, 'dp-new-id', 'clef')
  await nextTurn()
  ui.settings()
  await nextTurn()
  assert.match(text(ui.settings()), /apiKeySaved/)
  assert.equal(button(ui.settings(), 'clearCredential'), undefined)
  assert.deepEqual(ui.unsets, [])
})

test('a duplicate new-draft ID hides clear even when the saved row uses a different explicit reference', async () => {
  const derivedRef = 'DECISION_PLAYGROUND_ALPHA_8ed3f6_API_KEY'
  const ui = setup(config([alpha]), { configured: [derivedRef] })
  await nextTurn()
  press(ui.settings, 'addProvider')
  press(ui.settings, 'customApi')
  change(ui.settings, 'dp-new-id', 'alpha')
  await nextTurn()
  ui.settings()
  await nextTurn()
  assert.match(text(ui.settings()), /apiKeySaved/)
  assert.equal(button(ui.settings(), 'clearCredential'), undefined)
  assert.deepEqual(ui.unsets, [])
})

test('a unique new draft reports credential ownership rather than a duplicate ID', async () => {
  const ref = 'DECISION_PLAYGROUND_GAMMA_be9d58_API_KEY'
  const ui = setup(config([alpha]), { configured: [ref] })
  await nextTurn()
  press(ui.settings, 'addProvider')
  press(ui.settings, 'customApi')
  change(ui.settings, 'dp-new-id', 'gamma')
  await nextTurn()
  ui.settings()
  await nextTurn()
  const staleClear = button(ui.settings(), 'clearCredential')
  assert.ok(staleClear && !staleClear.props.disabled)
  ui.publish(config([{ ...alpha, credentialRef: ref }]))
  click(staleClear, 'stale unique-draft clear')
  await nextTurn()
  assert.deepEqual(ui.unsets, [])
  assert.match(text(ui.settings()), /credentialRefChanged/)
  assert.doesNotMatch(text(ui.settings()), /duplicateId/)
})

test('explicit clear rechecks other saved rows and allows the clear after they stop using the reference', async () => {
  const sharedBeta = { ...beta, credentialRef: alpha.credentialRef }
  const ui = setup(config([alpha, sharedBeta]), { configured: [alpha.credentialRef] })
  await nextTurn()
  edit(ui.settings, 'Alpha')
  press(ui.settings, 'clearCredential')
  await nextTurn()
  assert.deepEqual(ui.unsets, [])
  assert.match(text(ui.settings()), /credentialRefChanged/)

  ui.publish(config([alpha, beta]))
  press(ui.settings, 'clearCredential')
  await nextTurn()
  assert.deepEqual(ui.unsets, [alpha.credentialRef])
})

test('credential status includes the 65th reference and permits clearing it', async () => {
  const providers = Array.from({ length: 65 }, (_, i) => provider(`p${i + 1}`, `Provider ${i + 1}`))
  const last = providers.at(-1)
  const ui = setup(config(providers), { configured: [last.credentialRef] })
  await nextTurn()
  assert.ok(ui.descriptions.every((batch) => batch.length <= 64))
  assert.deepEqual(new Set(ui.descriptions.flat()), new Set(providers.map(({ credentialRef }) => credentialRef)))
  assert.match(text(row(ui.settings(), last.displayName)), /credStored/)
  edit(ui.settings, last.displayName)
  press(ui.settings, 'clearCredential')
  await nextTurn()
  assert.deepEqual(ui.unsets, [last.credentialRef])
  ui.settings() // Commit the post-clear render and let its describe effect settle.
  await nextTurn()
  assert.match(text(row(ui.settings(), last.displayName)), /credUnset/)
})

for (const stage of ['configuration', 'credential']) {
  test(`ordinary draft edits during ${stage} save preserve an independent credential failure`, async () => {
    const gate = deferred()
    const ui = setup(config([alpha]), {
      beforeMutate: stage === 'configuration' ? () => gate.promise : undefined,
      beforeSet: stage === 'configuration' ? () => false : () => gate.promise
    })
    edit(ui.settings, 'Alpha')
    change(ui.settings, 'dp-name', 'Submitted Alpha')
    change(ui.settings, 'dp-secret', 'staged-key')
    press(ui.settings, 'save')
    await nextTurn()
    assert.equal(ui.sets.length, stage === 'configuration' ? 0 : 1)
    change(ui.settings, 'dp-name', 'Later Alpha')
    gate.resolve(stage === 'configuration')
    await nextTurn()
    assert.deepEqual(ui.sets, [[alpha.credentialRef, 'staged-key']])
    assert.equal(ui.value().providers[0].displayName, 'Submitted Alpha')
    assert.equal(field(ui.settings, 'dp-name'), 'Later Alpha')
    assert.equal(field(ui.settings, 'dp-secret'), 'staged-key')
    assert.ok(byId(ui.settings(), 'dp-retry-credential-save'))
  })
}

for (const editWhen of ['before retry', 'during retry', 'never']) {
  test(`credential retry respects configuration edits (${editWhen})`, async () => {
    const gate = deferred()
    let attempts = 0
    const ui = setup(config([alpha]), { beforeSet: () => ++attempts === 1 ? false : gate.promise })
    edit(ui.settings, 'Alpha')
    change(ui.settings, 'dp-name', 'Submitted Alpha')
    change(ui.settings, 'dp-secret', 'staged-key')
    press(ui.settings, 'save')
    await nextTurn()
    if (editWhen === 'before retry') change(ui.settings, 'dp-name', 'Later Alpha')
    pressId(ui.settings, 'dp-retry-credential-save')
    await nextTurn()
    assert.deepEqual(ui.sets, [[alpha.credentialRef, 'staged-key'], [alpha.credentialRef, 'staged-key']])
    if (editWhen === 'during retry') change(ui.settings, 'dp-name', 'Later Alpha')
    gate.resolve(true)
    await nextTurn()
    assert.equal(ui.mutations.length, 1)
    assert.equal(ui.value().providers[0].displayName, 'Submitted Alpha')
    assert.equal(byId(ui.settings(), 'dp-retry-credential-save'), undefined)
    if (editWhen === 'never') {
      assert.equal(field(ui.settings, 'dp-name'), undefined)
    } else {
      assert.equal(field(ui.settings, 'dp-name'), 'Later Alpha')
      assert.doesNotMatch(text(ui.settings()), /globalSaved/)
      press(ui.settings, 'save')
      await nextTurn()
      assert.equal(ui.value().providers[0].displayName, 'Later Alpha')
      assert.equal(ui.sets.length, 2)
    }
  })
}

for (const externalChange of ['remove', 'replace', 'change reference', 'after final write starts', 'none']) {
  test(`Clef validates the target between credential writes (${externalChange})`, async () => {
    const clef = { ...provider('clef-local', 'Clef local', 'one'), kind: 'clef', credentialRef: 'TEST_CLEF_TOKEN', extraCredentialRef: 'TEST_CLEF_ACCOUNT' }
    const gate = deferred()
    const delayedRef = externalChange === 'after final write starts' ? clef.extraCredentialRef : clef.credentialRef
    const ui = setup(config([clef, beta]), { beforeSet: (ref) => ref === delayedRef ? gate.promise : true })
    edit(ui.settings, clef.displayName)
    change(ui.settings, 'dp-secret', 'staged-token')
    change(ui.settings, 'dp-account', 'staged-account')
    press(ui.settings, 'save')
    await nextTurn()
    const firstWrite = [clef.credentialRef, 'staged-token']
    const bothWrites = [firstWrite, [clef.extraCredentialRef, 'staged-account']]
    const started = externalChange === 'after final write starts' ? bothWrites : [firstWrite]
    assert.deepEqual(ui.sets, started)
    const saved = ui.value()
    const target = saved.providers[0]
    if (externalChange === 'remove' || externalChange === 'after final write starts') ui.publish(config([beta]))
    if (externalChange === 'replace') ui.publish({ ...saved, providers: [{ ...target, baseUrl: 'https://replacement.invalid' }, beta] })
    if (externalChange === 'change reference') ui.publish({ ...saved, providers: [{ ...target, extraCredentialRef: 'TEST_OTHER_ACCOUNT' }, beta] })
    gate.resolve(true)
    await nextTurn()
    if (externalChange === 'none') {
      assert.deepEqual(ui.sets, bothWrites)
      assert.match(text(ui.settings()), /globalSaved/)
    } else {
      assert.deepEqual(ui.sets, started)
      assert.match(text(ui.settings()), /providerChanged|credentialRefChanged/)
      assert.doesNotMatch(text(ui.settings()), /globalSaved/)
    }
  })
}

test('a successful old request does not remember its model for a replacement endpoint', async () => {
  const active = provider('alpha', 'Alpha', 'm1', 'm2')
  const gate = deferred()
  const requests = []
  const ui = setup(config([active, beta], 'alpha', { alpha: 'm1' }), {
    run: (_channel, _route, request) => { requests.push(request); return gate.promise }
  })
  const panel = ui.panel()
  change(panel, 'dp-run-model', 'm2')
  change(panel, 'dp-q-0-instructions', 'Test the selected model')
  pressId(panel, 'dp-run-submit')
  assert.equal(requests[0]?.model, 'm2')
  const latest = config([{ ...active, baseUrl: 'https://replacement.invalid' }, beta], 'alpha', { alpha: 'm1', beta: 'new' })
  ui.publish(latest)
  gate.resolve({ ok: true, value: { answers: [{ id: 'q1', type: 'noul', noul: 0.5 }] } })
  await nextTurn()
  assert.deepEqual(ui.value(), latest)
  assert.equal(ui.mutations.length, 0)
})

for (const outcome of ['pending', 'rejected']) {
  test(`a successful answer is visible and runnable while model memory is ${outcome}`, async () => {
    const active = provider('alpha', 'Alpha', 'm1', 'm2')
    const memory = Promise.withResolvers()
    const ui = setup(config([active], 'alpha', { alpha: 'm1' }), {
      beforeMutate: () => memory.promise,
      run: async () => ({ ok: true, value: { answers: [{ id: 'q1', type: 'noul', noul: 0.5 }] } })
    })
    const panel = ui.panel()
    change(panel, 'dp-run-model', 'm2')
    change(panel, 'dp-q-0-instructions', 'Ready?')
    pressId(panel, 'dp-run-submit')
    await nextTurn()

    let result = resultProps(panel)
    assert.equal(result.running, false)
    assert.equal(result.run.value.answers[0].noul, 0.5)
    assert.equal(byId(panel(), 'dp-run-submit').props['aria-busy'], false)
    assert.equal(text(byId(panel(), 'dp-run-submit')), 'run')

    if (outcome === 'rejected') {
      memory.reject(new Error('best-effort memory failed'))
      await nextTurn()
      result = resultProps(panel)
      assert.equal(result.running, false)
      assert.equal(result.run.value.answers[0].noul, 0.5)
      assert.equal(ui.value().defaultModels.alpha, 'm1')
    }
  })
}

test('a later successful model is remembered after the earlier memory write settles', async () => {
  const active = provider('alpha', 'Alpha', 'm1', 'm2', 'm3')
  const firstWrite = Promise.withResolvers()
  const requestedModels = []
  const writeAttempts = []
  const ui = setup(config([active], 'alpha', { alpha: 'm1' }), {
    beforeMutate: (ops) => {
      writeAttempts.push(ops[0].value.alpha)
      return writeAttempts.length === 1 ? firstWrite.promise : true
    },
    run: async (_channel, _route, request) => {
      requestedModels.push(request.model)
      return { ok: true, value: { answers: [{ id: 'q1', type: 'noul', noul: 0.5 }] } }
    }
  })
  const panel = ui.panel()
  change(panel, 'dp-q-0-instructions', 'Ready?')
  change(panel, 'dp-run-model', 'm2')
  pressId(panel, 'dp-run-submit')
  await nextTurn()
  await nextTurn()
  assert.deepEqual(writeAttempts, ['m2'])

  change(panel, 'dp-run-model', 'm3')
  pressId(panel, 'dp-run-submit')
  await nextTurn()
  assert.equal(resultProps(panel).running, false)
  assert.equal(resultProps(panel).run.value.answers[0].noul, 0.5)
  assert.equal(byId(panel(), 'dp-run-submit').props['aria-busy'], false)
  firstWrite.resolve(true)
  await nextTurn()
  await nextTurn()
  assert.deepEqual(requestedModels, ['m2', 'm3'])
  assert.deepEqual(writeAttempts, ['m2', 'm3'])
  assert.equal(ui.value().defaultModels.alpha, 'm3')
})

test('deleting and recreating an identical provider expires its old model memory', async () => {
  const alphaModels = provider('alpha', 'Alpha', 'm1', 'm2')
  const betaModels = provider('beta', 'Beta', 'b1')
  const initial = config([alphaModels, betaModels], 'alpha', { alpha: 'm1', beta: 'b1' })
  const globalWrite = Promise.withResolvers()
  const memoryAttempts = []
  let writes = 0
  const ui = setup(initial, {
    beforeMutate: (ops) => {
      if (ops[0].path[0] === 'defaultModels') memoryAttempts.push(ops[0].value.alpha)
      return ++writes === 1 ? globalWrite.promise : true
    },
    run: async () => ({ ok: true, value: { answers: [{ id: 'q1', type: 'noul', noul: 0.5 }] } })
  })
  change(ui.settings, 'dp-default-provider', 'beta')
  await nextTurn()
  const panel = ui.panel()
  change(panel, 'dp-q-0-instructions', 'Ready?')
  change(panel, 'dp-run-model', 'm2')
  pressId(panel, 'dp-run-submit')
  await nextTurn()
  ui.publish({ ...initial, providers: [betaModels] })
  panel()
  ui.publish({ ...initial, providers: [provider('alpha', 'Alpha', 'm1', 'm2'), betaModels] })
  panel()
  globalWrite.resolve(true)
  await nextTurn()
  await nextTurn()
  assert.deepEqual(memoryAttempts, [])
  assert.equal(ui.value().defaultModels.alpha, 'm1')
})

test('rerenders and content-equal saves preserve a provider row lifecycle', async () => {
  const alphaModels = provider('alpha', 'Alpha', 'm1', 'm2')
  const betaModels = provider('beta', 'Beta', 'b1')
  const initial = config([alphaModels, betaModels], 'alpha', { alpha: 'm1', beta: 'b1' })
  const globalWrite = Promise.withResolvers()
  const memoryAttempts = []
  let writes = 0
  const ui = setup(initial, {
    beforeMutate: (ops) => {
      if (ops[0].path[0] === 'defaultModels') memoryAttempts.push(ops[0].value.alpha)
      return ++writes === 1 ? globalWrite.promise : true
    },
    run: async () => ({ ok: true, value: { answers: [{ id: 'q1', type: 'noul', noul: 0.5 }] } })
  })
  change(ui.settings, 'dp-default-provider', 'beta')
  await nextTurn()
  const panel = ui.panel()
  change(panel, 'dp-q-0-instructions', 'Ready?')
  change(panel, 'dp-run-model', 'm2')
  pressId(panel, 'dp-run-submit')
  await nextTurn()
  panel()
  panel()
  ui.publish({ ...initial, providers: [provider('alpha', 'Alpha', 'm1', 'm2'), provider('beta', 'Beta', 'b1')] })
  panel()
  globalWrite.resolve(true)
  await nextTurn()
  await nextTurn()
  assert.deepEqual(memoryAttempts, ['m2'])
  assert.equal(ui.value().defaultModels.alpha, 'm2')
})

test('an older queued memory write cannot overwrite the latest successful generation', async () => {
  const active = provider('alpha', 'Alpha', 'm1', 'm2', 'm3')
  const globalWrite = Promise.withResolvers()
  const memoryAttempts = []
  let writes = 0
  const ui = setup(config([active, beta], 'alpha', { alpha: 'm1', beta: 'new' }), {
    queued: true,
    beforeMutate: (ops) => {
      if (ops[0].path[0] === 'defaultModels') memoryAttempts.push(ops[0].value.alpha)
      return ++writes === 1 ? globalWrite.promise : true
    },
    run: async () => ({ ok: true, value: { answers: [{ id: 'q1', type: 'noul', noul: 0.5 }] } })
  })
  change(ui.settings, 'dp-default-provider', 'beta')
  await nextTurn()
  const panel = ui.panel()
  change(panel, 'dp-q-0-instructions', 'Ready?')
  change(panel, 'dp-run-model', 'm2')
  pressId(panel, 'dp-run-submit')
  await nextTurn()
  change(panel, 'dp-run-model', 'm3')
  pressId(panel, 'dp-run-submit')
  await nextTurn()
  globalWrite.resolve(true)
  await nextTurn()
  await nextTurn()
  assert.deepEqual(memoryAttempts, ['m3'])
  assert.equal(ui.value().defaultModels.alpha, 'm3')
  assert.equal(ui.value().defaultProvider, 'beta')
})

test('queued model memories for different providers both commit', async () => {
  const alphaModels = provider('alpha', 'Alpha', 'a1', 'a2')
  const betaModels = provider('beta', 'Beta', 'b1', 'b2')
  const globalWrite = Promise.withResolvers()
  const memoryAttempts = []
  let writes = 0
  const ui = setup(config([alphaModels, betaModels], 'alpha', { alpha: 'a1', beta: 'b1' }), {
    queued: true,
    beforeMutate: (ops) => {
      if (ops[0].path[0] === 'defaultModels') memoryAttempts.push(structuredClone(ops[0].value))
      return ++writes === 1 ? globalWrite.promise : true
    },
    run: async () => ({ ok: true, value: { answers: [{ id: 'q1', type: 'noul', noul: 0.5 }] } })
  })
  change(ui.settings, 'dp-default-provider', 'beta')
  await nextTurn()
  const panel = ui.panel()
  change(panel, 'dp-q-0-instructions', 'Ready?')
  change(panel, 'dp-run-model', 'a2')
  pressId(panel, 'dp-run-submit')
  await nextTurn()
  change(panel, 'dp-run-provider', 'beta')
  change(panel, 'dp-run-model', 'b2')
  pressId(panel, 'dp-run-submit')
  await nextTurn()
  globalWrite.resolve(true)
  await nextTurn()
  await nextTurn()
  assert.deepEqual(memoryAttempts, [{ alpha: 'a2', beta: 'b1' }, { alpha: 'a2', beta: 'b2' }])
  assert.deepEqual(ui.value().defaultModels, { alpha: 'a2', beta: 'b2' })
  assert.equal(ui.value().defaultProvider, 'beta')
})

test('interleaved providers and a third Alpha success keep only each provider\'s latest model', async () => {
  const alphaModels = provider('alpha', 'Alpha', 'a1', 'a2', 'a3', 'a4')
  const betaModels = provider('beta', 'Beta', 'b1', 'b2', 'b3')
  const globalWrite = Promise.withResolvers()
  const memoryAttempts = []
  let writes = 0
  const ui = setup(config([alphaModels, betaModels], 'alpha', { alpha: 'a1', beta: 'b1' }), {
    queued: true,
    beforeMutate: (ops) => {
      if (ops[0].path[0] === 'defaultModels') memoryAttempts.push(structuredClone(ops[0].value))
      return ++writes === 1 ? globalWrite.promise : true
    },
    run: async () => ({ ok: true, value: { answers: [{ id: 'q1', type: 'noul', noul: 0.5 }] } })
  })
  change(ui.settings, 'dp-default-provider', 'beta')
  await nextTurn()
  const panel = ui.panel()
  change(panel, 'dp-q-0-instructions', 'Ready?')
  for (const [providerId, model] of [['alpha', 'a2'], ['beta', 'b2'], ['alpha', 'a3'], ['beta', 'b3'], ['alpha', 'a4']]) {
    change(panel, 'dp-run-provider', providerId)
    change(panel, 'dp-run-model', model)
    pressId(panel, 'dp-run-submit')
    await nextTurn()
  }
  globalWrite.resolve(true)
  await nextTurn()
  await nextTurn()
  assert.deepEqual(memoryAttempts, [{ alpha: 'a1', beta: 'b3' }, { alpha: 'a4', beta: 'b3' }])
  assert.deepEqual(ui.value().defaultModels, { alpha: 'a4', beta: 'b3' })
  assert.equal(ui.value().defaultProvider, 'beta')
})

for (const outcome of ['failure', 'cancellation']) {
  test(`${outcome} does not advance a provider's successful memory generation`, async () => {
    const alphaModels = provider('alpha', 'Alpha', 'a1', 'a2', 'a3')
    const betaModels = provider('beta', 'Beta', 'b1')
    const globalWrite = Promise.withResolvers()
    const memoryAttempts = []
    let writes = 0
    const ui = setup(config([alphaModels, betaModels], 'alpha', { alpha: 'a1', beta: 'b1' }), {
      queued: true,
      beforeMutate: (ops) => {
        if (ops[0].path[0] === 'defaultModels') memoryAttempts.push(ops[0].value.alpha)
        return ++writes === 1 ? globalWrite.promise : true
      },
      run: (_channel, _route, request, signal) => {
        if (request.model === 'a2') return Promise.resolve({ ok: true, value: { answers: [{ id: 'q1', type: 'noul', noul: 0.5 }] } })
        if (outcome === 'failure') return Promise.resolve({ ok: false, error: { code: 'bad-config', message: 'invalid', details: {} } })
        return new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }))
      }
    })
    change(ui.settings, 'dp-default-provider', 'beta')
    await nextTurn()
    const panel = ui.panel()
    change(panel, 'dp-q-0-instructions', 'Ready?')
    change(panel, 'dp-run-model', 'a2')
    pressId(panel, 'dp-run-submit')
    await nextTurn()
    change(panel, 'dp-run-model', 'a3')
    pressId(panel, 'dp-run-submit')
    if (outcome === 'cancellation') pressId(panel, 'dp-run-submit')
    await nextTurn()
    assert.equal(resultProps(panel).run.error.code, outcome === 'failure' ? 'bad-config' : 'cancelled')
    globalWrite.resolve(true)
    await nextTurn()
    await nextTurn()
    assert.deepEqual(memoryAttempts, ['a2'])
    assert.equal(ui.value().defaultModels.alpha, 'a2')
  })
}

test('a successful run still writes a legal model already equal to the saved default', async () => {
  const ui = setup(config([alpha], 'alpha', { alpha: 'old' }), {
    run: async () => ({ ok: true, value: { answers: [{ id: 'q1', type: 'noul', noul: 0.5 }] } })
  })
  const panel = ui.panel()
  change(panel, 'dp-q-0-instructions', 'Ready?')
  pressId(panel, 'dp-run-submit')
  await nextTurn()
  assert.equal(ui.mutations.length, 1)
  assert.deepEqual(ui.mutations[0], [{ op: 'set', path: ['defaultModels'], value: { alpha: 'old' } }])
  assert.equal(ui.value().defaultModels.alpha, 'old')
})

test('an external default model update during a run is not overwritten when the run succeeds', async () => {
  const active = provider('alpha', 'Alpha', 'm1', 'm2', 'm3')
  const pending = Promise.withResolvers()
  const ui = setup(config([active, beta], 'alpha', { alpha: 'm1', beta: 'b1' }), { run: () => pending.promise })
  const panel = ui.panel()
  change(panel, 'dp-q-0-instructions', 'Ready?')
  change(panel, 'dp-run-model', 'm2')
  pressId(panel, 'dp-run-submit')
  // A legitimate external update moves the default while the request is in flight.
  ui.publish(config([active, beta], 'alpha', { alpha: 'm3', beta: 'b1' }))
  pending.resolve({ ok: true, value: { answers: [{ id: 'q1', type: 'noul', noul: 0.5 }] } })
  await nextTurn()
  await nextTurn()
  // The answer stays visible immediately; the stale memory write must not run.
  assert.equal(resultProps(panel).run.value.answers[0].noul, 0.5)
  assert.equal(ui.mutations.length, 0)
  assert.equal(ui.value().defaultModels.alpha, 'm3')
  // A newer run starts from the external value and still remembers its model.
  change(panel, 'dp-run-model', 'm2')
  pressId(panel, 'dp-run-submit')
  await nextTurn()
  await nextTurn()
  assert.equal(ui.value().defaultModels.alpha, 'm2')
  assert.deepEqual(ui.mutations.map(([op]) => op.value.alpha), ['m2'])
})

test('an older panel run that settles after a newer one does not rewrite the default model', async () => {
  const active = provider('alpha', 'Alpha', 'm1', 'm2', 'm3')
  const older = Promise.withResolvers()
  const newer = Promise.withResolvers()
  const requested = []
  const ui = setup(config([active], 'alpha', { alpha: 'm1' }), {
    run: (_channel, _route, request) => {
      requested.push(request.model)
      return request.model === 'm2' ? older.promise : newer.promise
    }
  })
  const panelA = ui.panel()
  const panelB = ui.panel()
  change(panelA, 'dp-q-0-instructions', 'Ready?')
  change(panelA, 'dp-run-model', 'm2')
  change(panelB, 'dp-q-0-instructions', 'Ready?')
  change(panelB, 'dp-run-model', 'm3')
  pressId(panelA, 'dp-run-submit')
  pressId(panelB, 'dp-run-submit')
  assert.deepEqual(requested, ['m2', 'm3'])
  // The newer request settles first and remembers m3.
  newer.resolve({ ok: true, value: { answers: [{ id: 'q1', type: 'noul', noul: 0.7 }] } })
  await nextTurn()
  await nextTurn()
  assert.equal(ui.value().defaultModels.alpha, 'm3')
  // The older request settles later; its stale memory write must be skipped.
  older.resolve({ ok: true, value: { answers: [{ id: 'q1', type: 'noul', noul: 0.3 }] } })
  await nextTurn()
  await nextTurn()
  assert.equal(ui.value().defaultModels.alpha, 'm3')
  assert.deepEqual(ui.mutations.map(([op]) => op.value.alpha), ['m3'])
  // Both panels keep their own successful answers visible.
  assert.equal(resultProps(panelA).run.value.answers[0].noul, 0.3)
  assert.equal(resultProps(panelB).run.value.answers[0].noul, 0.7)
})

test('two panel runs settling in start order remember the newer model', async () => {
  const active = provider('alpha', 'Alpha', 'm1', 'm2', 'm3')
  const older = Promise.withResolvers()
  const newer = Promise.withResolvers()
  const ui = setup(config([active], 'alpha', { alpha: 'm1' }), {
    run: (_channel, _route, request) => request.model === 'm2' ? older.promise : newer.promise
  })
  const panelA = ui.panel()
  const panelB = ui.panel()
  change(panelA, 'dp-q-0-instructions', 'Ready?')
  change(panelA, 'dp-run-model', 'm2')
  change(panelB, 'dp-q-0-instructions', 'Ready?')
  change(panelB, 'dp-run-model', 'm3')
  pressId(panelA, 'dp-run-submit')
  pressId(panelB, 'dp-run-submit')
  older.resolve({ ok: true, value: { answers: [{ id: 'q1', type: 'noul', noul: 0.3 }] } })
  await nextTurn()
  await nextTurn()
  assert.equal(ui.value().defaultModels.alpha, 'm2')
  newer.resolve({ ok: true, value: { answers: [{ id: 'q1', type: 'noul', noul: 0.7 }] } })
  await nextTurn()
  await nextTurn()
  assert.equal(ui.value().defaultModels.alpha, 'm3')
  assert.deepEqual(ui.mutations.map(([op]) => op.value.alpha), ['m2', 'm3'])
})

test('an external default model round trip during a run is not mistaken for an untouched default', async () => {
  const active = provider('alpha', 'Alpha', 'm1', 'm2', 'm3')
  const pending = Promise.withResolvers()
  const ui = setup(config([active, beta], 'alpha', { alpha: 'm1', beta: 'b1' }), { queued: true, run: () => pending.promise })
  const panel = ui.panel()
  change(panel, 'dp-q-0-instructions', 'Ready?')
  change(panel, 'dp-run-model', 'm2')
  pressId(panel, 'dp-run-submit')
  // An external writer moves the default away and back while the request is in flight.
  await ui.form.mutate([{ op: 'set', path: ['defaultModels'], value: { alpha: 'm3', beta: 'b1' } }])
  await ui.form.mutate([{ op: 'set', path: ['defaultModels'], value: { alpha: 'm1', beta: 'b1' } }])
  assert.equal(ui.value().defaultModels.alpha, 'm1')
  pending.resolve({ ok: true, value: { answers: [{ id: 'q1', type: 'noul', noul: 0.5 }] } })
  await nextTurn()
  await nextTurn()
  assert.equal(resultProps(panel).run.value.answers[0].noul, 0.5)
  // The equal final value hides the round trip from a pure value compare; the run must not write.
  assert.equal(ui.mutations.length, 2)
  assert.equal(ui.value().defaultModels.alpha, 'm1')
})

test('an external write equal to the remembered value is not mistaken for the layer\'s own write', async () => {
  const active = provider('alpha', 'Alpha', 'm1', 'm2', 'm3')
  const pending = Promise.withResolvers()
  const ui = setup(config([active], 'alpha', { alpha: 'm1' }), {
    queued: true,
    run: (_channel, _route, request) => request.model === 'm3'
      ? pending.promise
      : Promise.resolve({ ok: true, value: { answers: [{ id: 'q1', type: 'noul', noul: 0.5 }] } })
  })
  const panel = ui.panel()
  change(panel, 'dp-q-0-instructions', 'Ready?')
  change(panel, 'dp-run-model', 'm2')
  pressId(panel, 'dp-run-submit')
  await nextTurn()
  await nextTurn()
  // The coordination layer's own write landed: the default is m2.
  assert.equal(ui.value().defaultModels.alpha, 'm2')
  assert.equal(ui.mutations.length, 1)
  // A newer run starts; an external write lands on that same value while it is in flight.
  change(panel, 'dp-run-model', 'm3')
  pressId(panel, 'dp-run-submit')
  await ui.form.mutate([{ op: 'set', path: ['defaultModels'], value: { alpha: 'm2' } }])
  assert.equal(ui.mutations.length, 2)
  pending.resolve({ ok: true, value: { answers: [{ id: 'q1', type: 'noul', noul: 0.7 }] } })
  await nextTurn()
  await nextTurn()
  assert.equal(resultProps(panel).run.value.answers[0].noul, 0.7)
  // Same value, different origin: the newer run must not overwrite the external write.
  assert.equal(ui.mutations.length, 2)
  assert.equal(ui.value().defaultModels.alpha, 'm2')
})

test('an unrelated external write during a run conservatively skips memory and the next run heals', async () => {
  const active = provider('alpha', 'Alpha', 'm1', 'm2')
  const pending = Promise.withResolvers()
  const initial = { ...config([active], 'alpha', { alpha: 'm1' }), timeoutMs: 30000 }
  const ui = setup(initial, { queued: true, run: () => pending.promise })
  const panel = ui.panel()
  change(panel, 'dp-q-0-instructions', 'Ready?')
  change(panel, 'dp-run-model', 'm2')
  pressId(panel, 'dp-run-submit')
  // An external write that never touches defaultModels still advances the revision.
  await ui.form.mutate([{ op: 'set', path: ['timeoutMs'], value: 41000 }])
  pending.resolve({ ok: true, value: { answers: [{ id: 'q1', type: 'noul', noul: 0.5 }] } })
  await nextTurn()
  await nextTurn()
  // Best-effort boundary: an unexplained revision, even from an unrelated field, makes this
  // run skip its memory write rather than risk overwriting an external update.
  assert.equal(ui.mutations.length, 1)
  assert.equal(ui.value().defaultModels.alpha, 'm1')
  assert.equal(ui.value().timeoutMs, 41000)
  // The next successful run starts from the fresh snapshot and remembers normally.
  pressId(panel, 'dp-run-submit')
  await nextTurn()
  await nextTurn()
  assert.equal(ui.value().defaultModels.alpha, 'm2')
  assert.equal(ui.mutations.length, 2)
})

test('a refused model memory write neither commits nor blocks the next successful run', async () => {
  const active = provider('alpha', 'Alpha', 'm1', 'm2', 'm3')
  let refused = false
  const ui = setup(config([active], 'alpha', { alpha: 'm1' }), {
    queued: true,
    beforeMutate: () => {
      if (refused) return true
      refused = true
      return false
    },
    run: async () => ({ ok: true, value: { answers: [{ id: 'q1', type: 'noul', noul: 0.5 }] } })
  })
  const panel = ui.panel()
  change(panel, 'dp-q-0-instructions', 'Ready?')
  change(panel, 'dp-run-model', 'm2')
  pressId(panel, 'dp-run-submit')
  await nextTurn()
  await nextTurn()
  assert.equal(ui.mutations.length, 1)
  assert.equal(ui.value().defaultModels.alpha, 'm1')
  change(panel, 'dp-run-model', 'm3')
  pressId(panel, 'dp-run-submit')
  await nextTurn()
  await nextTurn()
  assert.equal(ui.mutations.length, 2)
  assert.equal(ui.value().defaultModels.alpha, 'm3')
})

test('queued panels settling out of order still keep the newer run\'s model', async () => {
  const active = provider('alpha', 'Alpha', 'm1', 'm2', 'm3')
  const older = Promise.withResolvers()
  const newer = Promise.withResolvers()
  const ui = setup(config([active], 'alpha', { alpha: 'm1' }), {
    queued: true,
    run: (_channel, _route, request) => request.model === 'm2' ? older.promise : newer.promise
  })
  const panelA = ui.panel()
  const panelB = ui.panel()
  change(panelA, 'dp-q-0-instructions', 'Ready?')
  change(panelA, 'dp-run-model', 'm2')
  change(panelB, 'dp-q-0-instructions', 'Ready?')
  change(panelB, 'dp-run-model', 'm3')
  pressId(panelA, 'dp-run-submit')
  pressId(panelB, 'dp-run-submit')
  newer.resolve({ ok: true, value: { answers: [{ id: 'q1', type: 'noul', noul: 0.7 }] } })
  await nextTurn()
  await nextTurn()
  assert.equal(ui.value().defaultModels.alpha, 'm3')
  older.resolve({ ok: true, value: { answers: [{ id: 'q1', type: 'noul', noul: 0.3 }] } })
  await nextTurn()
  await nextTurn()
  assert.equal(ui.value().defaultModels.alpha, 'm3')
  assert.deepEqual(ui.mutations.map(([op]) => op.value.alpha), ['m3'])
  assert.equal(resultProps(panelA).run.value.answers[0].noul, 0.3)
  assert.equal(resultProps(panelB).run.value.answers[0].noul, 0.7)
})

test('a failed adjacent run keeps its failure state and does not schedule model memory', async () => {
  const ui = setup(config([alpha]), {
    run: async () => ({ ok: false, error: { code: 'bad-config', message: 'invalid', details: {} } })
  })
  const panel = ui.panel()
  change(panel, 'dp-q-0-instructions', 'Ready?')
  pressId(panel, 'dp-run-submit')
  await nextTurn()
  assert.equal(resultProps(panel).running, false)
  assert.equal(resultProps(panel).run.error.code, 'bad-config')
  assert.equal(byId(panel(), 'dp-run-submit').props['aria-busy'], false)
  assert.equal(ui.mutations.length, 0)
})

test('cancelling an adjacent run still surfaces cancellation and ends the running state', async () => {
  const ui = setup(config([alpha]), {
    run: (_channel, _route, _request, signal) => new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
    })
  })
  const panel = ui.panel()
  change(panel, 'dp-q-0-instructions', 'Ready?')
  pressId(panel, 'dp-run-submit')
  pressId(panel, 'dp-run-submit')
  await nextTurn()
  assert.equal(resultProps(panel).running, false)
  assert.equal(resultProps(panel).run.error.code, 'cancelled')
  assert.equal(byId(panel(), 'dp-run-submit').props['aria-busy'], false)
  assert.equal(ui.mutations.length, 0)
})

for (const action of ['global default', 'clear credential']) {
  test(`${action} reports success while an editor is open and clears it on cancel`, async () => {
    const ui = setup(config([alpha, beta]), { configured: [alpha.credentialRef] })
    await nextTurn()
    edit(ui.settings, 'Alpha')
    change(ui.settings, 'dp-name', 'Alpha draft')
    const notice = action === 'global default' ? /globalSaved/ : /credentialCleared/
    if (action === 'global default') change(ui.settings, 'dp-default-provider', 'beta')
    else press(ui.settings, 'clearCredential')
    await nextTurn()
    if (action === 'global default') assert.equal(ui.value().defaultProvider, 'beta')
    else assert.deepEqual(ui.unsets, [alpha.credentialRef])
    assert.equal(field(ui.settings, 'dp-name'), 'Alpha draft')
    assert.match(text(ui.settings()), notice)
    press(ui.settings, 'cancel')
    assert.doesNotMatch(text(ui.settings()), notice)
  })
}

test('clearing a saved credential reports success while preserving a newly staged key', async () => {
  const gate = deferred()
  const ui = setup(config([alpha, beta]), { configured: [alpha.credentialRef], beforeUnset: () => gate.promise })
  await nextTurn()
  assert.match(text(row(ui.settings(), 'Alpha')), /credStored/)
  edit(ui.settings, 'Alpha')
  press(ui.settings, 'clearCredential')
  await nextTurn()
  assert.deepEqual(ui.unsets, [alpha.credentialRef])
  change(ui.settings, 'dp-secret', 'new-staged-key')
  gate.resolve(true)
  await nextTurn()
  ui.settings()
  await nextTurn()
  assert.match(text(row(ui.settings(), 'Alpha')), /credUnset/)
  assert.equal(field(ui.settings, 'dp-secret'), 'new-staged-key')
  assert.deepEqual(ui.sets, [])
  assert.match(text(ui.settings()), /credentialCleared/)
  press(ui.settings, 'cancel')
  assert.doesNotMatch(text(ui.settings()), /credentialCleared/)
})

test('credential retry closes an editor whose display name was restored to the saved value', async () => {
  let attempts = 0
  const ui = setup(config([alpha]), { beforeSet: () => ++attempts > 1 })
  edit(ui.settings, 'Alpha')
  change(ui.settings, 'dp-name', '  Alpha  ')
  change(ui.settings, 'dp-secret', 'staged-key')
  press(ui.settings, 'save')
  await nextTurn()
  assert.equal(ui.value().providers[0].displayName, 'Alpha')
  assert.deepEqual(ui.sets, [[alpha.credentialRef, 'staged-key']])
  change(ui.settings, 'dp-name', 'Changed')
  change(ui.settings, 'dp-name', '  Alpha  ')
  pressId(ui.settings, 'dp-retry-credential-save')
  await nextTurn()
  assert.equal(ui.mutations.length, 1)
  assert.equal(ui.value().providers[0].displayName, 'Alpha')
  assert.deepEqual(ui.sets, [[alpha.credentialRef, 'staged-key'], [alpha.credentialRef, 'staged-key']])
  assert.equal(field(ui.settings, 'dp-name'), undefined)
  assert.equal(byId(ui.settings(), 'dp-retry-credential-save'), undefined)
  assert.match(text(ui.settings()), /globalSaved/)
})

for (const scenario of ['', ' with an invalid draft', ' after restoring the original reference', ' after clearing the pending account']) {
  test(`Clef retries only the newer account after token success${scenario}`, async () => {
    const editName = scenario === ' with an invalid draft'
    const replaceRef = scenario === ' after restoring the original reference'
    const clearAccount = scenario === ' after clearing the pending account'
    const clef = { ...provider('clef-local', 'Clef local', 'one'), kind: 'clef', credentialRef: 'TEST_CLEF_TOKEN', extraCredentialRef: 'TEST_CLEF_ACCOUNT' }
    const gate = deferred()
    const initial = config([clef])
    let writes = 0
    const ui = setup(initial, { beforeSet: () => {
      writes++
      if (writes <= 2) return false
      return writes === 4 ? gate.promise : true
    } })
    const token = [clef.credentialRef, 'staged-token']
    const account = [clef.extraCredentialRef, 'staged-account']
    const failed = () => byId(ui.settings(), 'dp-credential-save-failed')
    edit(ui.settings, clef.displayName)
    change(ui.settings, 'dp-secret', token[1])
    change(ui.settings, 'dp-account', account[1])
    press(ui.settings, 'save')
    await nextTurn()
    assert.deepEqual(ui.sets, [token, account])
    assert.match(text(failed()), /TEST_CLEF_TOKEN/)
    assert.match(text(failed()), /TEST_CLEF_ACCOUNT/)
    pressId(ui.settings, 'dp-retry-credential-save')
    await nextTurn()
    assert.deepEqual(ui.sets, [token, account, token, account])
    assert.equal(field(ui.settings, 'dp-secret'), '')
    change(ui.settings, 'dp-account', clearAccount ? '' : 'newer-account')
    if (editName) change(ui.settings, 'dp-name', '')
    const saved = ui.value()
    if (replaceRef) {
      assert.match(text(failed()), /TEST_CLEF_ACCOUNT/)
      assert.doesNotMatch(text(failed()), /TEST_CLEF_TOKEN/)
      ui.publish({ ...saved, providers: [{ ...saved.providers[0], extraCredentialRef: 'TEST_REPLACEMENT_ACCOUNT' }] })
    }
    gate.resolve(false)
    await nextTurn()
    if (replaceRef) {
      assert.match(text(ui.settings()), /credentialRefChanged/)
      assert.deepEqual(ui.sets, [token, account, token, account])
      ui.publish(saved)
    }
    if (clearAccount) {
      assert.equal(field(ui.settings, 'dp-account'), '')
      assert.match(text(failed()), /TEST_CLEF_ACCOUNT/)
      assert.doesNotMatch(text(failed()), /TEST_CLEF_TOKEN/)
      assert.equal(byId(ui.settings(), 'dp-retry-credential-save')?.props.disabled, true)
      assert.deepEqual(ui.sets, [token, account, token, account])
      change(ui.settings, 'dp-account', 'newer-account')
    }
    assert.equal(field(ui.settings, 'dp-account'), 'newer-account')
    assert.equal(field(ui.settings, 'dp-secret'), '')
    assert.match(text(failed()), /TEST_CLEF_ACCOUNT/)
    assert.doesNotMatch(text(failed()), /TEST_CLEF_TOKEN/)
    pressId(ui.settings, 'dp-retry-credential-save')
    await nextTurn()
    assert.deepEqual(ui.sets, [token, account, token, account, [clef.extraCredentialRef, 'newer-account']])
    assert.equal(failed(), undefined)
    assert.equal(byId(ui.settings(), 'dp-retry-credential-save'), undefined)
    assert.equal(ui.mutations.length, 1)
    assert.equal(ui.value().providers[0].displayName, clef.displayName)
    if (editName) {
      assert.equal(field(ui.settings, 'dp-name'), '')
      assert.equal(field(ui.settings, 'dp-account'), '')
      assert.doesNotMatch(text(ui.settings()), /globalSaved/)
    }
  })
}

for (const { scenario, beforeAccount, finalValue } of [
  { scenario: 'edited while pending', finalValue: 'newer-account' },
  { scenario: 'edited then restored while pending', finalValue: 'staged-account' },
  { scenario: 'cleared while pending', finalValue: '' },
  { scenario: 'edited before dispatch', beforeAccount: true, finalValue: 'newer-account' }
]) {
  for (const retry of [false, true]) {
    const restored = finalValue === 'staged-account'
    test(`Clef ${retry ? 'retry' : 'save'} ${restored ? 'does not resend' : 'keeps the unsaved value of'} Account ${scenario}`, async () => {
      const clef = { ...provider('clef-local', 'Clef local', 'one'), kind: 'clef', credentialRef: 'TEST_CLEF_TOKEN', extraCredentialRef: 'TEST_CLEF_ACCOUNT' }
      const gate = deferred()
      const token = [clef.credentialRef, 'staged-token']
      const account = [clef.extraCredentialRef, 'staged-account']
      const firstWrites = retry ? [token, account] : []
      let writes = 0
      const ui = setup(config([clef]), { beforeSet: () => {
        writes++
        if (writes <= firstWrites.length) return false
        return writes === firstWrites.length + (beforeAccount ? 1 : 2) ? gate.promise : true
      } })
      edit(ui.settings, clef.displayName)
      change(ui.settings, 'dp-secret', token[1])
      change(ui.settings, 'dp-account', account[1])
      press(ui.settings, 'save')
      await nextTurn()
      if (retry) {
        assert.deepEqual(ui.sets, firstWrites)
        assert.match(text(byId(ui.settings(), 'dp-credential-save-failed')), /TEST_CLEF_TOKEN.*TEST_CLEF_ACCOUNT/)
        pressId(ui.settings, 'dp-retry-credential-save')
        await nextTurn()
      }
      const expectedWrites = beforeAccount ? [...firstWrites, token] : [...firstWrites, token, account]
      assert.deepEqual(ui.sets, expectedWrites)
      change(ui.settings, 'dp-account', 'intermediate-account')
      change(ui.settings, 'dp-account', finalValue)
      if (restored) change(ui.settings, 'dp-name', 'Later Clef')
      gate.resolve(true)
      await nextTurn()
      assert.deepEqual(ui.sets, expectedWrites)
      assert.equal(ui.mutations.length, 1)
      assert.equal(field(ui.settings, 'dp-secret'), '')
      if (!restored) assert.equal(field(ui.settings, 'dp-account'), finalValue)
      const tree = ui.settings()
      const failed = byId(tree, 'dp-credential-save-failed')
      if (!restored) assert.match(text(tree), /credentialInputsUnsaved/)
      assert.doesNotMatch(text(tree), /globalSaved/)
      assert.deepEqual(ui.unsets, [])
      if (retry && beforeAccount) {
        assert.match(text(failed), /TEST_CLEF_ACCOUNT/)
        assert.doesNotMatch(text(failed), /TEST_CLEF_TOKEN/)
        pressId(ui.settings, 'dp-retry-credential-save')
        await nextTurn()
        assert.deepEqual(ui.sets, [...expectedWrites, [clef.extraCredentialRef, finalValue]])
        assert.equal(ui.mutations.length, 1)
      }
      assert.equal(text(byId(ui.settings(), 'dp-credential-save-failed')), '')
      assert.equal(byId(ui.settings(), 'dp-retry-credential-save'), undefined)
      if (restored) {
        assert.equal(field(ui.settings, 'dp-name'), 'Later Clef')
        press(ui.settings, 'save')
        await nextTurn()
        assert.equal(ui.value().providers[0].displayName, 'Later Clef')
        assert.deepEqual(ui.sets, expectedWrites)
      }
    })
  }
}

test('Clef save records the rejected Token before Account settles and can retry it after target drift', async () => {
  const clef = { ...provider('clef-local', 'Clef local', 'one'), kind: 'clef', credentialRef: 'TEST_CLEF_TOKEN', extraCredentialRef: 'TEST_CLEF_ACCOUNT' }
  const gate = deferred()
  const token = [clef.credentialRef, 'staged-token']
  const account = [clef.extraCredentialRef, 'staged-account']
  let writes = 0
  const ui = setup(config([clef]), { beforeSet: () => {
    writes++
    if (writes === 1) return false
    return writes === 2 ? gate.promise : true
  } })
  const failureText = () => text(byId(ui.settings(), 'dp-credential-save-failed'))
  edit(ui.settings, clef.displayName)
  change(ui.settings, 'dp-secret', token[1])
  change(ui.settings, 'dp-account', account[1])
  press(ui.settings, 'save')
  await nextTurn()
  assert.deepEqual(ui.sets, [token, account])
  const whileAccountPending = failureText()
  const saved = ui.value()
  ui.publish({ ...saved, providers: [{ ...saved.providers[0], extraCredentialRef: 'TEST_REPLACEMENT_ACCOUNT' }] })
  gate.resolve(true)
  await nextTurn()
  assert.match(text(ui.settings()), /credentialRefChanged/)
  const driftedRetry = byId(ui.settings(), 'dp-retry-credential-save')
  if (driftedRetry && !driftedRetry.props.disabled) {
    click(driftedRetry)
    await nextTurn()
  }
  assert.deepEqual(ui.sets, [token, account])
  ui.publish(saved)
  assert.equal(field(ui.settings, 'dp-secret'), token[1])
  assert.equal(field(ui.settings, 'dp-account'), '')
  assert.match(failureText(), /TEST_CLEF_TOKEN/, 'Token failure must survive target drift')
  assert.doesNotMatch(failureText(), /TEST_CLEF_ACCOUNT/)
  pressId(ui.settings, 'dp-retry-credential-save')
  await nextTurn()
  assert.deepEqual(ui.sets, [token, account, token])
  assert.equal(ui.mutations.length, 1)
  assert.equal(byId(ui.settings(), 'dp-retry-credential-save'), undefined)
  assert.equal(failureText(), '')
  assert.match(whileAccountPending, /TEST_CLEF_TOKEN/, 'Token rejection must appear while Account is pending')
  assert.doesNotMatch(whileAccountPending, /TEST_CLEF_ACCOUNT/)
})

const clefForRetry = { ...provider('clef-local', 'Clef local', 'one'), kind: 'clef', credentialRef: 'TEST_CLEF_TOKEN', extraCredentialRef: 'TEST_CLEF_ACCOUNT' }
const clefToken = [clefForRetry.credentialRef, 'staged-token']
const clefAccount = [clefForRetry.extraCredentialRef, 'staged-account']

function submitClefCredentials(ui) {
  edit(ui.settings, clefForRetry.displayName)
  change(ui.settings, 'dp-secret', clefToken[1])
  change(ui.settings, 'dp-account', clefAccount[1])
  press(ui.settings, 'save')
}

for (const retry of [false, true]) {
  test(`Clef ${retry ? 'retry' : 'save'} preserves a new Token entered while Account is pending`, async () => {
    const gate = deferred()
    const initialWrites = retry ? [clefToken, clefAccount] : []
    let writes = 0
    const ui = setup(config([clefForRetry]), { beforeSet: () => {
      writes++
      if (writes <= initialWrites.length) return false
      return writes === initialWrites.length + 2 ? gate.promise : true
    } })
    submitClefCredentials(ui)
    await nextTurn()
    if (retry) {
      assert.deepEqual(ui.sets, initialWrites)
      pressId(ui.settings, 'dp-retry-credential-save')
      await nextTurn()
    }
    const expected = [...initialWrites, clefToken, clefAccount]
    assert.deepEqual(ui.sets, expected)
    assert.equal(field(ui.settings, 'dp-secret'), '')
    change(ui.settings, 'dp-secret', 'new-token')
    gate.resolve(true)
    await nextTurn()
    assert.deepEqual(ui.sets, expected)
    assert.equal(field(ui.settings, 'dp-secret'), 'new-token')
    assert.equal(field(ui.settings, 'dp-account'), '')
    assert.match(text(ui.settings()), /credentialInputsUnsaved/)
    assert.doesNotMatch(text(ui.settings()), /globalSaved/)
    assert.equal(byId(ui.settings(), 'dp-credential-save-failed'), undefined)
    press(ui.settings, 'save')
    await nextTurn()
    assert.deepEqual(ui.sets, [...expected, [clefForRetry.credentialRef, 'new-token']])
  })
}

for (const action of ['save', 'retry']) {
  test(`Clef partial ${action} retains the earlier failure of an empty Account`, async () => {
    let writes = 0
    const ui = setup(config([clefForRetry]), { beforeSet: () => ++writes > 2 })
    const retryId = 'dp-retry-credential-save'
    const failed = () => text(byId(ui.settings(), 'dp-credential-save-failed'))
    submitClefCredentials(ui)
    await nextTurn()
    assert.deepEqual(ui.sets, [clefToken, clefAccount])
    assert.match(failed(), /TEST_CLEF_TOKEN.*TEST_CLEF_ACCOUNT/)
    change(ui.settings, 'dp-account', '')
    if (action === 'save') press(ui.settings, 'save')
    else pressId(ui.settings, retryId)
    await nextTurn()
    assert.deepEqual(ui.sets, [clefToken, clefAccount, clefToken])
    assert.equal(field(ui.settings, 'dp-secret'), '')
    assert.equal(field(ui.settings, 'dp-account'), '')
    assert.match(failed(), /TEST_CLEF_ACCOUNT/)
    assert.doesNotMatch(failed(), /TEST_CLEF_TOKEN/)
    assert.equal(byId(ui.settings(), retryId)?.props.disabled, true)
    change(ui.settings, 'dp-account', 'new-account')
    const saved = ui.value()
    ui.publish({ ...saved, providers: [{ ...saved.providers[0], extraCredentialRef: 'TEST_REPLACEMENT_ACCOUNT' }] })
    pressId(ui.settings, retryId)
    await nextTurn()
    assert.deepEqual(ui.sets, [clefToken, clefAccount, clefToken])
    assert.match(text(ui.settings()), /credentialRefChanged/)
    ui.publish(saved)
    assert.equal(field(ui.settings, 'dp-account'), 'new-account')
    pressId(ui.settings, retryId)
    await nextTurn()
    assert.deepEqual(ui.sets, [clefToken, clefAccount, clefToken, [clefForRetry.extraCredentialRef, 'new-account']])
    assert.equal(ui.mutations.length, action === 'save' ? 2 : 1)
    assert.deepEqual(ui.unsets, [])
    assert.equal(byId(ui.settings(), retryId), undefined)
    assert.equal(failed(), '')
  })
}

for (const tokenFailed of [false, true]) {
  test(`Clef save without credential inputs keeps ${tokenFailed ? 'both failures' : 'the sole failure'}`, async () => {
    let writes = 0
    const ui = setup(config([clefForRetry]), { beforeSet: () => {
      writes++
      return writes > 2 || (writes === 1 && !tokenFailed)
    } })
    const retryId = 'dp-retry-credential-save'
    const failed = () => text(byId(ui.settings(), 'dp-credential-save-failed'))
    submitClefCredentials(ui)
    await nextTurn()
    assert.deepEqual(ui.sets, [clefToken, clefAccount])
    if (tokenFailed) change(ui.settings, 'dp-secret', '')
    change(ui.settings, 'dp-account', '')
    assert.equal(byId(ui.settings(), retryId)?.props.disabled, true)
    press(ui.settings, 'save')
    await nextTurn()
    assert.deepEqual(ui.sets, [clefToken, clefAccount])
    assert.equal(ui.mutations.length, 2)
    assert.equal(field(ui.settings, 'dp-secret'), '')
    assert.equal(field(ui.settings, 'dp-account'), '')
    assert.match(failed(), /TEST_CLEF_ACCOUNT/)
    assert.equal(failed().includes(clefToken[0]), tokenFailed)
    assert.equal(byId(ui.settings(), retryId)?.props.disabled, true)
    assert.doesNotMatch(text(ui.settings()), /globalSaved/)
    assert.deepEqual(ui.unsets, [])
  })
}

for (const [id, path, value] of [['dp-default-provider', 'defaultProvider', 'beta'], ['dp-timeout', 'timeoutMs', 19000]]) {
  for (const action of ['open', 'switch', 'close']) {
    for (const accepted of [false, true]) {
      test(`global ${path} ${accepted ? 'success stays dismissed' : 'refusal remains visible'} after editor ${action}`, async () => {
        const gate = deferred()
        const initial = { ...config([alpha, beta]), timeoutMs: 18000 }
        const ui = setup(initial, { beforeMutate: () => gate.promise })
        if (action !== 'open') edit(ui.settings, 'Alpha')
        change(ui.settings, id, String(value))
        if (path === 'timeoutMs') byId(ui.settings(), id).props.onBlur({ target: { value: String(value) } })
        await nextTurn()
        assert.deepEqual(ui.mutations, [[{ op: 'set', path: [path], value }]])
        if (action === 'close') press(ui.settings, 'cancel')
        else {
          edit(ui.settings, 'Beta')
          change(ui.settings, 'dp-name', 'Beta draft')
        }
        assert.doesNotMatch(text(ui.settings()), /saveRefused|globalSaved/)
        gate.resolve(accepted)
        await nextTurn()
        assert.deepEqual(ui.value(), accepted ? { ...initial, [path]: value } : initial)
        assert.equal(field(ui.settings, 'dp-name'), action === 'close' ? undefined : 'Beta draft')
        assert.doesNotMatch(text(ui.settings()), /globalSaved/)
        if (accepted) assert.doesNotMatch(text(ui.settings()), /saveRefused/)
        else assert.match(text(ui.settings()), /saveRefused/)
      })
    }
  }
}

for (const action of ['stay', 'switch']) {
  test(`provider save refusal preserves credential recovery for the same target (${action})`, async () => {
    const gate = deferred()
    let mutations = 0
    let writes = 0
    const ui = setup(config([alpha, beta]), {
      beforeMutate: () => ++mutations === 2 ? gate.promise : true,
      beforeSet: () => ++writes > 1
    })
    const failed = () => byId(ui.settings(), 'dp-credential-save-failed')
    const retry = 'dp-retry-credential-save'
    edit(ui.settings, 'Alpha')
    change(ui.settings, 'dp-name', 'Saved Alpha')
    change(ui.settings, 'dp-secret', 'staged-key')
    press(ui.settings, 'save')
    await nextTurn()
    assert.match(text(failed()), /TEST_ALPHA_KEY/)
    change(ui.settings, 'dp-name', 'Unsaved Alpha')
    press(ui.settings, 'save')
    await nextTurn()
    assert.equal(ui.mutations.length, 2)
    if (action === 'switch') {
      edit(ui.settings, 'Beta')
      change(ui.settings, 'dp-secret', 'beta-draft')
    }
    gate.resolve(false)
    await nextTurn()
    assert.equal(ui.value().providers[0].displayName, 'Saved Alpha')
    assert.deepEqual(ui.sets, [[alpha.credentialRef, 'staged-key']])
    if (action === 'switch') {
      assert.equal(field(ui.settings, 'dp-name'), 'Beta')
      assert.equal(field(ui.settings, 'dp-secret'), 'beta-draft')
      assert.doesNotMatch(text(ui.settings()), /saveRefused/)
      assert.equal(failed(), undefined)
      assert.equal(byId(ui.settings(), retry), undefined)
    } else {
      assert.equal(field(ui.settings, 'dp-name'), 'Unsaved Alpha')
      assert.equal(field(ui.settings, 'dp-secret'), 'staged-key')
      assert.match(text(ui.settings()), /saveRefused/)
      assert.match(text(failed()), /TEST_ALPHA_KEY/)
      pressId(ui.settings, retry)
      await nextTurn()
      assert.deepEqual(ui.sets, [[alpha.credentialRef, 'staged-key'], [alpha.credentialRef, 'staged-key']])
      assert.equal(ui.mutations.length, 2)
      assert.equal(field(ui.settings, 'dp-name'), 'Unsaved Alpha')
      assert.equal(field(ui.settings, 'dp-secret'), '')
      assert.equal(failed(), undefined)
      assert.equal(byId(ui.settings(), retry), undefined)
    }
  })
}

const modelControl = (render, label, index) => [...elements(render())].find((node) => node.props['aria-label'] === `${label} ${index}`)
function replaceEditorModel(render, index, id, label = id) {
  const rowCount = [...elements(render())].filter((node) => node.props.title === 'removeModel').length
  click(modelControl(render, 'removeModel', index))
  press(render, 'addModel')
  modelControl(render, 'modelId', rowCount).props.onChange({ target: { value: id } })
  modelControl(render, 'modelName', rowCount).props.onChange({ target: { value: label } })
}

for (const defaultProvider of ['main', '']) {
  test(`manual panel ignores an empty legacy provider ID (saved default: ${defaultProvider || 'none'})`, async () => {
    const legacy = provider('', 'Legacy', 'shared')
    const main = provider('main', 'Main', 'shared', 'second')
    const initial = config([legacy, main], defaultProvider, { '': 'shared', main: 'second' })
    const requests = []
    const ui = setup(initial, { run: async (_channel, _route, request) => {
      requests.push(request)
      return { ok: true, value: { answers: [{ id: 'q1', type: 'noul', noul: 0.5 }] } }
    } })
    const panel = ui.panel()
    const picker = byId(panel(), 'dp-run-provider')
    assert.equal(picker.props.value, 'main')
    assert.deepEqual([...elements(picker)].filter((node) => node.type === 'option').map(text), ['Main'])
    assert.equal(field(panel, 'dp-run-model'), 'second')
    change(panel, 'dp-q-0-instructions', 'Ready?')
    pressId(panel, 'dp-run-submit')
    await nextTurn()
    assert.deepEqual(requests.map(({ provider, model }) => [provider, model]), [['main', 'second']])
    assert.equal(ui.hostValue().defaultModels.main, 'second')
    assert.ok(row(ui.settings(), 'Legacy'))
    pressId(ui.settings, 'dp-dup-apply')
    await nextTurn()
    assert.deepEqual(ui.hostValue().providers, [main])
  })
}

test('a panel with only invalid legacy provider IDs cannot send a request', async () => {
  const providers = [provider('', 'Legacy', 'one'), provider('UPPER', 'Invalid', 'two')]
  const requests = []
  const ui = setup(config(providers, 'UPPER'), { run: async (...args) => { requests.push(args); return { ok: false } } })
  const panel = ui.panel()
  change(panel, 'dp-q-0-instructions', 'Ready?')
  const submit = byId(panel(), 'dp-run-submit')
  assert.equal(submit.props.disabled, true)
  // Even a stale click must not let the Host infer a different provider.
  submit.props.onClick()
  await nextTurn()
  assert.deepEqual(requests, [])
  assert.deepEqual(ui.mutations, [])
})

test('saving a same-ID same-label replacement expires the staged Agent check', async () => {
  const initial = { ...config([alpha, beta]), agentCallsEnabled: true }
  const ui = setup(initial, { queued: true })
  setAgentCheck(ui.settings, 0, true)
  assert.equal(agentSaveButton(ui.settings).props.disabled, false)
  edit(ui.settings, 'Alpha')
  replaceEditorModel(ui.settings, 1, 'old')
  assert.deepEqual(agentBoxes(ui.settings).map((box) => box.props.checked), [true, false])
  press(ui.settings, 'save')
  await nextTurn()
  assert.deepEqual(ui.hostValue().providers[0].models, alpha.models)
  assert.deepEqual(agentBoxes(ui.settings).map((box) => box.props.checked), [false, false])
  assert.equal(agentSaveButton(ui.settings).props.disabled, true)
  setAgentCheck(ui.settings, 0, true)
  saveAgent(ui.settings)
  await nextTurn()
  assert.deepEqual(ui.hostValue().providers[0].models, [{ ...alpha.models[0], agentEnabled: true }])
})

test('a seen external model removal cannot revive an expired grant draft when the catalog returns', async () => {
  const multi = provider('multi', 'Multi', 'one', 'two')
  const authorized = { ...multi, models: [{ ...multi.models[0], agentEnabled: true }, multi.models[1]] }
  const initial = { ...config([authorized]), agentCallsEnabled: true }
  const ui = setup(initial, { queued: true })
  setAgentCheck(ui.settings, 1, true)
  assert.deepEqual(agentBoxes(ui.settings).map((box) => box.props.checked), [true, true])
  ui.publish({ ...initial, providers: [{ ...authorized, models: authorized.models.slice(0, 1) }] })
  assert.match(text(byId(ui.settings(), 'dp-agent-feedback')), /agentDraftChanged/)
  assert.equal(agentSaveButton(ui.settings).props.disabled, true)
  ui.publish(structuredClone(initial))
  assert.deepEqual(agentBoxes(ui.settings).map((box) => box.props.checked), [true, false])
  assert.equal(agentSaveButton(ui.settings).props.disabled, true)
  assert.deepEqual(ui.mutations, [])
  setAgentCheck(ui.settings, 1, true)
  saveAgent(ui.settings)
  await nextTurn()
  assert.ok(ui.hostValue().providers[0].models.every((model) => model.agentEnabled === true))
})

for (const changeKind of ['added', 'renamed ID']) {
  test(`provider resave preserves a new grant after a model is ${changeKind === 'added' ? 'added' : 'given a new ID'} and credentials fail`, async () => {
    let attempts = 0
    const ui = setup({ ...config([alpha]), agentCallsEnabled: true }, {
      queued: true, beforeSet: () => ++attempts > 1
    })
    edit(ui.settings, 'Alpha')
    const index = changeKind === 'added' ? 2 : 1
    if (changeKind === 'added') press(ui.settings, 'addModel')
    modelControl(ui.settings, 'modelId', index).props.onChange({ target: { value: 'new-id' } })
    change(ui.settings, 'dp-secret', 'synthetic-key')
    press(ui.settings, 'save')
    await nextTurn()
    assert.ok(byId(ui.settings(), 'dp-retry-credential-save'))
    assert.deepEqual(ui.sets, [[alpha.credentialRef, 'synthetic-key']])
    assert.equal(ui.hostValue().providers[0].models[index - 1].id, 'new-id')
    assert.equal(agentBoxes(ui.settings)[index - 1].props.checked, false)
    setAgentCheck(ui.settings, index - 1, true)
    saveAgent(ui.settings)
    await nextTurn()
    assert.equal(ui.hostValue().providers[0].models[index - 1].agentEnabled, true)
    change(ui.settings, 'dp-name', 'Alpha renamed')
    press(ui.settings, 'save')
    await nextTurn()
    assert.equal(ui.hostValue().providers[0].displayName, 'Alpha renamed')
    assert.equal(ui.hostValue().providers[0].models[index - 1].agentEnabled, true)
    assert.equal(agentBoxes(ui.settings)[index - 1].props.checked, true)
    assert.match(text(ui.settings()), /globalSaved/)
  })
}

test('successful credential retry retains an identical-looking model replacement until configuration is saved', async () => {
  const authorized = { ...alpha, models: [{ ...alpha.models[0], agentEnabled: true }] }
  let attempts = 0
  const ui = setup({ ...config([authorized]), agentCallsEnabled: true }, {
    queued: true, beforeSet: () => ++attempts > 1
  })
  edit(ui.settings, 'Alpha')
  change(ui.settings, 'dp-secret', 'synthetic-key')
  press(ui.settings, 'save')
  await nextTurn()
  assert.deepEqual(ui.hostValue().providers[0].models, authorized.models)
  replaceEditorModel(ui.settings, 1, 'old')
  pressId(ui.settings, 'dp-retry-credential-save')
  await nextTurn()
  assert.equal(ui.mutations.length, 1)
  assert.deepEqual(ui.sets, [[alpha.credentialRef, 'synthetic-key'], [alpha.credentialRef, 'synthetic-key']])
  assert.deepEqual(ui.hostValue().providers[0].models, authorized.models)
  assert.equal(byId(ui.settings(), 'dp-retry-credential-save'), undefined)
  assert.equal(field(ui.settings, 'dp-name'), 'Alpha')
  assert.match(text(ui.settings()), /credentialSavedDraftUnsaved/)
  assert.doesNotMatch(text(ui.settings()), /globalSaved/)
  press(ui.settings, 'save')
  await nextTurn()
  assert.equal(ui.mutations.length, 2)
  assert.equal(ui.sets.length, 2)
  assert.deepEqual(ui.hostValue().providers[0].models, alpha.models)
  assert.equal(agentBoxes(ui.settings)[0].props.checked, false)
})

for (const accepted of [true, false]) {
  test(`a global Agent off write ${accepted ? 'preserves a legacy provider list' : 'displays the saved on state after refusal'}`, async () => {
    const legacy = provider('', 'Legacy', 'invalid')
    const duplicate = { ...alpha, displayName: 'Other Alpha' }
    const authorized = { ...alpha, models: [{ ...alpha.models[0], agentEnabled: true }] }
    const initial = { ...config([legacy, authorized, duplicate, beta], 'beta', { beta: 'new' }), agentCallsEnabled: true }
    const ui = setup(initial, { queued: true, beforeMutate: (ops) => accepted || ops[0].path[0] !== 'agentCallsEnabled' })
    setAgentSwitch(ui.settings, false)
    saveAgent(ui.settings)
    await nextTurn()
    assert.deepEqual(ui.mutations, [[{ op: 'set', path: ['agentCallsEnabled'], value: false }]])
    assert.deepEqual(ui.hostValue(), { ...initial, agentCallsEnabled: !accepted })
    assert.equal(agentSwitch(ui.settings).props.checked, false)
    const retryStatus = byId(ui.settings(), 'dp-agent-retry-status')
    assert.equal(text(retryStatus), accepted ? '' : 'agentEffectiveOn')
    assert.deepEqual(agentBoxes(ui.settings).map((box) => box.props.checked), [false, true, false, false])
    const feedback = byId(ui.settings(), 'dp-agent-feedback')
    assert.equal(text(feedback), accepted ? 'agentSaved' : 'saveRefused')
    // An unrelated ordinary write is still rejected against the invalid catalog.
    const timeout = byId(ui.settings(), 'dp-timeout')
    timeout.props.onFocus?.({ target: { value: timeout.props.value } })
    change(ui.settings, 'dp-timeout', '19000')
    byId(ui.settings(), 'dp-timeout').props.onBlur({ target: { value: '19000' } })
    await nextTurn()
    assert.equal(ui.refusals.length, 1)
    assert.deepEqual(ui.hostValue(), { ...initial, agentCallsEnabled: !accepted })
  })
}

// ---- Round-2 review: panel selection, settings defaults, model-ID normalization, duplicate repair ----
const okRun = (requests) => async (_channel, _route, request) => {
  requests.push(request)
  return { ok: true, value: { answers: [{ id: 'q1', type: 'noul', noul: 0.5 }] } }
}
const selectState = (render, id) => {
  const node = byId(render(), id)
  assert.ok(node, `Missing select: ${id}`)
  return {
    value: node.props.value,
    disabled: node.props.disabled,
    options: [...elements(node)].filter((child) => child.type === 'option')
      .map((option) => ({ value: option.props.value, label: text(option) }))
  }
}
const panelView = (render) => ({
  provider: selectState(render, 'dp-run-provider'),
  model: selectState(render, 'dp-run-model')
})
const sharedPair = () => {
  const left = provider('alpha', 'Alpha', 'a', 'shared')
  const right = provider('beta', 'Beta', 'b', 'shared')
  return { left, right, initial: config([left, right], 'alpha', { alpha: 'a', beta: 'b' }) }
}

test('a temporary model choice expires after the settings default leaves and returns to its provider', async () => {
  const { initial } = sharedPair()
  const requests = []
  const ui = setup(initial, { run: okRun(requests) })
  const panel = ui.panel()
  assert.equal(panelView(panel).provider.value, 'alpha')
  assert.deepEqual(panelView(panel).provider.options.map((option) => option.value), ['alpha', 'beta'])
  assert.equal(panelView(panel).model.value, 'a')
  assert.deepEqual(panelView(panel).model.options.map((option) => option.value), ['a', 'shared'])
  // Stage a choice the user never runs.
  change(panel, 'dp-run-model', 'shared')
  assert.equal(panelView(panel).model.value, 'shared')
  // Switch the default through the real settings control to Beta, then back to Alpha.
  change(ui.settings, 'dp-default-provider', 'beta')
  await nextTurn()
  assert.equal(ui.hostValue().defaultProvider, 'beta')
  assert.equal(panelView(panel).provider.value, 'beta')
  assert.equal(panelView(panel).model.value, 'b')
  assert.deepEqual(panelView(panel).model.options.map((option) => option.value), ['b', 'shared'])
  change(ui.settings, 'dp-default-provider', 'alpha')
  await nextTurn()
  assert.equal(ui.hostValue().defaultProvider, 'alpha')
  assert.equal(panelView(panel).provider.value, 'alpha')
  assert.equal(panelView(panel).model.value, 'a')
  change(panel, 'dp-q-0-instructions', 'Ready?')
  pressId(panel, 'dp-run-submit')
  await nextTurn()
  assert.deepEqual(requests.map(({ provider, model }) => [provider, model]), [['alpha', 'a']])
  assert.equal(ui.hostValue().defaultModels.alpha, 'a')
  assert.equal(ui.hostValue().defaultModels.beta, 'b')
})

for (const kind of ['model leaves the catalog', 'provider is removed and recreated']) {
  test(`a temporary model choice cannot revive when its ${kind}`, async () => {
    const { left, right, initial } = sharedPair()
    const requests = []
    const ui = setup(initial, { run: okRun(requests) })
    const panel = ui.panel()
    change(panel, 'dp-run-model', 'shared')
    assert.equal(panelView(panel).model.value, 'shared')
    if (kind === 'model leaves the catalog') {
      const withoutShared = { ...left, models: left.models.filter((model) => model.id !== 'shared') }
      ui.publish(config([withoutShared, right], 'alpha', { alpha: 'a', beta: 'b' }))
      panel()
      assert.equal(panelView(panel).model.value, 'a')
      assert.deepEqual(panelView(panel).model.options.map((option) => option.value), ['a'])
      ui.publish(structuredClone(initial))
      panel()
    } else {
      ui.publish(config([right], 'beta', { alpha: 'a', beta: 'b' }))
      panel()
      assert.equal(panelView(panel).provider.value, 'beta')
      assert.equal(panelView(panel).model.value, 'b')
      ui.publish(structuredClone(initial))
      panel()
    }
    assert.equal(panelView(panel).provider.value, 'alpha')
    assert.equal(panelView(panel).model.value, 'a')
    change(panel, 'dp-q-0-instructions', 'Ready?')
    pressId(panel, 'dp-run-submit')
    await nextTurn()
    assert.deepEqual(requests.map(({ provider, model }) => [provider, model]), [['alpha', 'a']])
    assert.equal(ui.hostValue().defaultModels.alpha, 'a')
    assert.equal(ui.hostValue().defaultModels.beta, 'b')
  })
}

for (const kind of ['model leaves the catalog', 'provider is removed and recreated']) {
  test(`a temporary model choice cannot revive after ${kind} across consecutive notifications without a render`, async () => {
    const { left, right, initial } = sharedPair()
    const requests = []
    const ui = setup(initial, { run: okRun(requests) })
    const panel = ui.panel()
    change(panel, 'dp-run-model', 'shared')
    assert.equal(panelView(panel).model.value, 'shared')
    if (kind === 'model leaves the catalog') {
      const withoutShared = { ...left, models: left.models.filter((model) => model.id !== 'shared') }
      ui.publish(config([withoutShared, right], 'alpha', { alpha: 'a', beta: 'b' }))
      ui.publish(structuredClone(initial))
    } else {
      ui.publish(config([right], 'beta', { alpha: 'a', beta: 'b' }))
      ui.publish(structuredClone(initial))
    }
    panel()
    assert.equal(panelView(panel).provider.value, 'alpha')
    assert.equal(panelView(panel).model.value, 'a')
    change(panel, 'dp-q-0-instructions', 'Ready?')
    pressId(panel, 'dp-run-submit')
    await nextTurn()
    assert.deepEqual(requests.map(({ provider, model }) => [provider, model]), [['alpha', 'a']])
    assert.equal(ui.hostValue().defaultModels.alpha, 'a')
    assert.equal(ui.hostValue().defaultModels.beta, 'b')
  })
}
test('manual provider switching and unrelated same-provider updates keep the expected selections', async () => {
  const { initial } = sharedPair()
  const requests = []
  const ui = setup(initial, { run: okRun(requests) })
  const panel = ui.panel()
  change(panel, 'dp-run-model', 'shared')
  change(panel, 'dp-run-provider', 'beta')
  assert.equal(panelView(panel).provider.value, 'beta')
  assert.equal(panelView(panel).model.value, 'b')
  change(panel, 'dp-run-provider', 'alpha')
  assert.equal(panelView(panel).provider.value, 'alpha')
  assert.equal(panelView(panel).model.value, 'a')
  // A temporary choice on the still-effective provider survives content-equal and unrelated updates.
  change(panel, 'dp-run-model', 'shared')
  ui.publish(structuredClone(initial))
  panel()
  assert.equal(panelView(panel).model.value, 'shared')
  ui.publish({ ...structuredClone(initial), timeoutMs: 12000 })
  panel()
  assert.equal(panelView(panel).provider.value, 'alpha')
  assert.equal(panelView(panel).model.value, 'shared')
  change(panel, 'dp-q-0-instructions', 'Ready?')
  pressId(panel, 'dp-run-submit')
  await nextTurn()
  assert.deepEqual(requests.map(({ provider, model }) => [provider, model]), [['alpha', 'shared']])
  assert.equal(ui.hostValue().defaultModels.alpha, 'shared')
  assert.equal(ui.hostValue().defaultModels.beta, 'b')
})

for (const [savedDefault, expectedTarget] of [['', 'alpha'], ['alpha', 'alpha'], ['beta', 'beta']]) {
  test(`editing Beta's display name preserves the saved default (${savedDefault || 'explicitly empty'}) and panel target`, async () => {
    const initial = config([alpha, beta], savedDefault, { alpha: 'old', beta: 'new' })
    const requests = []
    const ui = setup(initial, { run: okRun(requests) })
    const panel = ui.panel()
    assert.equal(panelView(panel).provider.value, expectedTarget)
    edit(ui.settings, 'Beta')
    change(ui.settings, 'dp-name', 'Beta renamed')
    press(ui.settings, 'save')
    await nextTurn()
    assert.equal(ui.mutations.length, 1)
    assert.equal(ui.mutations[0].find(({ path }) => path[0] === 'defaultProvider').value, savedDefault)
    assert.equal(ui.hostValue().defaultProvider, savedDefault)
    assert.deepEqual(ui.hostValue().defaultModels, { alpha: 'old', beta: 'new' })
    assert.equal(ui.hostValue().providers[1].displayName, 'Beta renamed')
    assert.equal(panelView(panel).provider.value, expectedTarget)
    assert.deepEqual(panelView(panel).provider.options.map((option) => option.label), ['Alpha', 'Beta renamed'])
    assert.equal(panelView(panel).model.value, expectedTarget === 'beta' ? 'new' : 'old')
    change(panel, 'dp-q-0-instructions', 'Ready?')
    pressId(panel, 'dp-run-submit')
    await nextTurn()
    assert.deepEqual(requests.map(({ provider, model }) => [provider, model]),
      [[expectedTarget, expectedTarget === 'beta' ? 'new' : 'old']])
    assert.equal(ui.hostValue().defaultProvider, savedDefault)
  })
}

for (const [savedDefault, expectedDefault] of [['alpha', 'alpha'], ['', 'new-provider']]) {
  test(`adding a provider keeps an existing default or fills an empty one (saved: ${savedDefault || 'empty'})`, async () => {
    const initial = config([alpha, beta], savedDefault, { alpha: 'old', beta: 'new' })
    const ui = setup(initial)
    const panel = ui.panel()
    assert.equal(panelView(panel).provider.value, 'alpha')
    fillCreate(ui.settings)
    press(ui.settings, 'save')
    await nextTurn()
    assert.equal(ui.mutations.length, 1)
    assert.equal(ui.mutations[0].find(({ path }) => path[0] === 'defaultProvider').value, expectedDefault)
    assert.equal(ui.hostValue().defaultProvider, expectedDefault)
    assert.deepEqual(ui.hostValue().providers.map(({ id }) => id), ['alpha', 'beta', 'new-provider'])
    assert.equal(panelView(panel).provider.value, expectedDefault)
    assert.equal(panelView(panel).model.value, expectedDefault === 'alpha' ? 'old' : '')
    assert.equal(panelView(panel).model.disabled, expectedDefault !== 'alpha')
  })
}

const legacyModels = (ids) => ids.map((id) => ({ id, label: id.trim() || 'Blank' }))
for (const { memory, expected } of [{ memory: 'target', expected: 'target' }, { memory: ' target ', expected: 'target' }]) {
  for (const [catalog, optionIds] of [
    [['first', ' target '], ['first', 'target']],
    [['  ', ' target '], ['target']],
    [[' target ', 'first'], ['target', 'first']],
    [[' target ', 'target'], ['target']]
  ]) {
    test(`panel trims legacy model IDs for ${JSON.stringify(catalog)} with memory ${JSON.stringify(memory)}`, async () => {
      const legacy = { ...alpha, models: legacyModels(catalog) }
      const initial = config([legacy, beta], 'alpha', { alpha: memory, beta: 'new' })
      const requests = []
      const ui = setup(initial, { run: okRun(requests) })
      const panel = ui.panel()
      assert.equal(panelView(panel).provider.value, 'alpha')
      assert.equal(panelView(panel).model.value, expected)
      assert.deepEqual(panelView(panel).model.options.map((option) => option.value), optionIds)
      assert.equal(byId(panel(), 'dp-run-submit').props.disabled, false)
      change(panel, 'dp-q-0-instructions', 'Ready?')
      pressId(panel, 'dp-run-submit')
      await nextTurn()
      assert.deepEqual(requests.map(({ provider, model }) => [provider, model]), [['alpha', expected]])
      assert.equal(ui.hostValue().defaultModels.alpha, expected)
      assert.equal(ui.hostValue().defaultModels.beta, 'new')
      // The original stored catalog stays intact for the settings repair path.
      assert.deepEqual(ui.hostValue().providers[0].models.map(({ id }) => id), catalog)
      assert.ok(ui.mutations.every((ops) => !ops.some(({ path }) => path[0] === 'providers')))
      const memoryWrite = ui.mutations.flat().find(({ path }) => path[0] === 'defaultModels')
      assert.equal(memoryWrite.value.alpha, expected)
      edit(ui.settings, 'Alpha')
      assert.deepEqual(catalog.map((_, index) => modelControl(ui.settings, 'modelId', index + 1).props.value), catalog)
    })
  }
}

test('a panel whose model catalog is only whitespace cannot send a request or alter memory', async () => {
  const legacy = { ...alpha, models: [{ id: '   ', label: 'Blank' }, { id: '', label: 'Empty' }] }
  const initial = config([legacy, beta], 'alpha', { alpha: 'target', beta: 'new' })
  const requests = []
  const ui = setup(initial, { run: async (...args) => { requests.push(args); return { ok: true } } })
  const panel = ui.panel()
  assert.equal(panelView(panel).provider.value, 'alpha')
  assert.equal(panelView(panel).model.value, '')
  assert.ok(panelView(panel).model.options.every((option) => option.value === ''))
  change(panel, 'dp-q-0-instructions', 'Ready?')
  const submit = byId(panel(), 'dp-run-submit')
  assert.equal(submit.props.disabled, true)
  submit.props.onClick()
  await nextTurn()
  assert.deepEqual(requests, [])
  assert.deepEqual(ui.mutations, [])
  assert.deepEqual(ui.hostValue(), initial)
})

const effectiveGrants = (value) => readAgentModelCatalog(value).map(({ provider, model }) => [provider, model])
const withGrant = (entry, id) => ({
  ...entry,
  models: entry.models.map((model) => model.id === id ? { ...model, agentEnabled: true } : model)
})

function setupWithProviderValidation(initial, { beforeMutate, ...options } = {}) {
  const hostProblems = []
  const ui = setup(initial, {
    ...options,
    beforeMutate: async (ops) => {
      const current = ui.hostValue()
      const candidate = { ...current }
      for (const op of ops) candidate[op.path[0]] = structuredClone(op.value)
      const problem = validateProviderList(candidate.providers, current.providers)
      if (problem !== undefined) hostProblems.push(problem)
      return problem === undefined && await beforeMutate?.(ops) !== false
    }
  })
  return { ui, hostProblems }
}
const repairGrantNotice = (render) => byId(render(), 'dp-dup-agent-warning-a')
const removeProviderRow = (render, name) => click(button(row(render(), name), 'remove'), `Remove ${name}`)

for (const duplicateModels of [false, true]) {
  test(`ordinary deletion sends a shadowed grant to duplicate repair (${duplicateModels ? 'dual conflict' : 'provider conflict'})`, async () => {
    const first = provider('a', 'First', 'x')
    const secondWithoutGrant = {
      ...provider('a', 'Second', ...(duplicateModels ? ['y', ' y ', 'z'] : ['y', 'z'])),
      baseUrl: 'https://second.invalid', endpoint: '/second', credentialRef: 'TEST_SECOND_KEY'
    }
    const second = withGrant(secondWithoutGrant, 'z')
    const other = withGrant(provider('b', 'Other', 'z'), 'z')
    const initial = { ...config([first, second, other], 'a', { a: 'x', b: 'z' }), agentCallsEnabled: true }
    let refuseRepair = true
    const { ui, hostProblems } = setupWithProviderValidation(initial, {
      configured: [first.credentialRef, second.credentialRef, other.credentialRef],
      beforeMutate: () => !refuseRepair
    })
    const assertOriginal = () => {
      assert.deepEqual(ui.hostValue(), initial)
      assert.deepEqual(effectiveGrants(ui.hostValue()), [['b', 'z']])
      assert.deepEqual(ui.unsets, [])
    }
    assertOriginal()
    removeProviderRow(ui.settings, 'First')
    await nextTurn()
    assertOriginal()
    assert.deepEqual(ui.mutations, [])
    assert.match(text(ui.settings()), /repairShadowedDelete/)

    change(ui.settings, 'dp-dup-keep-1', '')
    assert.equal(text(repairGrantNotice(ui.settings)), 'repairShadowedAgentGrants')
    pressId(ui.settings, 'dp-dup-undo')
    assert.equal(byId(ui.settings(), 'dp-dup-keep-1').props.checked, false)
    assert.deepEqual(ui.mutations, [])
    assertOriginal()

    change(ui.settings, 'dp-dup-keep-1', '')
    pressId(ui.settings, 'dp-dup-apply')
    await nextTurn()
    assert.equal(ui.mutations.length, 1)
    assert.deepEqual(hostProblems, [])
    assert.match(text(ui.settings()), /saveRefused/)
    assertOriginal()

    refuseRepair = false
    change(ui.settings, 'dp-dup-keep-1', '')
    pressId(ui.settings, 'dp-dup-apply')
    await nextTurn()
    assert.equal(ui.mutations.length, 2)
    assert.deepEqual(hostProblems, [])
    assert.deepEqual(ui.hostValue(), { ...initial, providers: [secondWithoutGrant, other], defaultModels: { a: 'y', b: 'z' } })
    assert.deepEqual(effectiveGrants(ui.hostValue()), [['b', 'z']])
    assert.deepEqual(ui.unsets, [first.credentialRef])
  })
}

for (const keepFirst of [true, false]) {
  test(`ordinary deletion keeps ${keepFirst ? 'the effective first row and its grants' : 'an ungranted successor'}`, async () => {
    const first = withGrant(provider('a', 'First', 'x'), 'x')
    const second = keepFirst ? withGrant(provider('a', 'Second', 'z'), 'z') : provider('a', 'Second', 'z')
    const other = withGrant(provider('b', 'Other', 'z'), 'z')
    const initial = { ...config([first, second, other], 'a', { a: 'x', b: 'z' }), agentCallsEnabled: true }
    let allowDelete = false
    const { ui, hostProblems } = setupWithProviderValidation(initial, {
      configured: [first.credentialRef, other.credentialRef],
      beforeMutate: () => allowDelete
    })
    assert.deepEqual(effectiveGrants(ui.hostValue()), [['a', 'x'], ['b', 'z']])
    removeProviderRow(ui.settings, keepFirst ? 'Second' : 'First')
    await nextTurn()
    assert.equal(ui.mutations.length, 1)
    assert.deepEqual(ui.hostValue(), initial)
    assert.deepEqual(effectiveGrants(ui.hostValue()), [['a', 'x'], ['b', 'z']])
    assert.deepEqual(ui.unsets, [])
    assert.match(text(ui.settings()), /saveRefused/)

    allowDelete = true
    removeProviderRow(ui.settings, keepFirst ? 'Second' : 'First')
    await nextTurn()
    assert.deepEqual(hostProblems, [])
    assert.equal(ui.mutations.length, 2)
    assert.deepEqual(ui.hostValue(), { ...initial, providers: [keepFirst ? first : second, other], defaultModels: { a: keepFirst ? 'x' : 'z', b: 'z' } })
    assert.deepEqual(effectiveGrants(ui.hostValue()), keepFirst ? [['a', 'x'], ['b', 'z']] : [['b', 'z']])
    assert.deepEqual(ui.unsets, []) // The surviving same-ID row still uses the reference.
    assert.doesNotMatch(text(ui.settings()), /repairShadowedDelete/)
  })
}

test('duplicate repair requires a fresh Agent grant when keeping the third provider row', async () => {
  const first = withGrant(provider('a', 'First', 'x'), 'x')
  const middle = provider('a', 'Middle', 'm')
  const thirdWithoutGrant = {
    ...provider('a', 'Third', 'z'), baseUrl: 'https://third.invalid', endpoint: '/third', credentialRef: 'TEST_THIRD_KEY'
  }
  const third = withGrant(thirdWithoutGrant, 'z')
  const other = withGrant(provider('b', 'Other', 'z'), 'z')
  const initial = { ...config([first, middle, third, other]), agentCallsEnabled: true }
  const { ui, hostProblems } = setupWithProviderValidation(initial)
  // Keeping the old flag would enable a/z, so the Host must refuse that candidate.
  assert.notEqual(validateProviderList([third, other], initial.providers), undefined)
  assert.equal(validateProviderList([thirdWithoutGrant, other], initial.providers), undefined)
  assert.deepEqual(effectiveGrants({ ...initial, providers: [third, other] }), [['a', 'z'], ['b', 'z']])
  assert.deepEqual(effectiveGrants(ui.hostValue()), [['a', 'x'], ['b', 'z']])
  assert.equal(repairGrantNotice(ui.settings), undefined)
  change(ui.settings, 'dp-dup-keep-2', '')
  const selectedNotice = repairGrantNotice(ui.settings)
  change(ui.settings, 'dp-dup-keep-1', '')
  assert.equal(repairGrantNotice(ui.settings), undefined)
  change(ui.settings, 'dp-dup-keep-2', '')
  assert.equal(byId(ui.settings(), 'dp-dup-keep-2').props.checked, true)
  assert.equal(ui.mutations.length, 0)
  pressId(ui.settings, 'dp-dup-apply')
  await nextTurn()

  assert.deepEqual(hostProblems, [])
  assert.deepEqual(effectiveGrants(ui.hostValue()), [['b', 'z']])
  assert.equal(text(selectedNotice), 'repairShadowedAgentGrants')
  assert.equal(selectedNotice.props.role, 'status')
  assert.equal(ui.mutations.length, 1)
  assert.ok(!ui.mutations[0].some(({ path }) => path[0] === 'agentCallsEnabled'))
  assert.equal(ui.hostValue().agentCallsEnabled, true)
  assert.deepEqual(ui.hostValue().providers, [thirdWithoutGrant, other])
  const boxes = agentBoxes(ui.settings)
  assert.deepEqual(boxes.map(({ props }) => [props['aria-label'], props.checked]), [
    ['z · Third · a/z', false], ['z · Other · b/z', true]
  ])
  setAgentCheck(ui.settings, 0, true)
  assert.deepEqual(effectiveGrants(ui.hostValue()), [['b', 'z']])
  saveAgent(ui.settings)
  await nextTurn()
  assert.deepEqual(hostProblems, [])
  assert.equal(ui.mutations.length, 2)
  assert.deepEqual(effectiveGrants(ui.hostValue()), [['a', 'z'], ['b', 'z']])
  assert.deepEqual(ui.hostValue().providers, [third, other])
})

for (const order of ['second-last', 'second-first', 'keep-first']) {
  test(`duplicate repair keeps the selected legacy row with duplicate model IDs (${order})`, async () => {
    const first = order === 'keep-first' ? withGrant(provider('a', 'First', 'x'), 'x') : provider('a', 'First', 'x')
    const secondWithoutGrant = provider('a', 'Second', 'y', ' y ', 'z')
    const second = withGrant(secondWithoutGrant, 'z')
    const rows = order === 'second-first' ? [second, first] : [first, second]
    const initial = { ...config([...rows, beta], 'a', { a: 'x', beta: 'new' }), agentCallsEnabled: true }
    const { ui, hostProblems } = setupWithProviderValidation(initial)
    // Legacy model conflicts may survive the first repair stage, but a shadowed grant may not.
    if (order === 'second-first') assert.equal(validateProviderList([second, beta], initial.providers), undefined)
    else assert.notEqual(validateProviderList([second, beta], initial.providers), undefined)
    assert.equal(validateProviderList([secondWithoutGrant, beta], initial.providers), undefined)
    assert.equal(validateProviderList([first, beta], initial.providers), undefined)
    const newModelConflict = { ...first, models: [...provider('a', 'First', 'x').models, { id: ' x ', label: 'Alias' }] }
    assert.match(validateProviderList([newModelConflict, beta], initial.providers) ?? '', /duplicate model id/)
    assert.match(validateProviderList([first, { ...beta, models: second.models }], initial.providers) ?? '', /duplicate model id/)
    const granted = withGrant(second, 'y')
    assert.notEqual(validateProviderList([granted, beta], initial.providers), undefined)
    const keepFirst = order === 'keep-first'
    const kept = keepFirst ? first : second
    const keepIndex = rows.indexOf(kept)
    const before = order === 'second-last' ? [] : [['a', keepFirst ? 'x' : 'z']]
    assert.deepEqual(effectiveGrants(ui.hostValue()), before)
    if (keepIndex !== 0) assert.deepEqual(effectiveGrants({ ...initial, providers: [second, beta] }), [['a', 'z']])
    const repair = byId(ui.settings(), 'dp-duplicate-providers')
    assert.ok(repair, 'duplicate repair view must be visible')
    assert.match(text(repair), /First/)
    assert.match(text(repair), /Second/)
    assert.equal(byId(ui.settings(), `dp-dup-keep-${keepIndex}`).props.checked, false)
    change(ui.settings, `dp-dup-keep-${keepIndex}`, '')
    assert.equal(byId(ui.settings(), `dp-dup-keep-${keepIndex}`).props.checked, true)
    const selectedNotice = repairGrantNotice(ui.settings)
    pressId(ui.settings, 'dp-dup-apply')
    await nextTurn()
    assert.equal(ui.refusals.length, 0)
    assert.equal(hostProblems.length, 0, `Host refused the repair: ${hostProblems.join('; ')}`)
    assert.equal(ui.mutations.length, 1)
    assert.deepEqual(effectiveGrants(ui.hostValue()), before)
    if (keepIndex === 0) assert.equal(selectedNotice, undefined)
    else assert.equal(text(selectedNotice), 'repairShadowedAgentGrants')
    const expected = keepIndex === 0 ? kept : secondWithoutGrant
    assert.deepEqual(ui.hostValue().providers, [expected, beta])
    assert.equal(ui.hostValue().agentCallsEnabled, true)
    assert.equal(ui.hostValue().defaultProvider, 'a')
    assert.equal(ui.hostValue().defaultModels.a, keepFirst ? 'x' : 'y')
    assert.equal(ui.hostValue().defaultModels.beta, 'new')
    if (keepFirst) return
    // The retained Second row still has y / ' y ' and can be repaired in the editor afterwards.
    edit(ui.settings, 'Second')
    change(ui.settings, 'dp-name', 'Second renamed')
    press(ui.settings, 'save')
    await nextTurn()
    assert.equal(ui.mutations.length, 1)
    assert.equal(ui.hostValue().providers[0].displayName, 'Second')
    assert.match(text(ui.settings()), /duplicateModelId/)
    modelControl(ui.settings, 'modelId', 2).props.onChange({ target: { value: 'y-alias' } })
    press(ui.settings, 'save')
    await nextTurn()
    assert.equal(ui.mutations.length, 2)
    assert.equal(ui.refusals.length, 0)
    assert.equal(hostProblems.length, 0, `Host refused the repaired row: ${hostProblems.join('; ')}`)
    const savedSecond = ui.hostValue().providers[0]
    assert.equal(savedSecond.displayName, 'Second renamed')
    assert.deepEqual(savedSecond.models.map(({ id }) => id), ['y', 'y-alias', 'z'])
    assert.deepEqual(effectiveGrants(ui.hostValue()), before)
    assert.deepEqual(ui.hostValue().providers[1], beta)
    assert.equal(ui.hostValue().defaultModels.a, 'y')
    assert.equal(ui.hostValue().defaultModels.beta, 'new')
    if (keepIndex === 0) return
    assert.equal(agentBoxes(ui.settings)[2].props.checked, false)
    setAgentCheck(ui.settings, 2, true)
    assert.deepEqual(effectiveGrants(ui.hostValue()), [])
    saveAgent(ui.settings)
    await nextTurn()
    assert.deepEqual(hostProblems, [])
    assert.equal(ui.mutations.length, 3)
    assert.deepEqual(effectiveGrants(ui.hostValue()), [['a', 'z']])
  })
}

// ---- Third-round review: selection lifecycle, conflicted grant revocation, repair summaries ----
test('deleting and recreating a provider with the same ID clears temporary panel selection', async () => {
  const betaRow = provider('beta', 'Beta', 'old', 'new')
  const initial = config([alpha, betaRow], 'alpha', { alpha: 'old', beta: 'old' })
  const ui = setup(initial, { queued: true })
  const panel = ui.panel()
  change(panel, 'dp-run-provider', 'beta')
  change(panel, 'dp-run-model', 'new')
  assert.deepEqual(selectState(panel, 'dp-run-provider').value, 'beta')
  assert.deepEqual(selectState(panel, 'dp-run-model').value, 'new')
  // Delete beta, then recreate an identical row with the same ID.
  ui.publish(config([alpha], 'alpha', { alpha: 'old' }))
  ui.publish(config([alpha, provider('beta', 'Beta', 'old', 'new')], 'alpha', { alpha: 'old', beta: 'old' }))
  assert.equal(selectState(panel, 'dp-run-provider').value, 'alpha')
  assert.equal(selectState(panel, 'dp-run-model').value, 'old')
  // When beta itself is defaultProvider, recreating it selects its default model, not the old temporary model.
  const onlyBeta = setup(config([provider('beta', 'Beta', 'old', 'new')], 'beta', { beta: 'old' }), { queued: true })
  const betaPanel = onlyBeta.panel()
  change(betaPanel, 'dp-run-model', 'new')
  assert.equal(selectState(betaPanel, 'dp-run-model').value, 'new')
  onlyBeta.publish(config([], '', {}))
  onlyBeta.publish(config([provider('beta', 'Beta', 'old', 'new')], 'beta', { beta: 'old' }))
  assert.equal(selectState(betaPanel, 'dp-run-provider').value, 'beta')
  assert.equal(selectState(betaPanel, 'dp-run-model').value, 'old')
})

test('duplicate provider repair keeping a later row clears the panel temporary model selection', async () => {
  const firstA = provider('a', 'First A', 'm', 'shared')
  const secondA = provider('a', 'Second A', 'other', 'shared')
  const requests = []
  const ui = setup(config([firstA, secondA], 'a', { a: 'm' }), {
    queued: true,
    run: okRun(requests)
  })
  const panel = ui.panel()
  change(panel, 'dp-run-model', 'shared')
  assert.equal(selectState(panel, 'dp-run-model').value, 'shared')
  change(ui.settings, 'dp-dup-keep-1', '')
  pressId(ui.settings, 'dp-dup-apply')
  await nextTurn()
  assert.equal(selectState(panel, 'dp-run-provider').value, 'a')
  assert.equal(selectState(panel, 'dp-run-model').value, 'other')
  change(panel, 'dp-q-0-instructions', 'Check active model')
  pressId(panel, 'dp-run-submit')
  await nextTurn()
  assert.deepEqual(requests.map((req) => [req.provider, req.model]), [['a', 'other']])
})

test('unrelated config edits preserve temporary provider and model selection in the panel', async () => {
  const betaRow = provider('beta', 'Beta', 'old', 'new')
  const initial = { ...config([alpha, betaRow], 'alpha', { alpha: 'old', beta: 'old' }), timeoutMs: 30000 }
  const ui = setup(initial, { queued: true })
  const panel = ui.panel()
  change(panel, 'dp-run-provider', 'beta')
  change(panel, 'dp-run-model', 'new')
  assert.equal(selectState(panel, 'dp-run-provider').value, 'beta')
  assert.equal(selectState(panel, 'dp-run-model').value, 'new')
  // Change timeout, rename Alpha, change defaultProvider, and toggle Agent grant on Beta.
  ui.publish({
    ...initial,
    timeoutMs: 12000,
    defaultProvider: 'beta',
    agentCallsEnabled: true,
    providers: [
      { ...alpha, displayName: 'Alpha renamed' },
      { ...betaRow, models: [betaRow.models[0], { ...betaRow.models[1], agentEnabled: true }] }
    ]
  })
  assert.equal(selectState(panel, 'dp-run-provider').value, 'beta')
  assert.equal(selectState(panel, 'dp-run-model').value, 'new')
})

for (const [label, secondRow, agentCallsEnabled] of [
  ['duplicate provider ID with switch on', { ...provider('a', 'Second A', 'b1'), models: [{ id: 'b1', label: 'b1' }] }, true],
  ['duplicate provider ID with omitted switch', { ...provider('a', 'Second A', 'b1'), models: [{ id: 'b1', label: 'b1' }] }, undefined],
  ['invalid provider ID with switch on', { ...provider('Invalid', 'Legacy', 'x1'), models: [{ id: 'x1', label: 'x1', agentEnabled: true }] }, true],
  ['invalid provider ID with omitted switch', { ...provider('Invalid', 'Legacy', 'x1'), models: [{ id: 'x1', label: 'x1', agentEnabled: true }] }, undefined]
]) {
  test(`Agent section revokes an existing grant on ${label}`, async () => {
    const first = { ...provider('a', 'First A', 'm1'), models: [{ id: 'm1', label: 'm1', agentEnabled: true }] }
    const initial = {
      ...config([first, secondRow], 'a', { a: 'm1' }),
      ...(agentCallsEnabled === undefined ? {} : { agentCallsEnabled })
    }
    const ui = setup(initial, { queued: true })
    const boxes = agentBoxes(ui.settings)
    const targetIndex = secondRow.id === 'Invalid' ? 1 : 0
    assert.equal(boxes[targetIndex].props.checked, true)
    assert.equal(boxes[targetIndex].props.disabled, false)
    setAgentCheck(ui.settings, targetIndex, false)
    saveAgent(ui.settings)
    await nextTurn()
    assert.equal(ui.refusals.length, 0)
    assert.equal(text(byId(ui.settings(), 'dp-agent-feedback')), 'agentSaved')
    assert.equal(ui.hostValue().providers[targetIndex].models[0].agentEnabled, undefined)
    if (agentCallsEnabled === undefined) {
      assert.equal(Object.hasOwn(ui.hostValue(), 'agentCallsEnabled'), false)
    } else {
      assert.equal(ui.hostValue().agentCallsEnabled, true)
    }
  })
}

test('Agent section revokes a grant and closes the switch together on an invalid provider ID', async () => {
  const first = { ...provider('a', 'First A', 'm1'), models: [{ id: 'm1', label: 'm1', agentEnabled: true }] }
  const legacy = { ...provider('Invalid', 'Legacy', 'x1'), models: [{ id: 'x1', label: 'x1', agentEnabled: true }] }
  const ui = setup({ ...config([first, legacy], 'a', { a: 'm1' }), agentCallsEnabled: true }, { queued: true })
  setAgentCheck(ui.settings, 1, false)
  setAgentSwitch(ui.settings, false)
  saveAgent(ui.settings)
  await nextTurn()
  assert.equal(ui.refusals.length, 0)
  assert.equal(ui.hostValue().agentCallsEnabled, false)
  assert.equal(ui.hostValue().providers[0].models[0].agentEnabled, true)
  assert.equal(ui.hostValue().providers[1].models[0].agentEnabled, undefined)
})

for (const [caseName, rowA, rowB] of [
  [
    'different baseUrl',
    { ...provider('a', 'Same Name', 'm1'), baseUrl: 'https://one.example' },
    { ...provider('a', 'Same Name', 'm1'), baseUrl: 'https://two.example' }
  ],
  [
    'different baseUrl and endpoint split',
    { ...provider('a', 'Same Name', 'm1'), baseUrl: 'https://same.example/v1', endpoint: '/systemone' },
    { ...provider('a', 'Same Name', 'm1'), baseUrl: 'https://same.example', endpoint: '/v1/systemone' }
  ],
  [
    'different model IDs with same count',
    provider('a', 'Same Name', 'alpha-model'),
    provider('a', 'Same Name', 'beta-model')
  ],
  [
    'different model labels with same IDs',
    { ...provider('a', 'Same Name'), models: [{ id: 'm1', label: 'Fast Label' }] },
    { ...provider('a', 'Same Name'), models: [{ id: 'm1', label: 'Accurate Label' }] }
  ],
  [
    'different extraCredentialRef',
    { ...provider('a', 'Same Name', 'm1'), kind: 'clef', extraCredentialRef: 'EXTRA_ONE' },
    { ...provider('a', 'Same Name', 'm1'), kind: 'clef', extraCredentialRef: 'EXTRA_TWO' }
  ],
  [
    'different retryPolicy',
    { ...provider('a', 'Same Name', 'm1'), retryPolicy: 'default' },
    { ...provider('a', 'Same Name', 'm1'), retryPolicy: 'aggressive' }
  ],
  [
    'different saved agent grant',
    { ...provider('a', 'Same Name'), models: [{ id: 'm1', label: 'm1', agentEnabled: true }] },
    { ...provider('a', 'Same Name'), models: [{ id: 'm1', label: 'm1' }] }
  ]
]) {
  test(`duplicate provider repair summaries distinguish rows with ${caseName}`, () => {
    const ui = setup(config([rowA, rowB], 'a', { a: 'm1' }))
    const summaries = [...elements(byId(ui.settings(), 'dp-duplicate-providers'))]
      .filter((node) => node.props.className === 'dp-dup-summary')
      .map(text)
    assert.equal(summaries.length, 2)
    assert.notEqual(summaries[0], summaries[1])
    assert.doesNotMatch(text(byId(ui.settings(), 'dp-duplicate-providers')), /duplicateRowsIdentical/)
  })
}

test('duplicate provider repair flags truly identical rows as indistinguishable', () => {
  const rowA = provider('a', 'Same Name', 'm1')
  const rowB = provider('a', 'Same Name', 'm1')
  const ui = setup(config([rowA, rowB], 'a', { a: 'm1' }))
  assert.match(text(byId(ui.settings(), 'dp-duplicate-providers')), /duplicateRowsIdentical/)
})

// ---- Fourth-round review: display-only selection retention, grant-distribution summaries, repair choice invalidation ----
test('manual panel selection survives display names, model labels, model order, other providers and Agent grants', async () => {
  const alphaRow = provider('alpha', 'Alpha', 'a1', 'a2')
  const betaRow = provider('beta', 'Beta', 'old', 'new', 'shared')
  const initial = config([alphaRow, betaRow], 'alpha', { alpha: 'a1', beta: 'old' })
  const requests = []
  const ui = setup(initial, { run: okRun(requests) })
  const panel = ui.panel()
  change(panel, 'dp-run-provider', 'beta')
  change(panel, 'dp-run-model', 'new')
  assert.equal(selectState(panel, 'dp-run-provider').value, 'beta')
  assert.equal(selectState(panel, 'dp-run-model').value, 'new')

  // Provider display name and model labels change on the selected and other providers.
  ui.publish(config([
    { ...alphaRow, displayName: 'Alpha renamed' },
    {
      ...betaRow,
      displayName: 'Beta renamed',
      models: betaRow.models.map((entry) => ({ ...entry, label: entry.label.toUpperCase() }))
    }
  ], 'alpha', { alpha: 'a1', beta: 'old' }))
  assert.equal(selectState(panel, 'dp-run-provider').value, 'beta')
  assert.equal(selectState(panel, 'dp-run-model').value, 'new')

  // Reorder the selected provider's catalog and toggle Agent grants without an intermediate render.
  const displayChanged = ui.value().providers[1]
  const reorderedBeta = {
    ...displayChanged,
    models: [
      { id: 'shared', label: 'Shared label' },
      { id: 'old', label: 'Old label' },
      { id: 'new', label: 'New label', agentEnabled: true }
    ]
  }
  ui.publish(config([ui.value().providers[0], reorderedBeta], 'alpha', { alpha: 'a1', beta: 'old' }))
  ui.publish({
    ...config([ui.value().providers[0], { ...reorderedBeta, models: [...reorderedBeta.models, { id: 'extra', label: 'Extra' }] }], 'alpha', { alpha: 'a1', beta: 'old' }),
    agentCallsEnabled: true
  })
  panel()
  assert.equal(selectState(panel, 'dp-run-provider').value, 'beta')
  assert.equal(selectState(panel, 'dp-run-model').value, 'new')

  // Unrelated Provider catalog edits and removal of an unselected model on Beta also keep the choice.
  const liveBeta = ui.hostValue().providers[1]
  ui.publish(config([
    { ...alphaRow, models: [{ id: 'a2', label: 'A2 only' }] },
    { ...liveBeta, models: liveBeta.models.filter((model) => model.id !== 'shared') }
  ], 'alpha', { alpha: 'a2', beta: 'old' }))
  assert.equal(selectState(panel, 'dp-run-model').value, 'new')

  change(panel, 'dp-q-0-instructions', 'Run with kept manual selection')
  pressId(panel, 'dp-run-submit')
  await nextTurn()
  assert.deepEqual(requests.map((req) => [req.provider, req.model]), [['beta', 'new']])
})

test('manual model selection drops to the remembered default when its model leaves while display edits happen', async () => {
  const betaRow = provider('beta', 'Beta', 'old', 'new')
  const ui = setup(config([betaRow], 'beta', { beta: 'old' }), { queued: true })
  const panel = ui.panel()
  change(panel, 'dp-run-model', 'new')
  assert.equal(selectState(panel, 'dp-run-model').value, 'new')
  const renamed = { ...betaRow, displayName: 'Beta renamed' }
  const withoutNew = { ...renamed, models: renamed.models.filter((model) => model.id !== 'new') }
  // Model leaves and comes back across notifications with no render in between, alongside a rename.
  ui.publish(config([withoutNew], 'beta', { beta: 'old' }))
  ui.publish(config([renamed], 'beta', { beta: 'old' }))
  assert.equal(selectState(panel, 'dp-run-provider').value, 'beta')
  assert.equal(selectState(panel, 'dp-run-model').value, 'old')
})

test('a successful old request does not remember its model after display-only edits during the run', async () => {
  const active = provider('alpha', 'Alpha', 'm1', 'm2')
  const gate = deferred()
  const requests = []
  const ui = setup(config([active, beta], 'alpha', { alpha: 'm1', beta: 'new' }), {
    run: (_channel, _route, request) => { requests.push(request); return gate.promise }
  })
  const panel = ui.panel()
  change(panel, 'dp-run-model', 'm2')
  change(panel, 'dp-q-0-instructions', 'Test memory fence')
  pressId(panel, 'dp-run-submit')
  assert.equal(requests[0]?.model, 'm2')
  const latest = config([
    { ...active, displayName: 'Alpha renamed', models: active.models.map((model) => ({ ...model, label: model.label.toUpperCase() })) },
    beta
  ], 'alpha', { alpha: 'm1', beta: 'new' })
  ui.publish(latest)
  gate.resolve({ ok: true, value: { answers: [{ id: 'q1', type: 'noul', noul: 0.5 }] } })
  await nextTurn()
  await nextTurn()
  assert.deepEqual(ui.value(), latest)
  assert.equal(ui.mutations.length, 0)
})

test('duplicate repair does not call rows identical when model grant distribution differs', () => {
  const grantedFirst = {
    ...provider('a', 'Same Name'),
    models: [{ id: 'm1', label: 'm1', agentEnabled: true }, { id: 'm2', label: 'm2' }]
  }
  const grantedSecond = {
    ...provider('a', 'Same Name'),
    models: [{ id: 'm1', label: 'm1' }, { id: 'm2', label: 'm2', agentEnabled: true }]
  }
  const ui = setup({ ...config([grantedFirst, grantedSecond], 'a', { a: 'm1' }), agentCallsEnabled: true })
  const repair = byId(ui.settings(), 'dp-duplicate-providers')
  const summaries = [...elements(repair)].filter((node) => node.props.className === 'dp-dup-summary').map(text)
  assert.equal(summaries.length, 2)
  assert.notEqual(summaries[0], summaries[1])
  assert.doesNotMatch(text(repair), /duplicateRowsIdentical/)

  // A third row identical to one peer still marks the group as having identical rows.
  const three = setup({ ...config([grantedFirst, grantedSecond, structuredClone(grantedFirst)], 'a', { a: 'm1' }), agentCallsEnabled: true })
  assert.match(text(byId(three.settings(), 'dp-duplicate-providers')), /duplicateRowsIdentical/)
})

for (const renderBetween of [true, false]) {
  const suffix = renderBetween ? 'with intermediate renders' : 'without intermediate renders'
  test(`duplicate repair choice does not revive after list reorder and restore (${suffix})`, async () => {
    const firstA = provider('a', 'First A', 'm1')
    const secondA = provider('a', 'Second A', 'm2')
    const other = provider('z', 'Other Z', 'z1')
    const initial = config([firstA, secondA, other], 'a', { a: 'm1', z: 'z1' })
    const ui = setup(initial, { queued: true })
    change(ui.settings, 'dp-dup-keep-1', '')
    assert.equal(byId(ui.settings(), 'dp-dup-keep-1').props.checked, true)

    ui.publish(config([secondA, firstA, other], 'a', { a: 'm1', z: 'z1' }))
    if (renderBetween) {
      assert.equal(byId(ui.settings(), 'dp-dup-keep-0').props.checked, false)
    }
    ui.publish(config([firstA, secondA, other], 'a', { a: 'm1', z: 'z1' }))

    const tree = ui.settings()
    assert.equal(byId(tree, 'dp-dup-keep-0').props.checked, false)
    assert.equal(byId(tree, 'dp-dup-keep-1').props.checked, false)
    assert.equal(byId(tree, 'dp-dup-undo').props.disabled, true)
    pressId(ui.settings, 'dp-dup-apply')
    await nextTurn()
    assert.equal(ui.mutations.length, 0)
    assert.match(text(ui.settings()), /duplicateUnresolved/)

    change(ui.settings, 'dp-dup-keep-1', '')
    pressId(ui.settings, 'dp-dup-apply')
    await nextTurn()
    assert.equal(ui.mutations.length, 1)
    assert.deepEqual(ui.hostValue().providers.map((entry) => entry.displayName), ['Second A', 'Other Z'])
  })

  test(`duplicate repair choice does not revive after a conflict is temporarily resolved (${suffix})`, async () => {
    const firstA = provider('a', 'First A', 'm1')
    const secondA = provider('a', 'Second A', 'm2')
    const other = provider('z', 'Other Z', 'z1')
    const initial = config([firstA, secondA, other], 'a', { a: 'm1', z: 'z1' })
    const ui = setup(initial, { queued: true })
    change(ui.settings, 'dp-dup-keep-1', '')
    assert.equal(byId(ui.settings(), 'dp-dup-keep-1').props.checked, true)

    ui.publish(config([firstA, other], 'a', { a: 'm1', z: 'z1' }))
    if (renderBetween) assert.equal(byId(ui.settings(), 'dp-duplicate-providers'), undefined)
    ui.publish(config([firstA, secondA, other], 'a', { a: 'm1', z: 'z1' }))

    const tree = ui.settings()
    assert.equal(byId(tree, 'dp-dup-keep-0').props.checked, false)
    assert.equal(byId(tree, 'dp-dup-keep-1').props.checked, false)
    pressId(ui.settings, 'dp-dup-apply')
    await nextTurn()
    assert.equal(ui.mutations.length, 0)
    assert.equal(ui.hostValue().providers.length, 3)
  })
}


test('repair keeping a duplicate row differing only in Agent grants expires manual selection', async () => {
  const rowA = {
    ...provider('a', 'Same A'),
    models: [{ id: 'm1', label: 'm1', agentEnabled: true }, { id: 'm2', label: 'm2' }]
  }
  const rowB = {
    ...provider('a', 'Same A'),
    models: [{ id: 'm1', label: 'm1' }, { id: 'm2', label: 'm2', agentEnabled: true }]
  }
  const requests = []
  const ui = setup({ ...config([rowA, rowB], 'a', { a: 'm1' }), agentCallsEnabled: true }, { queued: true, run: okRun(requests) })
  const panel = ui.panel()
  change(panel, 'dp-run-provider', 'a')
  change(panel, 'dp-run-model', 'm2')
  assert.equal(selectState(panel, 'dp-run-provider').value, 'a')
  assert.equal(selectState(panel, 'dp-run-model').value, 'm2')

  change(ui.settings, 'dp-dup-keep-1', '')
  pressId(ui.settings, 'dp-dup-apply')
  await nextTurn()
  await nextTurn()
  assert.equal(ui.mutations.length, 1)
  assert.equal(ui.hostValue().providers.length, 1)
  assert.equal(selectState(panel, 'dp-run-provider').value, 'a')
  assert.equal(selectState(panel, 'dp-run-model').value, 'm1')

  change(panel, 'dp-q-0-instructions', 'Use the default after row replacement')
  pressId(panel, 'dp-run-submit')
  await nextTurn()
  assert.deepEqual(requests.map((req) => [req.provider, req.model]), [['a', 'm1']])
})

for (const renderBetween of [true, false]) {
  test(`direct replacement by a duplicate row with different Agent grants expires manual selection (${renderBetween ? 'with' : 'without'} intermediate render)`, () => {
    const rowA = {
      ...provider('a', 'Same A'),
      models: [{ id: 'm1', label: 'm1', agentEnabled: true }, { id: 'm2', label: 'm2' }]
    }
    const rowB = {
      ...provider('a', 'Same A'),
      models: [{ id: 'm1', label: 'm1' }, { id: 'm2', label: 'm2', agentEnabled: true }]
    }
    const ui = setup(config([rowA, rowB], 'a', { a: 'm1' }), { queued: true })
    const panel = ui.panel()
    change(panel, 'dp-run-provider', 'a')
    change(panel, 'dp-run-model', 'm2')
    ui.publish(config([rowB], 'a', { a: 'm1' }))
    if (renderBetween) panel()
    assert.equal(selectState(panel, 'dp-run-provider').value, 'a')
    assert.equal(selectState(panel, 'dp-run-model').value, 'm1')
  })
}

test('pure Agent grant saves on the same row preserve manual model selection', async () => {
  const alphaRow = {
    ...provider('alpha', 'Alpha'),
    models: [{ id: 'm1', label: 'm1', agentEnabled: true }, { id: 'm2', label: 'm2' }]
  }
  const requests = []
  const ui = setup({ ...config([alphaRow], 'alpha', { alpha: 'm2' }), agentCallsEnabled: true }, { run: okRun(requests) })
  const panel = ui.panel()
  change(panel, 'dp-run-model', 'm1')
  assert.equal(selectState(panel, 'dp-run-model').value, 'm1')

  setAgentCheck(ui.settings, 0, false)
  saveAgent(ui.settings)
  await nextTurn()
  await nextTurn()
  assert.equal(ui.hostValue().providers[0].models[0].agentEnabled, undefined)
  assert.equal(selectState(panel, 'dp-run-provider').value, 'alpha')
  assert.equal(selectState(panel, 'dp-run-model').value, 'm1')

  setAgentCheck(ui.settings, 0, true)
  saveAgent(ui.settings)
  await nextTurn()
  await nextTurn()
  assert.equal(ui.hostValue().providers[0].models[0].agentEnabled, true)
  assert.equal(selectState(panel, 'dp-run-model').value, 'm1')

  change(panel, 'dp-q-0-instructions', 'Manual run ignores Agent grant')
  pressId(panel, 'dp-run-submit')
  await nextTurn()
  assert.deepEqual(requests.map((req) => [req.provider, req.model]), [['alpha', 'm1']])
})

test('duplicate repair does not report identical when raw displayName differs behind summary fallback', () => {
  const blankName = provider('a', '', 'm1')
  const idName = provider('a', 'a', 'm1')
  const ui = setup(config([blankName, idName], 'a', { a: 'm1' }))
  const repair = byId(ui.settings(), 'dp-duplicate-providers')
  const summaries = [...elements(repair)].filter((node) => node.props.className === 'dp-dup-summary').map(text)
  assert.equal(summaries.length, 2)
  assert.notEqual(summaries[0], summaries[1])
  assert.ok(summaries[0].endsWith(' · displayName=(empty)'), summaries[0])
  assert.ok(summaries[1].endsWith(' · displayName=a'), summaries[1])
  assert.equal(summaries[0].slice(0, -'displayName=(empty)'.length), summaries[1].slice(0, -'displayName=a'.length))
  assert.doesNotMatch(text(repair), /duplicateRowsIdentical/)

  const twins = setup(config([blankName, structuredClone(blankName)], 'a', { a: 'm1' }))
  assert.match(text(byId(twins.settings(), 'dp-duplicate-providers')), /duplicateRowsIdentical/)
})


test('effective row swap with simultaneous grant edit on the incoming row expires manual selection', async () => {
  const rowA = {
    ...provider('a', 'Same A'),
    models: [{ id: 'm1', label: 'm1' }, { id: 'm2', label: 'm2', agentEnabled: true }]
  }
  const rowB = {
    ...provider('a', 'Same A'),
    models: [{ id: 'm1', label: 'm1' }, { id: 'm2', label: 'm2' }]
  }
  const rowBEdited = {
    ...rowB,
    models: [{ id: 'm1', label: 'm1', agentEnabled: true }, { id: 'm2', label: 'm2' }]
  }
  const requests = []
  const ui = setup(config([rowA, rowB], 'a', { a: 'm1' }), { run: okRun(requests) })
  const panel = ui.panel()
  change(panel, 'dp-run-model', 'm2')
  assert.equal(selectState(panel, 'dp-run-model').value, 'm2')

  // B' is neither a previous raw row key nor a grant edit on A, while A itself still
  // sits unchanged behind B' in the new raw list. No render happens before this check.
  ui.publish(config([rowBEdited, rowA], 'a', { a: 'm1' }))
  assert.equal(selectState(panel, 'dp-run-provider').value, 'a')
  assert.equal(selectState(panel, 'dp-run-model').value, 'm1')

  change(panel, 'dp-q-0-instructions', 'Run after incoming row swap')
  pressId(panel, 'dp-run-submit')
  await nextTurn()
  assert.deepEqual(requests.map((req) => [req.provider, req.model]), [['a', 'm1']])
})

test('in-place grant or label edits on the first duplicate row do not expire manual selection', () => {
  const rowA = {
    ...provider('a', 'Same A'),
    models: [{ id: 'm1', label: 'm1' }, { id: 'm2', label: 'm2', agentEnabled: true }]
  }
  const rowB = {
    ...provider('a', 'Other B'),
    models: [{ id: 'm1', label: 'm1' }, { id: 'm2', label: 'm2' }]
  }
  const ui = setup(config([rowA, rowB], 'a', { a: 'm1' }), { queued: true })
  const panel = ui.panel()
  change(panel, 'dp-run-provider', 'a')
  change(panel, 'dp-run-model', 'm2')

  // Pure grant edit on the still-first row A: rowCount and anchor unchanged and A's old key is gone.
  const rowAGrantEdited = {
    ...rowA,
    models: [{ id: 'm1', label: 'm1', agentEnabled: true }, { id: 'm2', label: 'm2', agentEnabled: true }]
  }
  ui.publish(config([rowAGrantEdited, rowB], 'a', { a: 'm1' }))
  assert.equal(selectState(panel, 'dp-run-provider').value, 'a')
  assert.equal(selectState(panel, 'dp-run-model').value, 'm2')

  // Display name and model order edits on A also keep the manual model choice.
  const rowADisplayEdited = {
    ...rowAGrantEdited,
    displayName: 'A renamed',
    models: [...rowAGrantEdited.models].reverse()
  }
  ui.publish(config([rowADisplayEdited, rowB], 'a', { a: 'm1' }))
  assert.equal(selectState(panel, 'dp-run-model').value, 'm2')
})

// ---- Fifth-round review: explicit lineage, occurrence pairing, summary displayName, sparse projection ----
for (const queued of [false, true]) {
  test(`P2-1: revoking first isomorphic duplicate row's Agent grant keeps manual model choice (queued=${queued})`, async () => {
    const rowA = {
      ...provider('a', 'Twin A', 'm1', 'm2'),
      models: [{ id: 'm1', label: 'm1', agentEnabled: true }, { id: 'm2', label: 'm2' }]
    }
    const rowB = structuredClone(rowA)
    const initial = { ...config([rowA, rowB], 'a', { a: 'm1' }), agentCallsEnabled: true }
    const requests = []
    const ui = setup(initial, { queued, run: okRun(requests) })
    const panel = ui.panel()
    change(panel, 'dp-run-provider', 'a')
    change(panel, 'dp-run-model', 'm2')
    assert.equal(selectState(panel, 'dp-run-model').value, 'm2')

    setAgentCheck(ui.settings, 0, false)
    saveAgent(ui.settings)
    await nextTurn()
    await nextTurn()
    assert.equal(ui.refusals.length, 0)
    assert.equal(ui.hostValue().providers[0].models[0].agentEnabled, undefined)
    assert.equal(ui.hostValue().providers[1].models[0].agentEnabled, true)
    assert.equal(selectState(panel, 'dp-run-provider').value, 'a')
    assert.equal(selectState(panel, 'dp-run-model').value, 'm2')

    change(panel, 'dp-q-0-instructions', 'Manual m2 survives grant revocation')
    pressId(panel, 'dp-run-submit')
    await nextTurn()
    assert.deepEqual(requests.map((req) => [req.provider, req.model]), [['a', 'm2']])
  })
}

for (const renderBetween of [false, true]) {
  test(`P2-1 external single-frame grant revoke on isomorphic duplicate keeps manual choice (renderBetween=${renderBetween})`, () => {
    const rowA = {
      ...provider('a', 'Twin A', 'm1', 'm2'),
      models: [{ id: 'm1', label: 'm1', agentEnabled: true }, { id: 'm2', label: 'm2' }]
    }
    const rowB = structuredClone(rowA)
    const rowARevoked = { ...rowA, models: [{ id: 'm1', label: 'm1' }, { id: 'm2', label: 'm2' }] }
    const ui = setup(config([rowA, rowB], 'a', { a: 'm1' }), { queued: true })
    const panel = ui.panel()
    change(panel, 'dp-run-model', 'm2')
    ui.publish(config([rowARevoked, rowB], 'a', { a: 'm1' }))
    if (renderBetween) panel()
    assert.equal(selectState(panel, 'dp-run-model').value, 'm2')
  })
}

for (const [label, first, second, nextSecond] of [
  ['identical catalog after rename', provider('a', 'First', 'm1', 'm2'), provider('a', 'Second', 'm1', 'm2'), null],
  ['grant-edited second row moves off old key too', provider('a', 'First', 'm1', 'm2'), provider('a', 'Second', 'm1', 'm2'), 'grant']
]) {
  test(`Minor-3: first duplicate renamed to second row old content forms a different-key predecessor tie and expires (${label})`, () => {
    const nextFirst = { ...first, displayName: second.displayName }
    const editedSecond = nextSecond === 'grant'
      ? { ...second, models: second.models.map((m, i) => i === 0 ? { ...m, agentEnabled: true } : m) }
      : (nextSecond ?? second)
    const ui = setup(config([first, second], 'a', { a: 'm1' }), { queued: true })
    const panel = ui.panel()
    change(panel, 'dp-run-model', 'm2')
    ui.publish(config([nextFirst, editedSecond], 'a', { a: 'm1' }))
    assert.equal(selectState(panel, 'dp-run-provider').value, 'a')
    // next0 has rowB content at cost 0 for prevB and cost 6 for prevA; pure edit-cost assignments
    // put both different-key predecessors in optimal matches, so lineage conservatively expires.
    assert.equal(selectState(panel, 'dp-run-model').value, 'm1')
  })
}

for (const second of [provider('a', 'Second', 'other'), provider('a', 'Second', 'm1', 'm2')]) {
  test(`P2-3: first row renamed while secondary duplicate removed keeps manual model (${second.models.length} models on secondary)`, async () => {
    const first = provider('a', 'First', 'm1', 'm2')
    const renamedFirst = { ...first, displayName: 'First renamed' }
    const requests = []
    const ui = setup(config([first, second], 'a', { a: 'm1' }), { queued: true, run: okRun(requests) })
    const panel = ui.panel()
    change(panel, 'dp-run-model', 'm2')
    ui.publish(config([renamedFirst], 'a', { a: 'm1' }))
    assert.equal(selectState(panel, 'dp-run-provider').value, 'a')
    assert.equal(selectState(panel, 'dp-run-model').value, 'm2')
    change(panel, 'dp-q-0-instructions', 'Still first row')
    pressId(panel, 'dp-run-submit')
    await nextTurn()
    assert.deepEqual(requests.map((req) => [req.provider, req.model]), [['a', 'm2']])
  })
}

test('external empty displayName first row pairs with the closer competitor and expires manual selection', async () => {
  const effective = provider('a', 'BB', 'm1', 'm2')
  const competitor = provider('a', 'A', 'm1', 'm2')
  const requests = []
  const ui = setup(config([effective, competitor], 'a', { a: 'm1' }), { queued: true, run: okRun(requests) })
  const panel = ui.panel()
  change(panel, 'dp-run-provider', 'a')
  change(panel, 'dp-run-model', 'm2')
  assert.equal(selectState(panel, 'dp-run-model').value, 'm2')

  // A new first row with displayName '' is closer to the competitor 'A' (cost 1) than to the
  // previously effective row 'BB' (cost 2), so the effective lineage moves and m2 expires.
  ui.publish(config([provider('a', '', 'm1', 'm2')], 'a', { a: 'm1' }))
  assert.equal(selectState(panel, 'dp-run-provider').value, 'a')
  assert.equal(selectState(panel, 'dp-run-model').value, 'm1')

  change(panel, 'dp-q-0-instructions', 'Run default after empty displayName predecessor switch')
  pressId(panel, 'dp-run-submit')
  await nextTurn()
  assert.deepEqual(requests.map((req) => [req.provider, req.model]), [['a', 'm1']])
})

test('removing an identical shadow duplicate via repair or publish keeps the unchanged first row selection', async () => {
  const twin = provider('a', 'Twin', 'm1', 'm2')
  const other = provider('z', 'Other', 'z1')
  const ui = setup(config([structuredClone(twin), structuredClone(twin), other], 'a', { a: 'm1' }), { queued: true })
  const panel = ui.panel()
  change(panel, 'dp-run-model', 'm2')
  // Settings repair keeping row 0 removes only the secondary duplicate via one explicit-lineage write.
  change(ui.settings, 'dp-dup-keep-0', '')
  pressId(ui.settings, 'dp-dup-apply')
  await nextTurn()
  assert.equal(ui.hostValue().providers.length, 2)
  assert.equal(ui.hostValue().providers[0].id, 'a')
  assert.equal(selectState(panel, 'dp-run-model').value, 'm2')
  // External single-frame drop of an identical shadow row also keeps selection.
  ui.publish(config([structuredClone(twin), structuredClone(twin), other], 'a', { a: 'm1' }))
  ui.publish(config([structuredClone(twin), other], 'a', { a: 'm1' }))
  assert.equal(selectState(panel, 'dp-run-model').value, 'm2')
})

test('settings editor save changing connection anchor on a single row keeps manual model via explicit lineage', async () => {
  const single = provider('alpha', 'Alpha', 'm1', 'm2')
  const ui = setup(config([single], 'alpha', { alpha: 'm1' }), { queued: true })
  const panel = ui.panel()
  change(panel, 'dp-run-model', 'm2')
  edit(ui.settings, 'Alpha')
  change(ui.settings, 'dp-base-url', 'https://moved.example.invalid')
  press(ui.settings, 'save')
  await nextTurn()
  assert.equal(ui.refusals.length, 0)
  assert.equal(ui.hostValue().providers[0].baseUrl, 'https://moved.example.invalid')
  assert.equal(selectState(panel, 'dp-run-model').value, 'm2')
})

for (const renderBetween of [false, true]) {
  for (const [caseLabel, rowA, rowB] of [
    ['different model ids sharing selected model', provider('a', 'First A', 'a-only', 'shared'), provider('a', 'Second B', 'b-only', 'shared')],
    ['same model ids differing only in display name', provider('a', 'First A', 'm1', 'shared'), provider('a', 'Second B', 'm1', 'shared')]
  ]) {
    test(`Minor-1: external single-frame [A,B]->[B renamed,A renamed] expires manual selection (${caseLabel}, renderBetween=${renderBetween})`, async () => {
      const requests = []
      const ui = setup(config([rowA, rowB], 'a', { a: rowA.models[0].id }), { queued: true, run: okRun(requests) })
      const panel = ui.panel()
      const selectedModel = rowA.models[1].id
      const defaultOfIncoming = rowB.models[0].id
      change(panel, 'dp-run-provider', 'a')
      change(panel, 'dp-run-model', selectedModel)
      assert.equal(selectState(panel, 'dp-run-model').value, selectedModel)

      const renamedB = { ...rowB, displayName: rowB.displayName + ' renamed' }
      const renamedA = { ...rowA, displayName: rowA.displayName + ' renamed' }
      ui.publish(config([renamedB, renamedA], 'a', { a: rowA.models[0].id }))
      if (renderBetween) panel()
      assert.equal(selectState(panel, 'dp-run-provider').value, 'a')
      assert.equal(selectState(panel, 'dp-run-model').value, defaultOfIncoming)

      change(panel, 'dp-q-0-instructions', 'Must run on default after effective row swap')
      pressId(panel, 'dp-run-submit')
      await nextTurn()
      assert.deepEqual(requests.map((req) => [req.provider, req.model]), [['a', defaultOfIncoming]])
    })
  }
}

test('harness plainValue unwraps volatile refs before filtering undefined fields', () => {
  for (const effectiveSnapshot of [false, true]) {
    for (const queued of [false, true]) {
      const initial = config([provider('a', 'A', 'm1')], 'a', { a: 'm1' })
      const ui = setup(initial, { effectiveSnapshot, queued })
      assert.equal(Object.hasOwn(ui.value(), 'agentCallsEnabled'), false, `sparse initial effectiveSnapshot=${effectiveSnapshot} queued=${queued}`)
      assert.equal(Object.hasOwn(ui.form.getSnapshot().value, 'agentCallsEnabled'), false)
      ui.publish({ ...initial, agentCallsEnabled: true })
      assert.equal(Object.hasOwn(ui.value(), 'agentCallsEnabled'), true)
      assert.equal(ui.value().agentCallsEnabled, true)
      ui.publish(initial)
      assert.equal(Object.hasOwn(ui.value(), 'agentCallsEnabled'), false, 'flag absent again after publish')
      assert.equal(Object.hasOwn(ui.form.getSnapshot().value, 'agentCallsEnabled'), false)
    }
  }
})

// ---- Sixth-round review: I-2 lexicographic counterexamples, >12 set protocol, lineage edge branches ----
test('I-2a: raw-index displacement cannot overpower edit cost (old keep, lexicographic expire)', () => {
  const filler = (i) => provider('f' + i, 'F' + i, 'z')
  const prevA0 = { ...provider('a', 'Gamma', 'm1', 'm2'), baseUrl: 'https://other.invalid' }
  const prevA1 = { ...provider('a', 'BetaX', 'm1', 'm2'), baseUrl: 'https://other.invalid' }
  const prev = [prevA0, ...Array.from({ length: 32 }, (_, i) => filler(i)), prevA1]
  const nextQ0 = { ...prevA0, displayName: 'AlphaX' }
  const nextQ1 = { ...prevA1, displayName: 'Al' }
  const next = [nextQ0, ...Array.from({ length: 32 }, (_, i) => filler(i + 100)), nextQ1]
  const ui = setup(config(prev, 'a', { a: 'm1' }), { queued: true })
  const panel = ui.panel()
  change(panel, 'dp-run-model', 'm2')
  assert.equal(selectState(panel, 'dp-run-model').value, 'm2')
  ui.publish(config(next, 'a', { a: 'm1' }))
  assert.equal(selectState(panel, 'dp-run-model').value, 'm1')
})

// I-2a above still guards edit-cost priority over raw-index displacement. Minor-3 retires I-2b's
// displacement narrowing of a different-key predecessor edit-cost tie into singleton prevEff.
test('I-2b superseded by Minor-3: different-key optimal predecessor edit-cost tie expires instead of displacement tie-break', () => {
  const filler = provider('f0', 'F0', 'z')
  const prevA0 = { ...provider('a', 'Al', 'm2', 'm3'), baseUrl: 'https://other.invalid' }
  const prevA1 = { ...provider('a', 'Alpha', 'm2', 'm3'), baseUrl: 'https://other.invalid' }
  const nextQ0 = { ...prevA0, displayName: 'Beta' }
  const nextQ1 = { ...prevA1, displayName: 'BetaX' }
  const ui = setup(config([filler, prevA0, prevA1], 'a', { a: 'm2' }), { queued: true })
  const panel = ui.panel()
  change(panel, 'dp-run-model', 'm3')
  ui.publish(config([nextQ0, nextQ1], 'a', { a: 'm2' }))
  assert.equal(selectState(panel, 'dp-run-provider').value, 'a')
  assert.equal(selectState(panel, 'dp-run-model').value, 'm2')
})

test('12x12 long-name in-place rename keeps manual model while effective swap drops it (functional, no timing assert)', () => {
  const baseRows = Array.from({ length: 12 }, (_, i) => ({
    ...provider('a', ('Row ' + i + ' ').padEnd(130, 'x'), 'm1', 'm2')
  }))
  const ui = setup(config(baseRows, 'a', { a: 'm1' }), { queued: true })
  const panel = ui.panel()
  change(panel, 'dp-run-model', 'm2')
  const renamedFirst = baseRows.map((row, i) => i === 0 ? { ...row, displayName: row.displayName.slice(0, -3) + 'end' } : row)
  ui.publish(config(renamedFirst, 'a', { a: 'm1' }))
  assert.equal(selectState(panel, 'dp-run-model').value, 'm2')
  // Second row moves ahead and also changes label: effective row lineage replaced.
  const swapped = [{ ...baseRows[1], displayName: 'Another row entirely different' }, ...baseRows]
  ui.publish(config(swapped, 'a', { a: 'm1' }))
  assert.equal(selectState(panel, 'dp-run-model').value, 'm1')
})

test('>12 tie among different-key predecessors including prevEff expires manual selection', () => {
  const row0 = provider('a', 'Aa', 'm1', 'm2')
  const row1 = provider('a', 'Bb', 'm1', 'm2')
  const others = Array.from({ length: 11 }, () => provider('a', 'Zzzzzzzz', 'm1', 'm2'))
  const nextFirst = { ...row0, displayName: 'Ab' } // edit distance 1 from both 'Aa' and 'Bb'
  const ui = setup(config([row0, row1, ...others], 'a', { a: 'm1' }), { queued: true })
  const panel = ui.panel()
  change(panel, 'dp-run-model', 'm2')
  ui.publish(config([nextFirst], 'a', { a: 'm1' }))
  assert.equal(selectState(panel, 'dp-run-model').value, 'm1')
})

test('>12 tie among all-identical key predecessors containing prevEff keeps manual selection', () => {
  const twin = provider('a', 'Alpha', 'm1', 'm2')
  const nextFirst = { ...twin, displayName: 'AlphaX' } // cost 1 (< 50) for every identical twin
  const ui = setup(config(Array.from({ length: 13 }, () => structuredClone(twin)), 'a', { a: 'm1' }), { queued: true })
  const panel = ui.panel()
  change(panel, 'dp-run-model', 'm2')
  ui.publish(config([nextFirst], 'a', { a: 'm1' }))
  assert.equal(selectState(panel, 'dp-run-model').value, 'm2')
})

// Pair edit cost of pair.prev -> pair.next is exact: replacedCount=2 gives 16*4 + 4(label multiset) = 68;
// replacedCount=3 gives 16*6 + 4 = 100 (adding a 1-char display edit makes 101). mKeep and mAlt stay in both catalogs.
const pairCostFixture = (replacedCount, nameSuffix = '') => {
  const kept = [{ id: 'mKeep', label: 'mKeep' }, { id: 'mAlt', label: 'mAlt' }]
  const prevModels = [...kept, ...Array.from({ length: replacedCount }, (_, i) => ({ id: 'a' + i, label: 'a' + i }))]
  const nextModels = [...kept, ...Array.from({ length: replacedCount }, (_, i) => ({ id: 'b' + i, label: 'b' + i }))]
  const prev = { ...provider('a', 'Cost row', 'mKeep'), models: prevModels }
  const next = { ...prev, displayName: 'Cost row' + nameSuffix, models: nextModels }
  return { prev, next }
}

for (const [label, replacedCount, nameSuffix, expectedModel] of [
  ['pair cost 68 strictly below two-unmatched marginal 100 excludes -1 and keeps via all-same-key set', 2, '', 'mKeep'],
  ['pair cost 100 exact tie with two-unmatched marginal 100 includes -1 and expires', 3, '', 'mAlt'],
  ['pair cost 101 above two-unmatched marginal 100 yields unmatched-only predecessors and expires', 3, 'x', 'mAlt']
]) {
  test(`>12 unmatched marginal boundary: ${label}`, () => {
    const pair = pairCostFixture(replacedCount, nameSuffix)
    const row0 = pair.prev
    const nextFirst = pair.next
    // Other 12 prev rows have a different connection anchor (pair cost Infinity),
    // so omitting -1 on the cost-100 tie would leave singleton {0} and wrongly KEEP mKeep.
    const highCostRow = { ...provider('a', 'Other anchor', 'mKeep', 'mAlt'), baseUrl: 'https://other-anchor.invalid' }
    const prev = [structuredClone(row0), ...Array.from({ length: 12 }, () => structuredClone(highCostRow))]
    const ui = setup(config(prev, 'a', { a: 'mAlt' }), { queued: true })
    const panel = ui.panel()
    change(panel, 'dp-run-provider', 'a')
    change(panel, 'dp-run-model', 'mKeep')
    ui.publish(config([nextFirst], 'a', { a: 'mAlt' }))
    assert.equal(selectState(panel, 'dp-run-provider').value, 'a')
    assert.equal(selectState(panel, 'dp-run-model').value, expectedModel)
  })
}

test('lineage record before-mismatch falls back to external pairing instead of trusting explicit origin', async () => {
  const betaRow = provider('beta', 'Beta', 'm1', 'm2')
  const nextProvider = { ...betaRow, baseUrl: 'https://changed-anchor.invalid' }
  let fired = false
  const holder = {}
  holder.ui = setup(config([betaRow], 'beta', { beta: 'm1' }), {
    queued: false,
    beforeMutate: (ops) => {
      if (!fired && ops.some((op) => op.path[0] === 'providers')) {
        fired = true
        holder.ui.publish(config([{ ...betaRow, displayName: 'External intermediate name' }], 'beta', { beta: 'm1' }))
      }
      return true
    }
  })
  const ui = holder.ui
  const panel = ui.panel()
  change(panel, 'dp-run-model', 'm2')
  edit(ui.settings, 'Beta')
  change(ui.settings, 'dp-base-url', 'https://changed-anchor.invalid')
  press(ui.settings, 'save')
  await nextTurn()
  assert.equal(fired, true)
  assert.equal(ui.refusals.length, 0)
  assert.equal(nextProvider.baseUrl, ui.hostValue().providers[0].baseUrl)
  // record.after matched, record.before mismatched the intervening external snapshot:
  // explicit origin would have kept m2, external pairing on changed anchor expires to default m1.
  assert.equal(selectState(panel, 'dp-run-model').value, 'm1')
})

test('deleting an unrelated preceding provider via settings keeps beta manual model through shifted origin', async () => {
  const alphaRow = provider('alpha', 'Alpha', 'a1')
  const betaRow = provider('beta', 'Beta', 'old', 'new')
  const requests = []
  const ui = setup(config([alphaRow, betaRow], 'beta', { beta: 'old' }), { queued: true, run: okRun(requests) })
  const panel = ui.panel()
  change(panel, 'dp-run-provider', 'beta')
  change(panel, 'dp-run-model', 'new')
  removeProviderRow(ui.settings, 'Alpha')
  await nextTurn()
  assert.deepEqual(ui.hostValue().providers.map((p) => p.id), ['beta'])
  assert.equal(ui.refusals.length, 0)
  assert.equal(selectState(panel, 'dp-run-model').value, 'new')
  change(panel, 'dp-q-0-instructions', 'Beta still selected after preceding row delete')
  pressId(panel, 'dp-run-submit')
  await nextTurn()
  assert.deepEqual(requests.map((req) => [req.provider, req.model]), [['beta', 'new']])
})

// ---- Round-six re-review: canonical explicit lineage, shared records, unified unmatched marginal, tie conservatism ----
for (const effectiveSnapshot of [false, true]) {
  test(`P2-1 explicit lineage compares before/after independent of key order for authHeader (effectiveSnapshot=${effectiveSnapshot})`, async () => {
    const initialRow = { ...provider('alpha', 'Alpha', 'm1', 'm2'), authHeader: 'X-Custom' }
    const ui = setup(config([initialRow], 'alpha', { alpha: 'm1' }), { queued: true, effectiveSnapshot })
    const panel = ui.panel()
    change(panel, 'dp-run-provider', 'alpha')
    change(panel, 'dp-run-model', 'm2')
    edit(ui.settings, 'Alpha')
    change(ui.settings, 'dp-base-url', 'https://moved.example.invalid')
    press(ui.settings, 'save')
    await nextTurn()
    await nextTurn()
    assert.equal(ui.refusals.length, 0)
    assert.equal(ui.hostValue().providers[0].authHeader, 'X-Custom')
    assert.equal(selectState(panel, 'dp-run-model').value, 'm2')
    if (effectiveSnapshot) {
      const effectiveKeys = Object.keys(ui.form.getSnapshot().value.providers[0])
      const rawKeys = Object.keys(ui.hostValue().providers[0])
      assert.ok(effectiveKeys.indexOf('authHeader') < effectiveKeys.indexOf('credentialRef'), 'schema effective order puts authHeader before credentialRef')
      assert.ok(rawKeys.indexOf('authHeader') > rawKeys.indexOf('credentialRef'), 'storedProvider draft order appends authHeader after credentialRef')
    }
  })

  test(`P2-1 explicit lineage compares before/after independent of key order for Clef extraCredentialRef (effectiveSnapshot=${effectiveSnapshot})`, async () => {
    const clefRow = {
      ...provider('clef', 'Clef', 'm1', 'm2'),
      kind: 'clef',
      credentialRef: 'CLOUDFLARE_AUTH_TOKEN',
      extraCredentialRef: 'CLOUDFLARE_ACCOUNT_ID'
    }
    const ui = setup(config([clefRow], 'clef', { clef: 'm1' }), { queued: true, effectiveSnapshot })
    const panel = ui.panel()
    change(panel, 'dp-run-provider', 'clef')
    change(panel, 'dp-run-model', 'm2')
    edit(ui.settings, 'Clef')
    change(ui.settings, 'dp-base-url', 'https://clef-moved.example.invalid')
    press(ui.settings, 'save')
    await nextTurn()
    await nextTurn()
    assert.equal(ui.refusals.length, 0)
    assert.equal(ui.hostValue().providers[0].extraCredentialRef, 'CLOUDFLARE_ACCOUNT_ID')
    assert.equal(selectState(panel, 'dp-run-model').value, 'm2')
    if (effectiveSnapshot) {
      const effectiveKeys = Object.keys(ui.form.getSnapshot().value.providers[0])
      const rawKeys = Object.keys(ui.hostValue().providers[0])
      assert.ok(effectiveKeys.indexOf('extraCredentialRef') < effectiveKeys.indexOf('retryPolicy'), 'schema effective order puts extraCredentialRef before retryPolicy')
      assert.ok(rawKeys.indexOf('extraCredentialRef') > rawKeys.indexOf('retryPolicy'), 'storedProvider draft order appends extraCredentialRef after retryPolicy')
    }
  })
}

for (const queued of [false, true]) {
  test(`P2-2 two panels sharing one form both retain manual model through one settings save (queued=${queued})`, async () => {
    const single = provider('a', 'Alpha', 'm1', 'm2')
    const ui = setup(config([single], 'a', { a: 'm1' }), { queued })
    const p1 = ui.panel()
    const p2 = ui.panel()
    for (const panel of [p1, p2]) {
      change(panel, 'dp-run-provider', 'a')
      change(panel, 'dp-run-model', 'm2')
    }
    edit(ui.settings, 'Alpha')
    change(ui.settings, 'dp-base-url', 'https://shared-move.example.invalid')
    press(ui.settings, 'save')
    await nextTurn()
    await nextTurn()
    assert.equal(ui.refusals.length, 0)
    for (const panel of [p1, p2]) assert.equal(selectState(panel, 'dp-run-model').value, 'm2')
    // After the write settles, record cleanup in queueConfigWrite.finally leaves later external anchor edits on external rules.
    ui.publish(config([{ ...ui.hostValue().providers[0], baseUrl: 'https://external-anchor.example.invalid' }], 'a', { a: 'm1' }))
    for (const panel of [p1, p2]) assert.equal(selectState(panel, 'dp-run-model').value, 'm1')
  })

  test(`P2-2 two panels sharing one form both expire manual model when explicit lineage replaces first row (queued=${queued})`, async () => {
    const twin = provider('a', 'Twin', 'm1', 'm2')
    const ui = setup(config([structuredClone(twin), structuredClone(twin)], 'a', { a: 'm1' }), { queued })
    const p1 = ui.panel()
    const p2 = ui.panel()
    for (const panel of [p1, p2]) {
      change(panel, 'dp-run-provider', 'a')
      change(panel, 'dp-run-model', 'm2')
    }
    change(ui.settings, 'dp-dup-keep-1', '')
    pressId(ui.settings, 'dp-dup-apply')
    await nextTurn()
    await nextTurn()
    assert.equal(ui.refusals.length, 0)
    assert.equal(ui.hostValue().providers.length, 1)
    // External pairing alone would keep identical twin lineage; both panels must apply explicit origin and expire.
    for (const panel of [p1, p2]) {
      assert.equal(selectState(panel, 'dp-run-provider').value, 'a')
      assert.equal(selectState(panel, 'dp-run-model').value, 'm1')
    }
  })
}

test('Minor-2 cost 68 pairs identically at group size 12 (exact DP) and 13 (>12 local greedy)', () => {
  for (const groupSize of [12, 13]) {
    const pair = pairCostFixture(2)
    const fillers = Array.from({ length: groupSize - 1 }, (_, i) => ({ ...provider('a', 'Filler ' + i, 'mKeep', 'mAlt'), baseUrl: 'https://filler-' + i + '.invalid' }))
    const ui = setup(config([pair.prev, ...fillers], 'a', { a: 'mAlt' }), { queued: true })
    const panel = ui.panel()
    change(panel, 'dp-run-provider', 'a')
    change(panel, 'dp-run-model', 'mKeep')
    ui.publish(config([pair.next], 'a', { a: 'mAlt' }))
    assert.equal(selectState(panel, 'dp-run-model').value, 'mKeep', 'groupSize=' + groupSize)
  }
})

test('Minor-2 cost 100 tie against two-unmatched marginal 100 expires identically at group size 1 and 2', () => {
  for (const groupSize of [1, 2]) {
    const pair = pairCostFixture(3)
    const filler = { ...provider('a', 'Filler other anchor', 'mKeep', 'mAlt'), baseUrl: 'https://filler-anchor.invalid' }
    const prev = groupSize === 1 ? [pair.prev] : [pair.prev, filler]
    const ui = setup(config(prev, 'a', { a: 'mAlt' }), { queued: true })
    const panel = ui.panel()
    change(panel, 'dp-run-provider', 'a')
    change(panel, 'dp-run-model', 'mKeep')
    ui.publish(config([pair.next], 'a', { a: 'mAlt' }))
    assert.equal(selectState(panel, 'dp-run-model').value, 'mAlt', 'groupSize=' + groupSize)
  }
})

test('Minor-2 cost 101 above two-unmatched marginal 100 expires identically at group size 1 and 13', () => {
  for (const groupSize of [1, 13]) {
    const pair = pairCostFixture(3, 'x')
    const fillers = Array.from({ length: groupSize - 1 }, (_, i) => ({ ...provider('a', 'Filler ' + i, 'mKeep', 'mAlt'), baseUrl: 'https://filler-' + i + '.invalid' }))
    const ui = setup(config([pair.prev, ...fillers], 'a', { a: 'mAlt' }), { queued: true })
    const panel = ui.panel()
    change(panel, 'dp-run-provider', 'a')
    change(panel, 'dp-run-model', 'mKeep')
    ui.publish(config([pair.next], 'a', { a: 'mAlt' }))
    assert.equal(selectState(panel, 'dp-run-model').value, 'mAlt', 'groupSize=' + groupSize)
  }
})

for (const queued of [false, true]) {
  for (const renderBetween of [false, true]) {
    test(`Minor-3 external [A,B]->[B renamed,A renamed] edit-cost tie expires manual model without displacement tie-break (queued=${queued}, renderBetween=${renderBetween})`, async () => {
      const rowA = provider('a', 'First', 'm1', 'm2')
      const rowB = provider('a', 'Second', 'm1', 'm2')
      const requests = []
      const ui = setup(config([rowA, rowB], 'a', { a: 'm1' }), { queued, run: okRun(requests) })
      const panel = ui.panel()
      change(panel, 'dp-run-provider', 'a')
      change(panel, 'dp-run-model', 'm2')
      assert.equal(selectState(panel, 'dp-run-model').value, 'm2')
      ui.publish(config([{ ...rowB, displayName: 'Row B' }, { ...rowA, displayName: 'Row A' }], 'a', { a: 'm1' }))
      if (renderBetween) panel()
      assert.equal(selectState(panel, 'dp-run-provider').value, 'a')
      assert.equal(selectState(panel, 'dp-run-model').value, 'm1')
      change(panel, 'dp-q-0-instructions', 'Run default after ambiguous rename swap')
      pressId(panel, 'dp-run-submit')
      await nextTurn()
      assert.deepEqual(requests.map((req) => [req.provider, req.model]), [['a', 'm1']])
    })
  }
}

test('Minor-3 preserves clean first-row in-place rename and exact-branch all-identical predecessor tie', () => {
  const rowA = provider('a', 'First', 'm1', 'm2')
  const rowB = provider('a', 'Second', 'm1', 'm2')
  const inPlaceUi = setup(config([rowA, rowB], 'a', { a: 'm1' }), { queued: true })
  const inPlacePanel = inPlaceUi.panel()
  change(inPlacePanel, 'dp-run-provider', 'a')
  change(inPlacePanel, 'dp-run-model', 'm2')
  inPlaceUi.publish(config([{ ...rowA, displayName: 'First cleanly renamed' }, rowB], 'a', { a: 'm1' }))
  assert.equal(selectState(inPlacePanel, 'dp-run-model').value, 'm2')

  const twin = provider('a', 'Twin', 'm1', 'm2')
  const tieUi = setup(config([structuredClone(twin), structuredClone(twin)], 'a', { a: 'm1' }), { queued: true })
  const tiePanel = tieUi.panel()
  change(tiePanel, 'dp-run-provider', 'a')
  change(tiePanel, 'dp-run-model', 'm2')
  tieUi.publish(config([{ ...twin, displayName: 'Twin edited' }], 'a', { a: 'm1' }))
  assert.equal(selectState(tiePanel, 'dp-run-model').value, 'm2')
})
