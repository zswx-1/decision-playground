import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setImmediate } from 'node:timers/promises'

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

export function setup(initial, { beforeDescribe, beforeMutate, beforeSet, beforeUnset, run, configured = [], queued = false, writable = true } = {}) {
  const { react, mount } = hooks()
  const slots = new Map()
  const listeners = new Set()
  const mutations = [], descriptions = [], sets = [], unsets = [], refusals = []
  const stored = new Set(configured)
  let host = { value: initial, revision: 1 }
  let snapshot = { status: 'ready', writable, value: initial, ...(queued ? { revision: 1 } : {}) }
  let tail = Promise.resolve()
  let generation = 0
  let pendingRevision
  function accept({ value, revision }) {
    snapshot = { ...snapshot, value, ...(queued ? { revision } : {}) }
    for (const listener of listeners) listener()
  }
  function publish(value) {
    host = { value, revision: host.revision + 1 }
    accept(host)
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
          accept(host)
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
    const value = { ...(queued ? host.value : snapshot.value) }
    for (const { op, path, value: field } of ops) {
      assert.equal(op, 'set')
      assert.equal(path.length, 1)
      value[path[0]] = structuredClone(field)
    }
    // Match Host onlyRevokesAgentAccess: disabling agentCallsEnabled and/or
    // revoking existing agentEnabled: true flags bypasses the provider-ID gate.
    const current = queued ? host.value : snapshot.value
    const onlyAccessPaths = ops.length > 0 && ops.every(({ path }) => path[0] === 'agentCallsEnabled' || path[0] === 'providers')
    const switchOk = value.agentCallsEnabled === current.agentCallsEnabled
      || (value.agentCallsEnabled === false && current.agentCallsEnabled !== false)
    const switchClosed = value.agentCallsEnabled === false && current.agentCallsEnabled !== false
    let grantRevoked = false
    let providersOk = Array.isArray(value.providers) && Array.isArray(current.providers)
      && value.providers.length === current.providers.length
    if (providersOk) {
      for (let i = 0; i < value.providers.length && providersOk; i += 1) {
        const nextP = value.providers[i]
        const prevP = current.providers[i]
        const nextModels = Array.isArray(nextP?.models) ? nextP.models : []
        const prevModels = Array.isArray(prevP?.models) ? prevP.models : []
        if (nextModels.length !== prevModels.length) { providersOk = false; break }
        const strip = (p) => ({ ...p, models: (Array.isArray(p?.models) ? p.models : []).map(({ agentEnabled: _, ...rest }) => rest) })
        try { assert.deepStrictEqual(strip(nextP), strip(prevP)) } catch { providersOk = false; break }
        for (let j = 0; j < nextModels.length; j += 1) {
          const nextG = nextModels[j]?.agentEnabled
          const prevG = prevModels[j]?.agentEnabled
          if (prevG === true && nextG !== true) {
            if (nextG !== undefined && nextG !== false) { providersOk = false; break }
            grantRevoked = true
          } else if (nextG !== prevG) {
            providersOk = false; break
          }
        }
      }
    }
    const revokeOnly = onlyAccessPaths && switchOk && providersOk && (switchClosed || grantRevoked)
    const ids = value.providers.map(({ id }) => id)
    if (!revokeOnly && (ids.some((id) => !/^[a-z][a-z0-9._-]{0,63}$/.test(id)) || new Set(ids).size !== ids.length)) {
      refusals.push(value)
      return false
    }
    if (queued) host = { value, revision: host.revision + 1 }
    else publish(value)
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
