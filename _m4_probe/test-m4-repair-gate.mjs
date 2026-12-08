/**
 * R6 (second review) regression suite: duplicate-id repair, residual-credential
 * retry, and failed credential writes.
 *
 * The first three fixes all touch the boundary between the settings page and
 * the Host configuration write gate. A client double whose `mutate` always
 * returns true cannot see the real failure (the first review's repair-view
 * probe did exactly that), so this suite builds the *real* runtime gate:
 *
 *   real `@deepseek-ai/cordis` from the asar carrier (same bootstrap as
 *   test-m4-bridge-wire.mjs and _m2_probe/hook-harness.mjs)
 *   → real index.js registered as a plugin
 *   → the config form double calls `fiber.resolveConfig(candidate)` before it
 *     stores anything, exactly like the config editor does.
 *
 * Cases:
 *  #1  three rows with one duplicate id: mark one, apply once, the real gate
 *      accepts and exactly one row is written (old bundle: every per-row delete
 *      sent a still-duplicated list and the gate refused it);
 *  #2  two duplicate groups converge in a single apply;
 *  #3  an unconverged write is still refused by the real gate, and the page
 *      reports the refusal instead of pretending to save;
 *  #4  an ordinary candidate with a duplicate id is still refused;
 *  #5  delete → unset fails → a new row reuses the reference → retry keeps the
 *      reference (describe still reports it, UI marks it Retained) and clears
 *      only the ownerless one;
 *  #6  configuration saved + credential set failed: the panel stays open with
 *      the staged value in memory, lists the failed reference, retries only
 *      that write, and the staged value never enters a config payload or a log;
 *  #7  leaving the panel discards the staged values.
 *
 * The probe extracts the real runtime from the installed DSH asar on first use
 * (the same `.carrier` bootstrap as test-m4-bridge-wire.mjs), so it also runs
 * on a fresh checkout without a pre-extracted tree.
 *
 * Usage: node test-m4-repair-gate.mjs [file-url-or-path-to-index.js]
 */
