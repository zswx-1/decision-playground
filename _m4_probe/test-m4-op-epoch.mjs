/**
 * R7 (third review) regression suite: the settings page's asynchronous/state
 * management. Four defects this suite reproduces before the fix:
 *
 *  #1 A duplicate-id repair (or a row delete) shifts every stored index. A
 *     surviving editor kept its old index and its draft, so the next save
 *     targeted a different row. The fix closes and discards the editor on any
 *     structural change and says so.
 *  #2 A new delete / dedupe started by clearing the residual-credential queue,
 *     so an earlier failed `unset` (and its retry entry) vanished. The queue
 *     must merge by reference: new operations only append, successful clears
 *     remove only the cleared names, and a refused configuration write leaves
 *     the queue untouched.
 *  #3 Retrying a failed credential write reused the queued reference even
 *     after the stored row's effective reference changed. The retry must
 *     re-resolve the row from the latest configuration snapshot and, on a
 *     mismatch, stop and ask for re-entry instead of writing the old ref.
 *  #4 A slow `credentials.set()` that settles after the user switched rows or
 *     cancelled reopened the old row, restored the old failure list, cleared the
 *     new panel's input, closed it, or wrote the old staged value. Writes carry
 *     an operation generation + draft id; stale completions update nothing.
 *
 * Usage: node test-m4-op-epoch.mjs [file-url-or-path-to-index.js]
 */
import { readFileSync } from 'node:fs'
import {
  describeTarget, finish, installExitGuards, installedTargetUrl, resolveTarget
} from '../_probe_shared/probe-report.mjs'

installExitGuards('m4-test-op-epoch')
const target = resolveTarget(process.argv[2], installedTargetUrl('index.js'))
describeTarget(target, { probe: 'm4-test-op-epoch' })
const clientSource = readFileSync(new URL('./client.js', target), 'utf8')

