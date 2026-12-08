/**
 * M4 panel layout suite (R5): every question card and option row keeps its
 * natural height and the right-sidebar panel is the single scrollport.
 *
 * Static assertions pin the CSS contract. Before R5 every direct child of
 * `.dp-play` (a column flexbox with `overflow: auto` and a host-constrained
 * height) kept the default `flex-shrink: 1`; as soon as enough question cards
 * overflowed, the toolbar row was compressed and `.dp-card { overflow: hidden }`
 * clipped the provider/model selects. The regression below asserts:
 *   - the scrollport declares vertical scrolling;
 *   - every panel block has `flex-shrink: 0` (natural height) and no fixed
 *     height/max-height that could crop a row;
 *   - the toolbar/card surfaces do not clip their controls.
 *
 * Mount assertions drive the real panel to 8 question cards (three types,
 * 6 choice options, 5 score levels) and pin that the whole tree is rendered
 * with no hidden/collapse semantics, with the toolbar still a direct child of
 * the scrollport.
 *
 * Usage: node test-m4-panel-layout.mjs [file-url-or-path]
 * Defaults to the client half installed into the test profile; pass a file URL
 * or path as argv[2] to check the repo source before installing it.
 */
import { readFileSync } from 'node:fs'
import { describeTarget, finish, installExitGuards, installedTargetUrl, resolveTarget } from '../_probe_shared/probe-report.mjs'

installExitGuards('m4-test-panel-layout')
const target = resolveTarget(process.argv[2], installedTargetUrl('client.js'))
describeTarget(target, { probe: 'm4-test-panel-layout' })
const source = readFileSync(new URL(target), 'utf8')
const NL = String.fromCharCode(10)
const results = []
const check = (name, ok, detail) => results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ' :: ' + detail}`)

/* ---------------------------------------------------------------- tree helpers */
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
function subtreeHasId(node, id) {
	let found = false
	walk(node, (entry) => { if (entry.props?.id === id) found = true })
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
const classList = (node) => (typeof node?.props?.className === 'string' ? node.props.className.split(/\s+/).filter(Boolean) : [])
const optionValues = (select) => (select?.children ?? []).flatMap((child) => (Array.isArray(child) ? child : [child])).map((option) => option?.props?.value)

/* ---------------------------------------------------------------- CSS helpers */
function cssText() {
	const start = source.indexOf('const CSS = ')
	const open = source.indexOf('`', start)
	const close = source.indexOf('`;', open + 1)
	// Comments sit between the previous rule and the next selector; strip them
	// so each selector token is the literal class name.
	return source.slice(open + 1, close).replace(/\/\*[\s\S]*?\*\//g, '')
}
const CSS = cssText()
const rules = (() => {
	const parsed = []
	const pattern = /([^{}]+)\{([^{}]*)\}/g
	let match
	while ((match = pattern.exec(CSS)) !== null) {
		const selectors = match[1].split(',').map((entry) => entry.trim()).filter(Boolean)
		parsed.push({ selectors, body: match[2] })
	}
	return parsed
})()
function declarations(rule) {
	const map = new Map()
	for (const part of rule.body.split(';')) {
		const colon = part.indexOf(':')
		if (colon < 0) continue
		map.set(part.slice(0, colon).trim(), part.slice(colon + 1).trim())
	}
	return map
}
/** Merged declarations of every rule whose selector list contains the selector. */
function declared(selector) {
	const merged = new Map()
	for (const rule of rules) {
		if (!rule.selectors.includes(selector)) continue
		for (const [property, value] of declarations(rule)) merged.set(property, value)
	}
	return merged
}
const has = (selector, property, value) => declared(selector).get(property) === value
const isShrinkZero = (selector) => {
	const map = declared(selector)
	if (map.get('flex-shrink') === '0') return true
	const flex = map.get('flex')
	if (flex === undefined) return false
	const parts = flex.split(/\s+/)
	return parts[0] === '0' && (parts.length === 1 || parts[1] === '0')
}
const SCROLLING = new Set(['auto', 'scroll'])
const panelScrolls = (() => {
	const map = declared('.dp-play')
	if (SCROLLING.has((map.get('overflow') ?? '').split(/\s+/)[0])) return true
	return SCROLLING.has(map.get('overflow-y'))
})()
const fixedHeightSelectors = [
	'.dp-play', '.dp-play-head', '.dp-play-toolbar', '.dp-play-grid',
	'.dp-play-main', '.dp-play-aside', '.dp-play-card', '.dp-section', '.dp-q-rows', '.dp-opt-row'
]
const fixedHeightCrop = fixedHeightSelectors.filter((selector) => {
	const map = declared(selector)
	if (map.has('max-height')) return true
	const height = map.get('height')
	return height !== undefined && height !== 'auto' && height !== '100%'
})