import { existsSync, mkdirSync, readFileSync, readSync, closeSync, openSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { describeTarget, finish, installExitGuards, installedTargetUrl, resolveTarget } from '../_probe_shared/probe-report.mjs'

installExitGuards('m4-test-repair-gate')
const target = resolveTarget(process.argv[2], installedTargetUrl('index.js'))
describeTarget(target, { probe: 'm4-test-repair-gate' })

const host = await import(target)
const clientSource = readFileSync(new URL('./client.js', target), 'utf8')

const here = dirname(fileURLToPath(import.meta.url))
const carrierRoot = join(here, '.carrier')
const carrierReady = join(carrierRoot, '.ready')

/**
 * Extract the real cordis runtime from the installed asar on first use. The
 * asar cannot be imported directly; this mirrors test-m4-bridge-wire.mjs but
 * keeps only cordis and the packages it imports, so this suite also runs on a
 * fresh checkout where no carrier exists yet.
 */
function ensureCarrier() {
  if (existsSync(carrierReady)) return
  const candidates = [
    process.env.DSH_ASAR,
    'D:/Program Files/DSH NEXT/resources/app.asar',
    'C:/Users/c7353/AppData/Local/Programs/DeepSeek Harness/resources/app.asar'
  ].filter((value) => typeof value === 'string' && value !== '')
  const asar = candidates.find((candidate) => existsSync(candidate))
  if (asar === undefined) throw new Error('DSH asar not found; set DSH_ASAR to resources/app.asar')
  const fd = openSync(asar, 'r')
  const head = Buffer.alloc(16)
  readSync(fd, head, 0, 16, 0)
  const headerSize = head.readUInt32LE(12)
  const headerBuf = Buffer.alloc(headerSize)
  readSync(fd, headerBuf, 0, headerSize, 16)
  const header = JSON.parse(headerBuf.toString('utf8'))
  // Chromium pickle: the payload starts two bytes after the JSON header.
  const base = 16 + headerSize + 2
  const find = (parts) => {
    let node = header
    for (const part of parts) {
      node = node?.files?.[part]
      if (node === undefined) return undefined
    }
    return node
  }
  const extracted = new Set()
  const queue = ['@deepseek-ai/cordis']
  while (queue.length > 0) {
    const spec = queue.shift()
    if (extracted.has(spec)) continue
    // The installed app may carry the runtime under `dsh/node_modules` (main
    // app) or at the archive root (the DSH NEXT tree); accept both layouts.
    const node = find(['dsh', 'node_modules', ...spec.split('/')]) ?? find(['node_modules', ...spec.split('/')])
    if (node === undefined) continue
    extracted.add(spec)
    const written = []
    const walk = (tree, rel) => {
      for (const [name, value] of Object.entries(tree.files ?? {})) {
        const childRel = `${rel}/${name}`
        if (value.files) { walk(value, childRel); continue }
        const outPath = join(carrierRoot, childRel)
        mkdirSync(dirname(outPath), { recursive: true })
        const buf = Buffer.alloc(value.size)
        readSync(fd, buf, 0, value.size, base + Number(value.offset))
        writeFileSync(outPath, buf)
        written.push(outPath)
      }
    }
    walk(node, `node_modules/${spec}`)
    const specifier = /(?:from\s*|\bimport\s*\(\s*|require\(\s*)['"]([^'"]+)['"]/g
    for (const file of written) {
      if (!/\.(?:js|mjs|cjs)$/.test(file)) continue
      for (const match of readFileSync(file, 'utf8').matchAll(specifier)) {
        const dep = match[1]
        if (dep.startsWith('.') || dep.startsWith('node:') || dep.startsWith('data:')) continue
        const packageName = dep.startsWith('@') ? dep.split('/').slice(0, 2).join('/') : dep.split('/')[0]
        if (!extracted.has(packageName)) queue.push(packageName)
      }
    }
  }
  closeSync(fd)
  mkdirSync(carrierRoot, { recursive: true })
  writeFileSync(carrierReady, `${asar}\n`)
}
ensureCarrier()
const { Context } = await import(pathToFileURL(join(carrierRoot, 'node_modules', '@deepseek-ai', 'cordis', 'lib', 'index.js')).href)

const results = []
const check = (name, ok, detail) => results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ' :: ' + detail}`)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const isFn = (object, name) => object !== null && typeof object === 'object' && typeof object[name] === 'function'

const row = (id, displayName, extra = {}) => ({
  id,
  kind: 'system-one',
  displayName,
  baseUrl: 'https://gateway.example/v1',
  endpoint: '/v1/systemone',
  retryPolicy: 'default',
  credentialRef: (('ACME_' + displayName).toUpperCase().replace(/[^A-Z0-9]/g, '_')) + '_KEY',
  models: [{ label: displayName, id: 'm' }],
  ...extra
})
const configOf = (providers) => ({ defaultProvider: providers[0]?.id ?? '', defaultModels: {}, timeoutMs: 30000, providers })

/* ------------------------------------------------------------------ runtime */

async function createRuntime(initialConfig) {
  const warnings = []
  const root = new Context()
  const plainWarn = root.logger.warn.bind(root.logger)
  root.logger.warn = (...args) => { warnings.push(args.map(String).join(' ')); plainWarn(...args) }
  root.provide('credentials', {})
  root.provide('configEditor', {})
  root.provide('tools', {})
  root.provide('settings', { configure() {} })
  const fiber = root.plugin({ ...host, inject: [] }, initialConfig)
  await fiber
  return { root, fiber, warnings }
}

/**
 * Configuration form double: applies top-level `set` operations, but only after
 * the real fiber gate resolved the candidate. The gate is the production
 * `internal/config` listener registered by index.js apply, not a reimplementation.
 */
function createConfigForm(runtime, initialValue) {
  const state = { value: initialValue }
  const mutateOps = []
  const gateAttempts = []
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
      const next = { ...state.value }
      for (const op of ops) {
        if (op.op === 'set' && Array.isArray(op.path) && op.path.length === 1) next[op.path[0]] = op.value
      }
      try {
        runtime.fiber.resolveConfig(next)
        state.value = next
        publish()
        gateAttempts.push({ ok: true })
        return true
      } catch (error) {
        gateAttempts.push({ ok: false, message: String(error && error.message) })
        return false
      }
    }
  }
  return { form, mutateOps, gateAttempts, state }
}

/* --------------------------------------------------------------- client load */

function loadClient(form, credentials) {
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
    render() { hookIndex = 0; return face.component({ ...face, view: 'page' }) }
  }
}

/** Credential RPC double with mutable stored values and one-shot failures. */
function createCredentials(configured) {
  const stored = new Set(configured)
  const setCalls = []
  const unsetCalls = []
  const failSetOnce = new Set()
  const failUnsetOnce = new Set()
  return {
    stored,
    setCalls,
    unsetCalls,
    failSetOnce,
    failUnsetOnce,
    describe: async (refs) => {
      const value = {}
      for (const ref of refs) {
        if (stored.has(ref)) value[ref] = { configured: true, source: 'stored', writable: true }
      }
      return { ok: true, value }
    },
    set: async (ref, value) => {
      setCalls.push([ref, value])
      if (failSetOnce.has(ref)) { failSetOnce.delete(ref); return { ok: false } }
      stored.add(ref)
      return { ok: true }
    },
    unset: async (ref) => {
      unsetCalls.push(ref)
      if (failUnsetOnce.has(ref)) { failUnsetOnce.delete(ref); return { ok: false } }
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
const buttonsByText = (root, text) => findAll(root, (node) => node.type === 'button' && textOf(node) === text)
const rowDeleteButtons = (root) => buttonsByText(root, 'T:remove')

async function settle(harness) {
  await sleep(15)
  let tree = harness.render()
  await sleep(5)
  tree = harness.render()
  return tree
}

async function openCustomForm(harness) {
  let tree = await settle(harness)
  byText(tree, 'T:addProvider')?.props.onClick()
  tree = await settle(harness)
  byText(tree, 'T:customApi')?.props.onClick()
  return await settle(harness)
}

function fill(tree, id, value) {
  byId(tree, id)?.props.onChange({ target: { value } })
}

/**
 * Fill several text inputs. Each field is set on a fresh render because every
 * onChange handler closes over the draft of the render it came from; applying
 * two stale handlers in a row would let the second overwrite the first edit.
 * @param {object} harness - mounted page harness.
 * @param {Array<[string, string]>} entries - input id and its new value.
 * @returns {Promise<object>} the settled tree.
 */
async function fillFields(harness, entries) {
  let tree = harness.render()
  for (const [id, value] of entries) {
    fill(tree, id, value)
    tree = await settle(harness)
  }
  return tree
}

/* ================================================================== #1+#2+#3+#4 */

{
  const alpha = row('acme', 'Alpha Acme', { credentialRef: 'ACME_ALPHA_KEY' })
  const beta = row('acme', 'Beta Acme', { credentialRef: 'ACME_BETA_KEY' })
  const gamma = row('acme', 'Gamma Acme', { credentialRef: 'ACME_GAMMA_KEY' })
  const initial = configOf([alpha, beta, gamma])
  const runtime = await createRuntime(initial)
  const credentials = createCredentials([])
  const configForm = createConfigForm(runtime, initial)
  const harness = loadClient(configForm.form, credentials)
  let tree = await settle(harness)

  check('#1 the repair view renders for a repeated id', byId(tree, 'dp-duplicate-providers') !== undefined)
  const radios = findAll(tree, (node) => node.type === 'input' && typeof node.props?.id === 'string' && node.props.id.startsWith('dp-dup-keep-'))
  check('#1 three duplicate rows offer three keep-markers', radios.length === 3, 'n=' + radios.length)
  check('#1 the apply control exists', byId(tree, 'dp-dup-apply') !== undefined)
  check('#1 the undo control exists', byId(tree, 'dp-dup-undo') !== undefined)

  /* Unresolved apply must not write anything. */
  byId(tree, 'dp-dup-apply')?.props.onClick()
  tree = await settle(harness)
  check('#1 apply before choosing every group is refused locally', textOf(tree).includes('T:duplicateUnresolved'), textOf(tree).slice(0, 300))
  check('#1 the unresolved apply performed no configuration write', configForm.mutateOps.length === 0, 'writes=' + configForm.mutateOps.length)

  /* Mark Beta (index 1) and apply once. */
  byId(tree, 'dp-dup-keep-1')?.props.onChange()
  tree = await settle(harness)
  check('#1 the marked row reads as kept', textOf(tree).includes('T:dedupeKeep'), textOf(tree).slice(0, 400))
  byId(tree, 'dp-dup-apply')?.props.onClick()
  tree = await settle(harness)
  const writes = configForm.mutateOps
  const written = writes.at(-1)?.find((op) => op.path?.[0] === 'providers')?.value ?? []
  check('#1 the repair is exactly one configuration write', writes.length === 1, 'writes=' + writes.length)
  check('#1 the real cordis gate accepted the converged list', configForm.gateAttempts.at(-1)?.ok === true, JSON.stringify(configForm.gateAttempts))
  check('#1 one row survives with the marked identity', written.length === 1 && written[0]?.displayName === 'Beta Acme', JSON.stringify(written.map((entry) => entry.displayName)))
  check('#1 the repair view disappears after the converged write', byId(tree, 'dp-duplicate-providers') === undefined)
  check('#1 the kept row own credential is not cleared', !credentials.unsetCalls.includes('ACME_BETA_KEY'), JSON.stringify(credentials.unsetCalls))
  check('#1 the removed rows own credentials are cleared', credentials.unsetCalls.includes('ACME_ALPHA_KEY') && credentials.unsetCalls.includes('ACME_GAMMA_KEY'), JSON.stringify(credentials.unsetCalls))

  /* #2 two duplicate groups in one apply. */
  const first = row('acme', 'Acme One', { credentialRef: 'ACME_ONE_KEY' })
  const second = row('acme', 'Acme Two', { credentialRef: 'ACME_TWO_KEY' })
  const b1 = row('beta', 'Beta One', { credentialRef: 'BETA_ONE_KEY' })
  const b2 = row('beta', 'Beta Two', { credentialRef: 'BETA_TWO_KEY' })
  const b3 = row('beta', 'Beta Three', { credentialRef: 'BETA_THREE_KEY' })
  const two = configOf([first, second, b1, b2, b3])
  const runtime2 = await createRuntime(two)
  const credentials2 = createCredentials([])
  const form2 = createConfigForm(runtime2, two)
  const harness2 = loadClient(form2.form, credentials2)
  let tree2 = await settle(harness2)
  const radios2 = findAll(tree2, (node) => node.type === 'input' && typeof node.props?.id === 'string' && node.props.id.startsWith('dp-dup-keep-'))
  check('#2 two duplicate groups expose five keep-markers', radios2.length === 5, 'n=' + radios2.length)
  byId(tree2, 'dp-dup-keep-1')?.props.onChange()
  tree2 = await settle(harness2)
  byId(tree2, 'dp-dup-keep-4')?.props.onChange()
  tree2 = await settle(harness2)
  byId(tree2, 'dp-dup-apply')?.props.onClick()
  tree2 = await settle(harness2)
  const written2 = form2.mutateOps.at(-1)?.find((op) => op.path?.[0] === 'providers')?.value ?? []
  check('#2 both groups converge in one write', form2.mutateOps.length === 1 && written2.length === 2, JSON.stringify({ writes: form2.mutateOps.length, rows: written2.length }))
  check('#2 the converged list is unique', new Set(written2.map((entry) => entry.id)).size === written2.length, JSON.stringify(written2.map((entry) => entry.id)))
  check('#2 the real gate accepted the two-group repair', form2.gateAttempts.at(-1)?.ok === true, JSON.stringify(form2.gateAttempts))
  check('#2 the chosen rows survive', written2.map((entry) => entry.displayName).sort().join(',') === 'Acme Two,Beta Three', JSON.stringify(written2.map((entry) => entry.displayName)))

  /* #3 an unconverged ordinary delete still reaches the real gate and is refused. */
  const three = configOf([row('acme', 'One'), row('acme', 'Two'), row('acme', 'Three')])
  const runtime3 = await createRuntime(three)
  const form3 = createConfigForm(runtime3, three)
  const harness3 = loadClient(form3.form, createCredentials([]))
  let tree3 = await settle(harness3)
  rowDeleteButtons(tree3)[0]?.props.onClick()
  tree3 = await settle(harness3)
  check('#3 an unconverged delete attempts one write', form3.mutateOps.length === 1, 'writes=' + form3.mutateOps.length)
  check('#3 the real gate refuses a still-duplicated candidate', form3.gateAttempts.at(-1)?.ok === false
    && /used by more than one provider/.test(form3.gateAttempts.at(-1)?.message ?? '')
    && /"acme"/.test(form3.gateAttempts.at(-1)?.message ?? ''), JSON.stringify(form3.gateAttempts))
  check('#3 the page reports the Host refusal instead of saving', textOf(tree3).includes('T:saveRefused'), textOf(tree3).slice(0, 300))
  check('#3 the stored list is unchanged after the refusal', form3.state.value.providers.length === 3, 'rows=' + form3.state.value.providers.length)

  /* #4 the ordinary rule is unchanged: duplicates refused, unique accepted. */
  let duplicateGateMessage
  try {
    runtime3.fiber.resolveConfig(configOf([row('acme', 'Again'), row('acme', 'Later')]))
  } catch (error) {
    duplicateGateMessage = String(error && error.message)
  }
  check('#4 the real gate still refuses an ordinary duplicate candidate', /used by more than one provider/.test(duplicateGateMessage ?? ''), duplicateGateMessage)
  let uniqueGateMessage = '(accepted)'
  try {
    runtime3.fiber.resolveConfig(configOf([row('acme', 'Only')]))
  } catch (error) {
    uniqueGateMessage = String(error && error.message)
  }
  check('#4 the real gate still accepts a unique candidate', uniqueGateMessage === '(accepted)', uniqueGateMessage)

  await runtime3.fiber.dispose()
  await runtime2.fiber.dispose()
  await runtime.fiber.dispose()
}

/* ================================================================== #5 */

{
  const keyRef = isFn(host, 'apiKeyRef') ? host.apiKeyRef('clef-9') : 'DECISION_PLAYGROUND_CLEF_9_API_KEY'
  const orphanRef = 'ORPHAN_ACCOUNT'
  const clef = row('clef-9', 'Clef Nine', { kind: 'clef', credentialRef: keyRef, extraCredentialRef: orphanRef, endpoint: '/accounts/{accountId}/ai/run/@cf/cloudflare/{model}' })
  const initial = configOf([clef])
  const runtime = await createRuntime(initial)
  const credentials = createCredentials([keyRef, orphanRef])
  credentials.failUnsetOnce.add(keyRef)
  credentials.failUnsetOnce.add(orphanRef)
  const configForm = createConfigForm(runtime, initial)
  const harness = loadClient(configForm.form, credentials)
  let tree = await settle(harness)

  tree = await settle(harness)
  rowDeleteButtons(tree)[0]?.props.onClick()
  tree = await settle(harness)
  check('#5 the failed deletion lists both residual references', textOf(tree).includes('T:credentialCleanupFailed')
    && textOf(tree).includes(keyRef) && textOf(tree).includes(orphanRef), textOf(tree).slice(0, 500))

  /* Re-add a row that derives the very reference the failed delete left behind. */
  tree = await openCustomForm(harness)
  tree = await fillFields(harness, [
    ['dp-new-id', 'clef-9'],
    ['dp-new-name', 'Clef Nine Again'],
    ['dp-new-base-url', 'https://gateway.example/v1']
  ])
  byText(tree, 'T:save')?.props.onClick()
  tree = await settle(harness)
  check('#5 the reused row saved through the real gate', configForm.gateAttempts.at(-1)?.ok === true
    && configForm.state.value.providers.some((entry) => entry.id === 'clef-9'), JSON.stringify({ gate: configForm.gateAttempts.at(-1), rows: configForm.state.value.providers.map((entry) => entry.id) }))
  check('#5 the reused reference is shown as retained, not as pending deletion', textOf(tree).includes('T:credentialCleanupRetained')
    && textOf(tree).includes('T:credentialRetainedBadge') && textOf(tree).includes(keyRef), textOf(tree).slice(0, 600))
  check('#5 the ownerless reference stays pending', textOf(tree).includes('T:credentialToClearBadge') && textOf(tree).includes(orphanRef), textOf(tree).slice(0, 600))
  check('#5 describe still reports the reused reference as stored', credentials.stored.has(keyRef) === true, String(credentials.stored.has(keyRef)))

  const beforeRetry = credentials.unsetCalls.length
  byId(tree, 'dp-retry-cleanup')?.props.onClick()
  tree = await settle(harness)
  const retried = credentials.unsetCalls.slice(beforeRetry)
  check('#5 the retry never unsets the reused reference', !retried.includes(keyRef), JSON.stringify(retried))
  check('#5 the retry clears the ownerless reference', retried.includes(orphanRef), JSON.stringify(retried))
  check('#5 after the retry the reused reference stays retained in the UI', textOf(tree).includes('T:credentialCleanupRetained')
    && textOf(tree).includes(keyRef) && textOf(tree).includes('T:credentialRetainedBadge'), textOf(tree).slice(0, 600))
  check('#5 a successful retry clears the pending-delete list', !textOf(tree).includes('T:credentialCleanupFailed'), textOf(tree).slice(0, 600))
  check('#5 the reused value is still configured', credentials.stored.has(keyRef), String(credentials.stored.has(keyRef)))
  byId(tree, 'dp-retained-dismiss')?.props.onClick()
  tree = await settle(harness)
  check('#5 the retained notice can be dismissed', byId(tree, 'dp-retained-credentials') === undefined)

  await runtime.fiber.dispose()
}

/* ================================================================== #6+#7 */

{
  const initial = configOf([])
  const runtime = await createRuntime(initial)
  const credentials = createCredentials([])
  const configForm = createConfigForm(runtime, initial)
  const harness = loadClient(configForm.form, credentials)
  const secret = 'FAKE_STAGED_SECRET_R6'

  let tree = await openCustomForm(harness)
  tree = await fillFields(harness, [
    ['dp-new-id', 'staged'],
    ['dp-new-name', 'Staged Provider'],
    ['dp-new-base-url', 'https://gateway.example/v1'],
    ['dp-new-secret', secret]
  ])
  const stagedRef = isFn(host, 'apiKeyRef') ? host.apiKeyRef('staged') : undefined
  if (stagedRef !== undefined) credentials.failSetOnce.add(stagedRef)

  const logs = []
  const original = { log: console.log, warn: console.warn, error: console.error }
  const capture = (name) => (...args) => { logs.push(args.map(String).join(' ')); original[name](...args) }
  console.log = capture('log'); console.warn = capture('warn'); console.error = capture('error')
  try {
    byText(tree, 'T:save')?.props.onClick()
    tree = await settle(harness)
  } finally {
    console.log = original.log; console.warn = original.warn; console.error = original.error
  }

  check('#6 the configuration write succeeded before the credential failure', configForm.state.value.providers.some((entry) => entry.id === 'staged'), JSON.stringify(configForm.state.value.providers.map((entry) => entry.id)))
  check('#6 the editor stays open after the credential failure', byId(tree, 'dp-secret') !== undefined, textOf(tree).slice(0, 400))
  check('#6 the staged value is still in the in-memory input', byId(tree, 'dp-secret')?.props.value === secret)
  check('#6 the failed reference is named', textOf(tree).includes('T:credentialSaveFailed') && textOf(tree).includes(stagedRef ?? 'STAGED'), textOf(tree).slice(0, 600))
  check('#6 a retry control is offered', byId(tree, 'dp-retry-credential-save') !== undefined)
  check('#6 the staged value never enters a configuration payload', !JSON.stringify(configForm.mutateOps).includes(secret))
  check('#6 the staged value never enters a log line', !logs.join('\n').includes(secret))

  const writesBeforeRetry = configForm.mutateOps.length
  byId(tree, 'dp-retry-credential-save')?.props.onClick()
  tree = await settle(harness)
  check('#6 a successful retry closes the editor and clears the staged value', byId(tree, 'dp-secret') === undefined && !textOf(tree).includes(secret), textOf(tree).slice(0, 400))
  check('#6 the retry did not rewrite the configuration', configForm.mutateOps.length === writesBeforeRetry, 'writes=' + configForm.mutateOps.length)
  check('#6 the value is stored after the retry', stagedRef !== undefined && credentials.stored.has(stagedRef), String(stagedRef !== undefined && credentials.stored.has(stagedRef)))

  /* #7 leaving the panel discards a staged value. */
  const secret2 = 'FAKE_STAGED_SECRET_R6_CANCEL'
  tree = await openCustomForm(harness)
  tree = await fillFields(harness, [
    ['dp-new-id', 'staged-cancel'],
    ['dp-new-name', 'Staged Cancel'],
    ['dp-new-base-url', 'https://gateway.example/v1'],
    ['dp-new-secret', secret2]
  ])
  const cancelRef = isFn(host, 'apiKeyRef') ? host.apiKeyRef('staged-cancel') : undefined
  if (cancelRef !== undefined) credentials.failSetOnce.add(cancelRef)
  byText(tree, 'T:save')?.props.onClick()
  tree = await settle(harness)
  check('#7 the second failure also keeps the panel open', byId(tree, 'dp-secret')?.props.value === secret2, textOf(tree).slice(0, 300))
  byText(tree, 'T:cancel')?.props.onClick()
  tree = await settle(harness)
  check('#7 cancel closes the panel and discards the staged value', byId(tree, 'dp-secret') === undefined && !textOf(tree).includes(secret2), textOf(tree).slice(0, 400))
  check('#7 the discarded staged value never enters a configuration payload', !JSON.stringify(configForm.mutateOps).includes(secret2))

  await runtime.fiber.dispose()
}

finish(results)
