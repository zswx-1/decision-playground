import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setImmediate } from 'node:timers/promises'

import { Config, apply as applyPlugin, readField } from '../../index.js'

const source = readFileSync(new URL('../../client.js', import.meta.url), 'utf8')
const { name: packageName } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))
export const nextTurn = () => setImmediate()

export function deferred() {
  let resolve
  const promise = new Promise((done) => { resolve = done })
  return { promise, resolve }
}

function hooks() {
  let current
  const react = {
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
    useState(initial) {
      const { values } = current
      const slot = current.cursor++
      if (!(slot in values)) values[slot] = typeof initial === 'function' ? initial() : initial
      return [values[slot], (value) => { values[slot] = typeof value === 'function' ? value(values[slot]) : value }]
    },
    useRef(initial) { return react.useState(() => ({ current: initial }))[0] },
    useEffect(effect, deps) {
      const { effects, pending } = current
      const slot = current.cursor++
      const before = effects[slot]
      if (before && deps && deps.length === before.deps?.length && deps.every((v, i) => Object.is(v, before.deps[i]))) return
      pending.push(() => {
        before?.cleanup?.()
        effects[slot] = { deps, cleanup: effect() }
      })
    }
  }
  return { react, mount(component, props) {
    const instance = { values: [], effects: [] }
    return () => {
      current = Object.assign(instance, { cursor: 0, pending: [] })
      const tree = component(props)
      current = undefined
      instance.pending.forEach((effect) => effect())
      return tree
    }
  } }
}

function plainValue(value) {
  const plain = readField(value)
  if (Array.isArray(plain)) return plain.map(plainValue)
  if (plain !== null && typeof plain === 'object') {
    return Object.fromEntries(Object.entries(plain)
      .filter(([, field]) => field !== undefined)
      .map(([key, field]) => [key, plainValue(field)]))
  }
  return plain
}