/* ---------------------------------------------------------------- static CSS contract */
check('panel scrollport declares vertical scrolling', panelScrolls, JSON.stringify(declared('.dp-play').get('overflow') ?? declared('.dp-play').get('overflow-y')))
check('scrollport keeps its flex-basis natural (no fixed child height)', fixedHeightCrop.length === 0, fixedHeightCrop.join(','))
check('every direct panel block keeps its natural height (flex-shrink:0)', isShrinkZero('.dp-play > *'), JSON.stringify(declared('.dp-play > *').get('flex') ?? declared('.dp-play > *').get('flex-shrink')))
check('main column children keep their natural height', isShrinkZero('.dp-play-main > *'), JSON.stringify(declared('.dp-play-main > *').get('flex')))
check('aside column children keep their natural height', isShrinkZero('.dp-play-aside > *'), JSON.stringify(declared('.dp-play-aside > *').get('flex')))
check('question list children keep their natural height', isShrinkZero('.dp-section > *'), JSON.stringify(declared('.dp-section > *').get('flex')))
check('toolbar row is never compressed (direct scrollport child, shrink:0)', isShrinkZero('.dp-play > *') || isShrinkZero('.dp-play-toolbar'), 'toolbar is a direct child of .dp-play')
check('toolbar surface never clips its controls (overflow:visible)', declared('.dp-play-toolbar').get('overflow') === 'visible', JSON.stringify(declared('.dp-play-toolbar').get('overflow')))
check('question card surface never clips its rows (overflow:visible)', declared('.dp-play-card').get('overflow') === 'visible', JSON.stringify(declared('.dp-play-card').get('overflow')))
check('inputs keep min-width:0 so long labels wrap instead of pushing rows', declared('.dp-input').get('min-width') === '0' && declared('.dp-field').get('min-width') === '0', JSON.stringify([declared('.dp-input').get('min-width'), declared('.dp-field').get('min-width')]))