const results = []
const check = (name, ok, detail) => results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ' :: ' + detail}`)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const namesOf = (providers) => (Array.isArray(providers) ? providers.map((entry) => entry.displayName).join(',') : '(none)')

/* --------------------------------------------------------------- client load */

/**
 * Mount the settings page with tiny hooks and a mutable configuration form.
 * The client bundle is the real one; only React and the Host services are
 * doubles. Every render resets the hook cursor, like one component render.
 * @param {object} initialValue - configuration snapshot value.
 * @param {object} credentials - credential RPC double.
 * @returns {object} mounted harness.
 */
function createHarness(initialValue, credentials) {
  let loaded = null
  const hookState = []
  const effectDeps = []
  let hookIndex = 0
  const react = {
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
    useState: (initial) => {
      const slot = hookIndex
      hookIndex += 1
      if (!(slot in hookState)) hookState[slot] = typeof initial === 'function' ? initial() : initial
      return [hookState[slot], (next) => { hookState[slot] = typeof next === 'function' ? next(hookState[slot]) : next }]
    },
    useEffect: (effect, deps) => {
      const slot = hookIndex
      hookIndex += 1
      const previous = effectDeps[slot]
      const unchanged = previous !== undefined && Array.isArray(deps) && Array.isArray(previous.deps)
        && deps.length === previous.deps.length && deps.every((value, index) => Object.is(value, previous.deps[index]))
      if (unchanged) return
      if (previous !== undefined && typeof previous.cleanup === 'function') previous.cleanup()
      effectDeps[slot] = { deps: Array.isArray(deps) ? deps.slice() : undefined, cleanup: effect() }
    }
  }
  const styleNode = { setAttribute() {}, textContent: '', remove() {} }
  globalThis.window = { __ModuleLoader__: { load: (entry) => { loaded = entry } }, confirm: () => true }
  globalThis.document = { createElement: () => styleNode, head: { appendChild() {} } }
  Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { writeText: async () => {} } }, configurable: true })
  new Function('window', 'document', 'navigator', clientSource)(globalThis.window, globalThis.document, globalThis.navigator)
  const api = loaded.factory((name) => {
    if (name === 'react') return react
    throw new Error('unexpected require: ' + name)
  })

  const state = { value: initialValue, failNext: false }
  const mutateOps = []
  const listeners = new Set()
  let snapshot = { status: 'ready', writable: true, value: state.value }
  const publish = () => {
    snapshot = { status: 'ready', writable: true, value: state.value }
    for (const listener of listeners) listener()
  }
  const form = {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    mutate: async (ops) => {
      mutateOps.push(ops)
      if (state.failNext) {
        state.failNext = false
        return false
      }
      const next = { ...state.value }
      for (const op of ops) {
        if (op.op === 'set' && Array.isArray(op.path) && op.path.length === 1) next[op.path[0]] = op.value
      }
      state.value = next
      publish()
      return true
    }
  }
  let face = null
  const ctx = {
    effect: (factory) => { const cleanup = factory(); return () => { if (typeof cleanup === 'function') cleanup() } },
    locale: { bind: () => (key) => 'T:' + key, register: () => () => {} },
    configForms: { get: () => form },
    remote: { credentials },
    slots: {
      inject: (name, provide) => { provide(); return () => {} },
      register: (options, component) => {
        face = { ...(typeof options.inject === 'function' ? options.inject() : {}), component }
        return () => {}
      }
    }
  }
  api.apply(ctx)
  return {
    api,
    mutateOps,
    render() { hookIndex = 0; return face.component({ ...face, view: 'page' }) },
    setValue(value) { state.value = value; publish() },
    failNextMutate() { state.failNext = true },
    value() { return state.value }
  }
}

/** Credential RPC double: stored set, recorded calls, one-shot failures, hold gate. */
function createCredentials(options = {}) {
  const stored = new Set(options.configured ?? [])
  const setCalls = []
  const unsetCalls = []
  const describeCalls = []
  const failSetOnce = new Set(options.failSetOnce ?? [])
  const failUnsetOnce = new Set(options.failUnsetOnce ?? [])
  const unsetBehavior = options.unsetBehavior
  let gate = null
  return {
    stored,
    setCalls,
    unsetCalls,
    describeCalls,
    failSetOnce,
    failUnsetOnce,
    holdSet(promise) { gate = promise },
    describe: async (refs) => {
      describeCalls.push(refs)
      const value = {}
      for (const ref of refs) if (stored.has(ref)) value[ref] = { configured: true, source: 'stored', writable: true }
      return { ok: true, value }
    },
    set: async (ref, value) => {
      setCalls.push([ref, value])
      if (gate !== null) return gate
      if (failSetOnce.has(ref)) {
        failSetOnce.delete(ref)
        return { ok: false }
      }
      stored.add(ref)
      return { ok: true }
    },
    unset: async (ref) => {
      unsetCalls.push(ref)
      if (failUnsetOnce.has(ref)) {
        failUnsetOnce.delete(ref)
        return { ok: false }
      }
      if (unsetBehavior !== undefined && unsetBehavior(ref) === false) return { ok: false }
      stored.delete(ref)
      return { ok: true }
    }
  }
}

/* ------------------------------------------------------------------ UI walk */

function walk(node, visit) {
  if (node === null || node === undefined) return
  if (Array.isArray(node)) { for (const child of node) walk(child, visit); return }
  if (typeof node !== 'object') return
  visit(node)
  for (const child of node.children ?? []) walk(child, visit)
}
function findAll(root, predicate) {
  const found = []
  walk(root, (node) => { if (predicate(node)) found.push(node) })
  return found
}
function textOf(node) {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (node === null || node === undefined) return ''
  if (Array.isArray(node)) return node.map(textOf).join(' ')
  if (typeof node !== 'object') return ''
  return (node.children ?? []).map(textOf).join(' ')
}
const byId = (root, id) => findAll(root, (node) => node.props?.id === id)[0]
const byText = (root, text) => findAll(root, (node) => node.type === 'button' && textOf(node).includes(text))[0]
const editButtons = (root) => findAll(root, (node) => node.type === 'button' && textOf(node) === 'T:edit')
const deleteButtons = (root) => findAll(root, (node) => node.type === 'button' && textOf(node) === 'T:remove')

async function settle(harness) {
  await sleep(15)
  let tree = harness.render()
  await sleep(5)
  tree = harness.render()
  return tree
}
function fill(tree, id, value) {
  byId(tree, id)?.props.onChange({ target: { value } })
}
async function fillField(harness, tree, id, value) {
  fill(tree, id, value)
  return settle(harness)
}
function providerRow(id, displayName, credentialRef, extra = {}) {
  return {
    id,
    kind: 'system-one',
    displayName,
    baseUrl: 'https://gateway.example/v1',
    endpoint: '/v1/systemone',
    retryPolicy: 'default',
    credentialRef,
    models: [{ label: 'm', id: 'm' }],
    ...extra
  }
}
const configOf = (providers) => ({ defaultProvider: providers[0]?.id ?? '', defaultModels: {}, timeoutMs: 30000, providers })
const lastProviders = (harness) => harness.mutateOps.at(-1)?.find((op) => op.path?.[0] === 'providers')?.value ?? []

/* ================================================================ #1 repair */

{
  const rows = [
    providerRow('dup', 'Old One', 'DUP_ONE_KEY'),
    providerRow('dup', 'Old Two', 'DUP_TWO_KEY'),
    providerRow('alpha', 'Alpha', 'ALPHA_KEY'),
    providerRow('zeta', 'Zeta', 'ZETA_KEY')
  ]
  const credentials = createCredentials({ configured: ['DUP_ONE_KEY', 'DUP_TWO_KEY', 'ALPHA_KEY', 'ZETA_KEY'] })
  const harness = createHarness(configOf(rows), credentials)
  let tree = await settle(harness)

  const edits = editButtons(tree)
  check('#1 the four-row repro renders four edit controls', edits.length === 4, 'n=' + edits.length)
  edits[2]?.props.onClick()
  tree = await settle(harness)
  check('#1 the editor opens on Alpha', byId(tree, 'dp-name')?.props.value === 'Alpha', String(byId(tree, 'dp-name')?.props.value))
  check('#1 Alpha staged a credential draft', byId(tree, 'dp-secret') !== undefined)

  byId(tree, 'dp-dup-keep-1')?.props.onChange()
  tree = await settle(harness)
  byId(tree, 'dp-dup-apply')?.props.onClick()
  tree = await settle(harness)

  const repaired = lastProviders(harness)
  check('#1 the repair converges to Old Two, Alpha, Zeta', namesOf(repaired) === 'Old Two,Alpha,Zeta', namesOf(repaired))
  const staleEditor = byId(tree, 'dp-secret') !== undefined || byId(tree, 'dp-name') !== undefined
  check('#1 a structural repair closes the surviving editor and discards its draft', staleEditor === false, String(staleEditor))
  check('#1 the page says the structure changed and the editor was closed', textOf(tree).includes('T:editorClosedByStructure'), textOf(tree).slice(0, 400))

  if (staleEditor) byText(tree, 'T:cancel')?.props.onClick()
  tree = await settle(harness)
  editButtons(tree)[2]?.props.onClick()
  tree = await settle(harness)
  check('#1 the survivor row reopens with its own draft', byId(tree, 'dp-name')?.props.value === 'Zeta', String(byId(tree, 'dp-name')?.props.value))
  const writesBefore = harness.mutateOps.length
  byText(tree, 'T:save')?.props.onClick()
  tree = await settle(harness)
  const finalRows = lastProviders(harness)
  check('#1 saving after the repair writes the opened row, never another row',
    harness.mutateOps.length === writesBefore + 1 && namesOf(finalRows) === 'Old Two,Alpha,Zeta'
      && finalRows[1]?.credentialRef === 'ALPHA_KEY' && finalRows[2]?.credentialRef === 'ZETA_KEY',
    JSON.stringify({ writes: harness.mutateOps.length - writesBefore, rows: namesOf(finalRows) }))
  check('#1 the repair itself is one write', harness.mutateOps.length === 2, 'writes=' + harness.mutateOps.length)
}

/* ==================================================== #1 delete closes editor */

{
  const rows = [providerRow('aa', 'One', 'ONE_KEY'), providerRow('bb', 'Two', 'TWO_KEY')]
  const credentials = createCredentials({ configured: ['ONE_KEY', 'TWO_KEY'] })
  const harness = createHarness(configOf(rows), credentials)
  let tree = await settle(harness)
  editButtons(tree)[1]?.props.onClick()
  tree = await settle(harness)
  check('#1 the second row editor is open before the delete', byId(tree, 'dp-name')?.props.value === 'Two', String(byId(tree, 'dp-name')?.props.value))
  deleteButtons(tree)[0]?.props.onClick()
  tree = await settle(harness)
  check('#1 a row delete leaves the remaining structure intact', namesOf(harness.value().providers) === 'Two', namesOf(harness.value().providers))
  check('#1 a row delete also closes the surviving editor', byId(tree, 'dp-secret') === undefined && byId(tree, 'dp-name') === undefined)
  check('#1 the delete path shows the structure-changed notice', textOf(tree).includes('T:editorClosedByStructure'), textOf(tree).slice(0, 400))
}

/* ============================================================= #2 queue merge */

{
  const rows = [providerRow('aa', 'Alpha Row', 'AA_KEY'), providerRow('bb', 'Beta Row', 'BB_KEY')]
  const credentials = createCredentials({
    configured: ['AA_KEY', 'BB_KEY'],
    failUnsetOnce: ['AA_KEY', 'BB_KEY']
  })
  const harness = createHarness(configOf(rows), credentials)
  let tree = await settle(harness)

  deleteButtons(tree)[0]?.props.onClick()
  tree = await settle(harness)
  check('#2 the failed delete leaves its reference and a retry control', textOf(tree).includes('AA_KEY') && byId(tree, 'dp-retry-cleanup') !== undefined, textOf(tree).slice(0, 400))

  harness.failNextMutate()
  deleteButtons(tree)[0]?.props.onClick()
  tree = await settle(harness)
  check('#2 a refused configuration write does not clear the pending queue', textOf(tree).includes('AA_KEY') && textOf(tree).includes('T:saveRefused'), textOf(tree).slice(0, 400))
  check('#2 the refused delete leaves the stored row in place', namesOf(harness.value().providers) === 'Beta Row', namesOf(harness.value().providers))

  deleteButtons(tree)[0]?.props.onClick()
  tree = await settle(harness)
  check('#2 a later delete keeps the earlier failed reference', textOf(tree).includes('AA_KEY'), textOf(tree).slice(0, 500))
  check('#2 both pending references are in the merged queue', textOf(tree).includes('AA_KEY') && textOf(tree).includes('BB_KEY'), textOf(tree).slice(0, 500))

  /* Retry: AA clears, BB still fails; only the cleared name leaves the queue. */
  credentials.failUnsetOnce.add('BB_KEY')
  const before = credentials.unsetCalls.length
  byId(tree, 'dp-retry-cleanup')?.props.onClick()
  tree = await settle(harness)
  const retried = credentials.unsetCalls.slice(before)
  check('#2 the retry re-attempts both queued references', retried.includes('AA_KEY') && retried.includes('BB_KEY'), JSON.stringify(retried))
  check('#2 a successful clear removes only the cleared reference', !textOf(tree).includes('AA_KEY') && textOf(tree).includes('BB_KEY'), textOf(tree).slice(0, 500))
  check('#2 the still-failed reference keeps its retry control', byId(tree, 'dp-retry-cleanup') !== undefined && textOf(tree).includes('T:credentialCleanupFailed'), textOf(tree).slice(0, 400))
}

/* ========================================================== #3 reference drift */

{
  const clef = providerRow('clef-9', 'Clef Nine', 'CLEF9_KEY', {
    kind: 'clef',
    endpoint: '/accounts/{accountId}/ai/run/@cf/cloudflare/{model}',
    extraCredentialRef: 'ORPHAN_ACCOUNT'
  })
  const credentials = createCredentials({ configured: ['CLEF9_KEY', 'ORPHAN_ACCOUNT'] })
  credentials.failSetOnce.add('ORPHAN_ACCOUNT')
  const harness = createHarness(configOf([clef]), credentials)
  let tree = await settle(harness)

  editButtons(tree)[0]?.props.onClick()
  tree = await settle(harness)
  tree = await fillField(harness, tree, 'dp-account', 'ACCOUNT_STAGED')
  byText(tree, 'T:save')?.props.onClick()
  tree = await settle(harness)
  check('#3 the failed account-id write keeps the editor and names the old reference',
    textOf(tree).includes('T:credentialSaveFailed') && textOf(tree).includes('ORPHAN_ACCOUNT'), textOf(tree).slice(0, 500))

  /* External configuration edit: the same row now reads a different ref. */
  harness.setValue(configOf([{ ...clef, extraCredentialRef: 'NEW_ACCOUNT' }]))
  tree = await settle(harness)
  const before = credentials.setCalls.length
  byId(tree, 'dp-retry-credential-save')?.props.onClick()
  tree = await settle(harness)
  const retried = credentials.setCalls.slice(before)
  check('#3 a changed reference stops the retry before any write', retried.length === 0, JSON.stringify(retried))
  check('#3 the old reference is never written again', !retried.some(([ref]) => ref === 'ORPHAN_ACCOUNT'), JSON.stringify(retried))
  check('#3 the new reference is not silently adopted either', !retried.some(([ref]) => ref === 'NEW_ACCOUNT'), JSON.stringify(retried))
  check('#3 the page asks for re-entry instead of claiming success', textOf(tree).includes('T:credentialRefChanged') && !textOf(tree).includes('T:globalSaved'), textOf(tree).slice(0, 500))
}

/* ==================================================== #4 slow set, switch row */

{
  const rows = [providerRow('aa', 'Alpha Row', 'AA_KEY'), providerRow('bb', 'Beta Row', 'BB_KEY')]
  const credentials = createCredentials({ configured: ['AA_KEY', 'BB_KEY'] })
  let resolveGate
  const gate = new Promise((resolve) => { resolveGate = resolve })
  credentials.holdSet(gate)
  const harness = createHarness(configOf(rows), credentials)
  let tree = await settle(harness)

  editButtons(tree)[0]?.props.onClick()
  tree = await settle(harness)
  tree = await fillField(harness, tree, 'dp-secret', 'STAGED_A')
  byText(tree, 'T:save')?.props.onClick()
  await sleep(15)
  check('#4 the slow credential write is in flight', credentials.setCalls.length === 1 && credentials.setCalls[0][0] === 'AA_KEY', JSON.stringify(credentials.setCalls))

  tree = harness.render()
  editButtons(tree)[1]?.props.onClick()
  tree = await settle(harness)
  check('#4 switching rows opens the second editor', byId(tree, 'dp-name')?.props.value === 'Beta Row', String(byId(tree, 'dp-name')?.props.value))
  tree = await fillField(harness, tree, 'dp-secret', 'STAGED_B')

  resolveGate({ ok: false })
  await sleep(20)
  tree = await settle(harness)
  check('#4 a stale completion does not reopen the old row', byId(tree, 'dp-name')?.props.value === 'Beta Row', String(byId(tree, 'dp-name')?.props.value))
  check('#4 a stale completion does not clear the new input', byId(tree, 'dp-secret')?.props.value === 'STAGED_B', String(byId(tree, 'dp-secret')?.props.value))
  check('#4 a stale completion does not restore the old failure list', byId(tree, 'dp-credential-save-failed') === undefined, textOf(tree).slice(0, 500))
  check('#4 a stale completion does not close the new panel', byId(tree, 'dp-secret') !== undefined)
}

/* ========================================================= #4 slow set, cancel */

{
  const rows = [providerRow('aa', 'Alpha Row', 'AA_KEY')]
  const credentials = createCredentials({ configured: ['AA_KEY'] })
  let resolveGate
  const gate = new Promise((resolve) => { resolveGate = resolve })
  credentials.holdSet(gate)
  const harness = createHarness(configOf(rows), credentials)
  let tree = await settle(harness)

  editButtons(tree)[0]?.props.onClick()
  tree = await settle(harness)
  tree = await fillField(harness, tree, 'dp-secret', 'STAGED_CANCEL')
  byText(tree, 'T:save')?.props.onClick()
  await sleep(15)
  check('#4 the cancel case reaches the slow write', credentials.setCalls.length === 1, JSON.stringify(credentials.setCalls))

  byText(tree, 'T:cancel')?.props.onClick()
  tree = await settle(harness)
  check('#4 cancelling closes the editor before the write settles', byId(tree, 'dp-secret') === undefined)

  resolveGate({ ok: false })
  await sleep(20)
  tree = await settle(harness)
  check('#4 a stale completion does not reopen the cancelled editor', byId(tree, 'dp-secret') === undefined && byId(tree, 'dp-name') === undefined)
  check('#4 a stale completion does not restore a failure list after cancel', byId(tree, 'dp-credential-save-failed') === undefined, textOf(tree).slice(0, 400))
}

finish(results)