export function setup(initial, { beforeDescribe, beforeMutate, beforeSet, beforeUnset, run, configured = [], queued = false, writable = true, effectiveSnapshot = false } = {}) {
  const { react, mount } = hooks()
  const slots = new Map()
  const listeners = new Set()
  const mutations = [], descriptions = [], sets = [], unsets = [], refusals = []
  const stored = new Set(configured)
  // Raw entry options (possibly sparse) are the persisted source of truth, while
  // liveConfig holds the schema-parsed volatile references passed to plugin apply.
  let host = { value: structuredClone(initial), revision: 1 }
  // Live refs read committed values on access, like schema volatile references,
  // without re-validating externally published partial test snapshots.
  let liveFields = plainValue(host.value)
  const liveConfig = {}
  function syncLiveConfig(rawValue) {
    // The plugin receives schema-parsed effective values inside its live refs; a
    // malformed externally published snapshot falls back to its plain shape.
    try {
      liveFields = plainValue(Config(structuredClone(rawValue)))
    } catch {
      liveFields = plainValue(rawValue)
    }
    for (const key of Object.keys(liveConfig)) delete liveConfig[key]
    for (const [key, value] of Object.entries(liveFields)) liveConfig[key] = { get: () => value }
  }
  syncLiveConfig(host.value)
  let hostHook
  const fiber = {
    rawConfig: host.value,
    entry: { options: { config: host.value } },
    resolveConfig(candidate) {
      // Mirror Cordis waterfall: plugin internal/config gate, then runtime Config schema.
      const resolved = hostHook(fiber, () => candidate)
      return Config(structuredClone(resolved))
    }
  }
  applyPlugin({
    fiber,
    inject() {},
    logger: { warn() {}, error() {}, debug() {} },
    on(name, fn) { if (name === 'internal/config') hostHook = fn }
  }, liveConfig)
  const formValue = () => effectiveSnapshot ? plainValue(liveConfig) : host.value
  let snapshot = { status: 'ready', writable, value: formValue(), ...(queued ? { revision: 1 } : {}) }
  let tail = Promise.resolve()
  let generation = 0
  let pendingRevision
  function accept({ value, revision }) {
    snapshot = { ...snapshot, value, ...(queued ? { revision } : {}) }
    for (const listener of listeners) listener()
  }
  function publish(value) {
    host = { value, revision: host.revision + 1 }
    fiber.rawConfig = value
    fiber.entry.options.config = value
    syncLiveConfig(value)
    accept({ value: formValue(), revision: host.revision })
  }
  const form = {
    getSnapshot: () => snapshot,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
    mutate(ops, expectedRevision) {
      mutations.push(structuredClone(ops))
      if (!queued) return apply(ops)
      // DSH 0.3.0-rc.1 config-form.ts: copy at enqueue, fence at dequeue,
      // and fold only the latest settlement into the synchronous mirror.
      const ownedOps = structuredClone(ops)
      const write = ++generation
      const result = tail.then(async () => {
        const revision = expectedRevision ?? pendingRevision ?? snapshot.revision
        const ok = await apply(ownedOps, revision)
        if (write === generation) {
          pendingRevision = undefined
          accept({ value: formValue(), revision: host.revision })
        } else if (ok) {
          pendingRevision = host.revision
        }
        return ok
      })
      tail = result.then(() => {}, () => {})
      return result
    }
  }
  async function apply(ops, revision) {
    if (beforeMutate && await beforeMutate(ops) === false) return false
    if (queued && revision !== host.revision) return false
    // settings.mutate derives the raw candidate from projectForm(raw) plus the ops,
    // never from the schema-defaulted form snapshot.
    const preWriteRaw = host.value
    const value = { ...preWriteRaw }
    for (const { op, path, value: field } of ops) {
      assert.equal(op, 'set')
      assert.equal(path.length, 1)
      value[path[0]] = structuredClone(field)
    }
    // Stage 1: config-editor preflight resolves the candidate while both rawConfig
    // and the live volatile references still describe the pre-write config.
    fiber.rawConfig = preWriteRaw
    fiber.entry.options.config = preWriteRaw
    try {
      fiber.resolveConfig(value)
    } catch {
      refusals.push(value)
      return false
    }
    // Stage 2: Loader volatile-only commit replaces rawConfig and resolves again
    // before committing the new values into the live references.
    fiber.rawConfig = value
    fiber.entry.options.config = value
    try {
      fiber.resolveConfig(value)
    } catch {
      fiber.rawConfig = preWriteRaw
      fiber.entry.options.config = preWriteRaw
      refusals.push(value)
      return false
    }
    if (queued) {
      host = { value, revision: host.revision + 1 }
      fiber.rawConfig = value
      fiber.entry.options.config = value
      syncLiveConfig(value)
    } else {
      publish(value)
    }
    return true
  }
  const credentials = {
    async describe(refs) {
      descriptions.push([...refs])
      if (beforeDescribe && await beforeDescribe(refs) === false) return { ok: false, error: { message: 'credChecksFailed' } }
      if (refs.length > 64) return { ok: false, error: { message: 'Too many references' } }
      return { ok: true, value: Object.fromEntries(refs.filter((ref) => stored.has(ref)).map((ref) => [ref, { configured: true, source: 'stored', writable: true }])) }
    },
    async set(ref, value) {
      sets.push([ref, value])
      if (beforeSet && await beforeSet(ref, value) === false) return { ok: false }
      stored.add(ref)
      return { ok: true }
    },
    async unset(ref) {
      unsets.push(ref)
      if (beforeUnset && await beforeUnset(ref) === false) return { ok: false }
      stored.delete(ref)
      return { ok: true }
    }
  }
  const style = { setAttribute() {}, remove() {} }
  let entry
  const window = { __ModuleLoader__: { load: (value) => { entry = value } }, confirm: () => true }
  const document = { createElement: () => style, head: { appendChild() {} } }
  new Function('window', 'document', source)(window, document)
  entry.factory((name) => { assert.equal(name, 'react'); return react }).apply({
    effect: (effect) => effect(),
    locale: { bind: () => (key) => key, register() {} },
    configForms: { get: () => form },
    remote: { credentials },
    connection: { rpc: { call: run } },
    sidebarRightTabs: { register() {} },
    sidebarRight: {},
    slots: { inject: (_, register) => register(), register: (options, component) => slots.set(options.name, { options, component }) }
  })
  function mountSlot(name, props) {
    const { options, component } = slots.get(name)
    if (name === 'plugins.row.config') assert.equal(options.key, `${packageName}#decision-playground`)
    const render = mount(component, { ...options.inject('test-session'), ...props })
    render() // Subscribe before the first event.
    return render
  }
  return { settings: mountSlot('plugins.row.config', { view: 'page' }), panel: () => mountSlot('sidebar.right.pane.tab'),
    publish, value: () => snapshot.value, hostValue: () => host.value, form, mutations, refusals, descriptions, sets, unsets }
}

export function* elements(tree) {
  if (Array.isArray(tree)) { for (const child of tree) yield* elements(child) }
  else if (tree && typeof tree === 'object') { yield tree; yield* elements(tree.children) }
}
export function text(tree) {
  if (typeof tree === 'string' || typeof tree === 'number') return String(tree)
  if (Array.isArray(tree)) return tree.map(text).join('')
  return tree?.children ? text(tree.children) : ''
}
export const byId = (tree, id) => [...elements(tree)].find((node) => node.props.id === id)
export const button = (tree, label) => [...elements(tree)].find((node) => node.type === 'button' && text(node) === label)
export function row(tree, name) {
  const item = [...elements(tree)].find((node) => node.props.className === 'dp-row' &&
    [...elements(node)].some((child) => child.props.className === 'dp-name' && text(child) === name))
  assert.ok(item, `Missing provider row: ${name}`)
  return item
}
export function click(node, label) {
  assert.ok(node?.props.onClick, `Missing clickable control: ${label ?? '(unknown)'}`)
  assert.ok(!node.props.disabled, `Disabled control: ${label ?? text(node)}`)
  node.props.onClick()
}
export function change(render, id, value) {
  const node = byId(render(), id)
  assert.ok(node?.props.onChange, `Missing editable control: ${id}`)
  assert.ok(!node.props.disabled, `Disabled control: ${id}`)
  node.props.onChange({ target: { value, checked: true } })
}