/* ---------------------------------------------------------------- harness */
function createHarness(snapshotValue, bridgeResult) {
	let loaded = null
	const hookState = []
	const hookRefs = []
	const effectDeps = []
	let hookIndex = 0
	const react = {
		createElement: (type, props, ...children) => {
			const resolved = props ?? {}
			if (typeof type === 'function') return type({ ...resolved, children })
			return { type, props: resolved, children }
		},
		useState: (initial) => {
			const slot = hookIndex
			hookIndex += 1
			if (!(slot in hookState)) hookState[slot] = typeof initial === 'function' ? initial() : initial
			return [hookState[slot], (next) => { hookState[slot] = typeof next === 'function' ? next(hookState[slot]) : next }]
		},
		useRef: (initial) => {
			const slot = hookIndex
			hookIndex += 1
			if (!(slot in hookRefs)) hookRefs[slot] = { current: initial }
			return hookRefs[slot]
		},
		useEffect: (effect, deps) => {
			const slot = hookIndex
			hookIndex += 1
			const previous = effectDeps[slot]
			const unchanged = previous !== undefined && Array.isArray(deps) && Array.isArray(previous.deps)
				&& deps.length === previous.deps.length && deps.every((value, index) => Object.is(value, previous.deps[index]))
			if (unchanged) return
			if (previous !== undefined && typeof previous.cleanup === 'function') previous.cleanup()
			const cleanup = effect()
			effectDeps[slot] = { deps: Array.isArray(deps) ? deps.slice() : undefined, cleanup }
		}
	}
	globalThis.window = { __ModuleLoader__: { load: (entry) => { loaded = entry } }, confirm: () => true }
	const styleNode = { setAttribute() {}, textContent: '', remove() {} }
	globalThis.document = { createElement: () => styleNode, head: { appendChild() {} } }
	Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { writeText: async () => {} } }, configurable: true })
	new Function('window', 'document', 'navigator', source)(globalThis.window, globalThis.document, globalThis.navigator)
	const api = loaded.factory((name) => {
		if (name === 'react') return react
		throw new Error('unexpected require: ' + name)
	})
	const mutateOps = []
	const rpcCalls = []
	const tabDefinitions = []
	const registrations = []
	const snapshot = { status: 'ready', writable: true, value: snapshotValue }
	const configForm = {
		getSnapshot: () => snapshot,
		subscribe: () => () => {},
		mutate: async (ops) => { mutateOps.push(ops); return true }
	}
	const ctx = {
		effect: (factory) => { const cleanup = factory(); return () => { if (typeof cleanup === 'function') cleanup() } },
		locale: { bind: () => (key) => 'T:' + key, register: () => () => {} },
		configForms: { get: () => configForm },
		remote: { credentials: { describe: async () => ({ ok: true, value: {} }), set: async () => ({ ok: true }), unset: async () => ({ ok: true }) } },
		connection: { rpc: { call: async (...args) => { rpcCalls.push(args); return typeof bridgeResult === 'function' ? bridgeResult(...args) : bridgeResult } } },
		sidebarRightTabs: { register: (definition) => { tabDefinitions.push(definition); return () => {} } },
		sidebarRight: {},
		slots: {
			inject: (name, provide) => { provide(); return () => {} },
			register: (options, component) => { registrations.push({ options, component }); return () => {} }
		}
	}
	api.apply(ctx)
	const tab = registrations.find((entry) => entry.options.name === 'sidebar.right.pane.tab')
	const face = tab === undefined ? null : tab.options.inject('session-1')
	return {
		api, mutateOps, rpcCalls, tabDefinitions, registrations, tab,
		renderPanel() { hookIndex = 0; return tab.component({ ...face }) }
	}
}

const providers = [
	{
		id: 'clef', kind: 'clef', displayName: 'Clef', baseUrl: 'https://api.cloudflare.com/client/v4',
		endpoint: '/accounts/{accountId}/ai/run/@cf/cloudflare/{model}',
		credentialRef: 'CLOUDFLARE_AUTH_TOKEN', extraCredentialRef: 'CLOUDFLARE_ACCOUNT_ID',
		retryPolicy: 'default',
		models: [{ label: 'clef-flash', id: 'clef-flash' }, { label: 'clef-omni', id: 'clef-omni' }]
	},
	{
		id: 'jev', kind: 'jev', displayName: 'Jev', baseUrl: 'https://api.typesafe.ai',
		endpoint: '/v1/systemone', credentialRef: 'DECISION_PLAYGROUND_JEV_API_KEY',
		retryPolicy: 'default',
		models: [{ label: 'jev-latest', id: 'jev-latest' }, { label: 'jev-1.14.0', id: 'jev-1.14.0' }]
	}
]
const snapshotValue = {
	defaultProvider: 'clef',
	defaultModels: { clef: 'clef-flash', jev: 'jev-latest' },
	timeoutMs: 30000,
	providers
}

const harness = createHarness(snapshotValue, { ok: true, value: { answers: [], usage: {} } })
const setValue = (id, value) => {
	const before = harness.renderPanel()
	const control = byId(before, id)
	if (control === undefined) throw new Error('missing control: ' + id)
	control.props.onChange({ target: { value } })
	return harness.renderPanel()
}
const click = (id) => {
	const before = harness.renderPanel()
	const control = byId(before, id)
	if (control === undefined) throw new Error('missing control: ' + id)
	control.props.onClick()
	return harness.renderPanel()
}
const longText = (index) => '决策背景 ' + (index + 1) + '：' + '构建仍然通过，但凭据轮换还没完成，需要确认发布顺序。'.repeat(3) + ' trailing latin words that must wrap instead of overflowing the card.'

/* ---------------------------------------------------------------- mount: 8 cards, all types */
const CARD_TYPES = ['choice', 'score', 'noul', 'choice', 'score', 'noul', 'choice', 'score']
const CHOICE_INDEXES = [0, 3, 6]
const SCORE_INDEXES = [1, 4, 7]
const OPTIONS_PER_CHOICE = 6
const LEVELS_PER_SCORE = 5
let tree = harness.renderPanel()
check('panel root is the scrollport element', tree?.props?.className === 'dp-play', String(tree?.props?.className))
check('toolbar sits directly under the scrollport (not inside the shrinking grid)',
	classList(tree).includes('dp-play') && classList((tree.children ?? [])[1]).includes('dp-play-toolbar'),
	JSON.stringify((tree.children ?? []).map((child) => child?.props?.className)))

for (let index = 0; index < CARD_TYPES.length; index += 1) {
	if (byId(tree, 'dp-q-' + index + '-id') === undefined) tree = click('dp-add-question')
	tree = setValue('dp-q-' + index + '-id', 'question-' + index)
	tree = setValue('dp-q-' + index + '-instructions', longText(index))
}
check('eight question cards were added by the panel itself', CARD_TYPES.every((_, index) => byId(tree, 'dp-q-' + index + '-id') !== undefined))
check('state card plus eight question cards render', findAll(tree, (node) => classList(node).includes('dp-play-card')).length === 9, 'n=' + findAll(tree, (node) => classList(node).includes('dp-play-card')).length)
check('every card keeps the unique id typed into it', CARD_TYPES.every((_, index) => String(byId(tree, 'dp-q-' + index + '-id')?.props?.value) === 'question-' + index))
check('every card keeps the long multi-line instructions value', CARD_TYPES.every((_, index) => String(byId(tree, 'dp-q-' + index + '-instructions')?.props?.value) === longText(index)))

for (let index = 0; index < CARD_TYPES.length; index += 1) {
	tree = click('dp-q-' + index + '-type-' + CARD_TYPES[index])
}
check('all three question types coexist after the switch', CARD_TYPES.every((type, index) => byId(tree, 'dp-q-' + index + '-type-' + type)?.props?.['aria-pressed'] === true))

for (const index of CHOICE_INDEXES) {
	for (let row = 1; row < OPTIONS_PER_CHOICE; row += 1) tree = click('dp-q-' + index + '-add-option')
	for (let row = 0; row < OPTIONS_PER_CHOICE; row += 1) {
		tree = setValue('dp-q-' + index + '-opt-' + row + '-key', 'option-' + index + '-' + row)
		tree = setValue('dp-q-' + index + '-opt-' + row + '-desc', longText(index) + ' / option ' + (row + 1))
	}
}
for (const index of SCORE_INDEXES) {
	for (let row = 1; row < LEVELS_PER_SCORE; row += 1) tree = click('dp-q-' + index + '-add-level')
	for (let row = 0; row < LEVELS_PER_SCORE; row += 1) tree = setValue('dp-q-' + index + '-level-' + row, 'level-' + index + '-' + row)
}

check('choice cards keep all six options with their handlers', CHOICE_INDEXES.every((index) => Array.from({ length: OPTIONS_PER_CHOICE }, (_, row) => row).every((row) => {
	const key = byId(tree, 'dp-q-' + index + '-opt-' + row + '-key')
	const desc = byId(tree, 'dp-q-' + index + '-opt-' + row + '-desc')
	return key !== undefined && typeof key.props.onChange === 'function' && desc !== undefined && typeof desc.props.onChange === 'function'
})))
check('choice option keys round-trip through the panel state', CHOICE_INDEXES.every((index) => String(byId(tree, 'dp-q-' + index + '-opt-' + (OPTIONS_PER_CHOICE - 1) + '-key')?.props?.value) === 'option-' + index + '-' + (OPTIONS_PER_CHOICE - 1)))
check('score cards keep all five levels with their handlers', SCORE_INDEXES.every((index) => Array.from({ length: LEVELS_PER_SCORE }, (_, row) => byId(tree, 'dp-q-' + index + '-level-' + row))
	.every((node) => node !== undefined && typeof node.props.onChange === 'function')))
check('score level values round-trip through the panel state', SCORE_INDEXES.every((index) => String(byId(tree, 'dp-q-' + index + '-level-' + (LEVELS_PER_SCORE - 1))?.props?.value) === 'level-' + index + '-' + (LEVELS_PER_SCORE - 1)))
check('option/level rows carry the complete row grid class', findAll(tree, (node) => classList(node).includes('dp-opt-row')).length === CHOICE_INDEXES.length * OPTIONS_PER_CHOICE + SCORE_INDEXES.length * LEVELS_PER_SCORE, 'n=' + findAll(tree, (node) => classList(node).includes('dp-opt-row')).length)
check('add/remove controls survive at the end of every grown row list', CHOICE_INDEXES.every((index) => byId(tree, 'dp-q-' + index + '-add-option') !== undefined)
	&& SCORE_INDEXES.every((index) => byId(tree, 'dp-q-' + index + '-add-level') !== undefined))
check('footer add-question control stays below the eight cards', byId(tree, 'dp-add-question') !== undefined)

/* ---------------------------------------------------------------- no hidden / collapsing semantics */
const hiddenNodes = findAll(tree, (node) => node.props?.hidden === true
	|| node.props?.style?.display === 'none'
	|| node.props?.style?.visibility === 'hidden'
	|| node.props?.['aria-hidden'] === 'true')
check('no panel node is hidden by hidden/display:none/visibility/aria-hidden', hiddenNodes.length === 0, 'n=' + hiddenNodes.length)
const collapseNodes = findAll(tree, (node) => node.type === 'details' || node.type === 'summary')
check('no details/summary collapse wrapper inside the panel', collapseNodes.length === 0, 'n=' + collapseNodes.length)
const inlineCrop = findAll(tree, (node) => {
	const style = node.props?.style ?? {}
	return style.height !== undefined || style.maxHeight !== undefined || style.overflow === 'hidden'
})
check('no card/row carries an inline fixed height or overflow:hidden', inlineCrop.length === 0, 'n=' + inlineCrop.length)
check('the toolbar keeps provider, model and run controls at the top', byId(tree, 'dp-run-provider') !== undefined && byId(tree, 'dp-run-model') !== undefined
	&& typeof byId(tree, 'dp-run-submit')?.props?.onClick === 'function'
	&& textOf(byId(tree, 'dp-run-submit')) === 'T:run')
check('provider/model catalogs are intact with eight cards open', optionValues(byId(tree, 'dp-run-provider')).length === providers.length
	&& optionValues(byId(tree, 'dp-run-model')).length === providers[0].models.length)
check('results pane still renders next to the grown question list', findAll(tree, (node) => classList(node).includes('dp-play-aside')).length === 1
	&& findAll(tree, (node) => classList(node).includes('dp-play-main')).length === 1)

finish(results, { join: NL })
