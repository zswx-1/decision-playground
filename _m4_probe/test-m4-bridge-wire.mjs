/**
 * M4 bridge wire probe: prove the panel's transport line end to end.
 *
 * The panel calls `ctx.connection.rpc.call('/api', 'decision-playground/run',
 * request)` in the browser. The Host registers the same path as an exact Fetch
 * route through `connection.fetch.register`, and the Connection plugin's shared
 * `/api` prefix serves it. The route path was chosen after this probe showed
 * `connection.rpc.handle` cannot work for a third-party plugin: its registration
 * reads `owner.webServer` through the Connection plugin's own fiber (inject:
 * ['credentials']), so it throws `cannot get property "webServer" without inject`
 * no matter what the caller injects. The negative control below reproduces that.
 *
 * This probe deliberately runs the REAL runtime code extracted from the installed
 * DSH asar (@deepseek-ai/cordis + @deepseek-ai/dsh-client-connection):
 *   1. a Cordis root provides `credentials`; a sibling plugin provides `webServer`;
 *   2. a plugin fiber constructs `HostConnectionService` the way the real
 *      Connection plugin does and mounts the shared `/api` prefix route;
 *   3. the bundle plugin loads with its real `inject` + `apply`;
 *   4. a minimal node HTTP server dispatches by the webserver's own rule and
 *      hands `/api*` requests to a buffered node→Fetch adapter mirroring the
 *      carrier's `bridge` (admit -> Request -> shared.fetch -> Response);
 *   5. the panel's public client path (`installConnection` -> `connection.rpc.call`,
 *      i.e. `createWebConnectionRpc`) posts through a fetch adapter that resolves
 *      the document-relative route against the document base, exactly as a browser
 *      at `http://127.0.0.1:<port>/` would.
 *
 * Usage: node test-m4-bridge-wire.mjs [file-url-or-path]
 * Defaults to the bundle installed into the test profile; pass a file URL or
 * path as argv[2] to check the repo source before installing it. The repo
 * source cannot be imported directly from its own tree because
 * @deepseek-ai/schemastery lives only in the profile node_modules.
 */
import { createServer } from 'node:http'
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describeTarget, finish, installExitGuards, installedTargetUrl, resolveTarget } from '../_probe_shared/probe-report.mjs'

installExitGuards('m4-test-bridge-wire')
const target = resolveTarget(process.argv[2], installedTargetUrl('index.js'))
describeTarget(target, { probe: 'm4-test-bridge-wire' })

/* ---------------------------------------------------------------- runtime bootstrap
 * The probe runs the real DSH runtime, so it needs the runtime packages. They are
 * extracted from the installed DSH asar into a git-ignored local tree on first use
 * (the asar cannot be imported directly and is too large to vendor here).
 */
const here = dirname(fileURLToPath(import.meta.url))
const carrierRoot = join(here, '.carrier')
const carrierReady = join(carrierRoot, '.ready')
const PACKAGES = [
	'@deepseek-ai/cordis',
	'@deepseek-ai/schemastery',
	'@deepseek-ai/dsh-credentials',
	'@deepseek-ai/dsh-scope',
	'@deepseek-ai/dsh-client-connection',
	'zod'
]
function installedAsar() {
	const candidates = [
		process.env.DSH_ASAR,
		'D:/Program Files/DSH NEXT/resources/app.asar',
		'C:/Users/c7353/AppData/Local/Programs/DeepSeek Harness/resources/app.asar'
	].filter((value) => typeof value === 'string' && value !== '')
	for (const candidate of candidates) if (existsSync(candidate)) return candidate
	throw new Error('DSH asar not found; set DSH_ASAR to resources/app.asar')
}
function ensureCarrier() {
	if (existsSync(carrierReady)) return
	const asar = installedAsar()
	const fd = openSync(asar, 'r')
	const head = Buffer.alloc(16)
	readSync(fd, head, 0, 16, 0)
	const headerSize = head.readUInt32LE(12)
	const headerBuf = Buffer.alloc(headerSize)
	readSync(fd, headerBuf, 0, headerSize, 16)
	const header = JSON.parse(headerBuf.toString('utf8'))
	// Chromium pickle: payload starts 2 bytes after the JSON header.
	const base = 16 + headerSize + 2
	const find = (parts) => {
		let node = header
		for (const part of parts) {
			node = node?.files?.[part]
			if (node === undefined) return undefined
		}
		return node
	}
	const packageName = (spec) => {
		const parts = spec.split('/')
		return spec.startsWith('@') ? `${parts[0]}/${parts[1]}` : parts[0]
	}
	const extracted = new Set()
	const queue = [...PACKAGES]
	while (queue.length > 0) {
		const spec = packageName(queue.shift())
		if (extracted.has(spec)) continue
		const node = find(['node_modules', ...spec.split('/')])
		if (node === undefined) continue
		extracted.add(spec)
		const written = []
		const walk = (tree, rel) => {
			for (const [name, value] of Object.entries(tree.files ?? {})) {
				const childRel = `${rel}/${name}`
				if (value.files) {
					walk(value, childRel)
					continue
				}
				const outPath = join(carrierRoot, childRel)
				mkdirSync(dirname(outPath), { recursive: true })
				const buf = Buffer.alloc(value.size)
				readSync(fd, buf, 0, value.size, base + Number(value.offset))
				writeFileSync(outPath, buf)
				written.push(outPath)
			}
		}
		walk(node, `node_modules/${spec}`)
		const specifier = /(?:from\s*|import\s*\(\s*|require\(\s*)['"]([^'"]+)['"]/g
		for (const file of written) {
			if (!/\.(?:js|mjs|cjs)$/.test(file)) continue
			const text = readFileSync(file, 'utf8')
			for (const match of text.matchAll(specifier)) {
				const dep = match[1]
				if (dep.startsWith('.') || dep.startsWith('node:') || dep.startsWith('data:')) continue
				const key = packageName(dep)
				if (!extracted.has(key)) queue.push(key)
			}
		}
	}
	closeSync(fd)
	mkdirSync(carrierRoot, { recursive: true })
	writeFileSync(carrierReady, `${asar}\n`)
}
ensureCarrier()

const { Context } = await import('./.carrier/node_modules/@deepseek-ai/cordis/lib/index.js')
const { HostConnectionService } = await import('./.carrier/node_modules/@deepseek-ai/dsh-client-connection/lib/index.js')

const results = []
const check = (name, ok, detail) => results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ' :: ' + detail}`)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const originOf = (server) => {
	const address = server.address()
	return `http://127.0.0.1:${address.port}`
}

/* ---------------------------------------------------------------- fake provider upstream */
const upstreamRequests = []
const upstream = createServer((req, res) => {
	const chunks = []
	req.on('data', (chunk) => chunks.push(chunk))
	req.on('end', () => {
		upstreamRequests.push({ method: req.method, url: req.url, body: Buffer.concat(chunks).toString('utf8') })
		res.writeHead(200, { 'content-type': 'application/json' })
		res.end(JSON.stringify({
			answers: { q1: { type: 'noul', noul: 0.88 }, q2: { type: 'choice', choice: 'ship', probabilities: { ship: 0.7, wait: 0.3 } } },
			usage: { input_tokens: 11, output_tokens: 5 }
		}))
	})
})
await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve))
const upstreamOrigin = originOf(upstream)

/* ---------------------------------------------------------------- fake webserver + carrier adapter */
function createFakeWebServer() {
	const routes = []
	return {
		routes,
		service: {
			host: '127.0.0.1',
			protocol: 'http:',
			register(route) {
				routes.push(route)
				return () => {
					const at = routes.indexOf(route)
					if (at !== -1) routes.splice(at, 1)
				}
			}
		},
		match(pathname) {
			return routes.find((route) => route.kind === 'prefix'
				&& (pathname === route.path || pathname.startsWith(`${route.path}/`)))
		}
	}
}

// Buffered node:http -> WHATWG Fetch adapter. Mirrors the carrier's `bridge`
// for the buffered mode this exact route declares: admit, collect body, run the
// shared fetch handler, write its Response back.
async function serveThroughCarrier(req, res, connection, shared) {
	const admission = connection.admit(req)
	if ('rejection' in admission) {
		res.writeHead(admission.rejection)
		res.end(admission.rejection === 401 ? 'unauthorized' : 'forbidden')
		return
	}
	const chunks = []
	for await (const chunk of req) chunks.push(chunk)
	const headers = Object.fromEntries(Object.entries(req.headers).filter(([, value]) => typeof value === 'string'))
	const request = new Request(new URL(req.url ?? '/', 'http://dsh.internal'), {
		method: req.method,
		headers,
		...(chunks.length === 0 ? {} : { body: Buffer.concat(chunks) })
	})
	const response = await shared.fetch(request, admission.peer)
	res.writeHead(response.status, Object.fromEntries(response.headers.entries()))
	for await (const chunk of response.body ?? []) res.write(chunk)
	res.end()
}

/* ---------------------------------------------------------------- shared setup */
const bundle = await import(target)
const config = {
	defaultProvider: 'wire',
	defaultModels: { wire: 'wire-model' },
	timeoutMs: 5000,
	providers: [{
		id: 'wire',
		kind: 'system-one',
		displayName: 'Wire Test',
		baseUrl: upstreamOrigin,
		endpoint: '/v1/systemone',
		credentialRef: 'DECISION_PLAYGROUND_WIRE_API_KEY',
		retryPolicy: 'none',
		models: [{ label: 'wire-model', id: 'wire-model' }]
	}]
}
const fakeAuth = {
	isAuthenticated: () => true,
	authenticateApi: () => undefined
}

check('the bundle exposes the exact route path', bundle.DECISION_RPC_PATH === '/api/decision-playground/run', String(bundle.DECISION_RPC_PATH))
check('the bundle exposes the shared channel and endpoint', bundle.DECISION_RPC_CHANNEL === '/api' && bundle.DECISION_RPC_ENDPOINT === 'decision-playground/run', `${bundle.DECISION_RPC_CHANNEL} + ${bundle.DECISION_RPC_ENDPOINT}`)
{
	const shape = bundle.createDecisionFetchRoute(async () => ({ answers: [] }))
	check('the route declares the exact path and POST/buffered contract', shape.path === '/api/decision-playground/run'
		&& JSON.stringify(shape.methods) === JSON.stringify(['POST']) && shape.requestBody === 'buffered', JSON.stringify({ path: shape.path, methods: shape.methods, requestBody: shape.requestBody }))
}

/* ---------------------------------------------------------------- positive: fixed registration */
const root = new Context()
root.provide('credentials', { resolve: async (ref) => (ref === 'DECISION_PLAYGROUND_WIRE_API_KEY' ? { value: 'WIRE_TEST_KEY' } : undefined) })
root.provide('configEditor', { allow() {}, block() {} })
root.provide('tools', { register() { return () => {} } })
const web = createFakeWebServer()
// The real deployment provides `webServer` from another plugin fiber, not from
// the root context; that is the shape Cordis gates on `inject`.
const webProvider = root.plugin({ name: 'web-server', apply(ctx) { ctx.provide('webServer', web.service) } })
await webProvider

let connection
const connFiber = root.plugin({
	name: 'client-connection',
	inject: ['credentials'],
	apply(ctx) {
		connection = new HostConnectionService(ctx, [], fakeAuth)
		const shared = connection.createSharedFetchHandler('/api')
		// Same prefix mount the real Connection plugin performs from its
		// `ctx.inject(['webServer'])` callback.
		web.service.register({
			kind: 'prefix',
			path: '/api',
			handler: (req, res) => serveThroughCarrier(req, res, connection, shared)
		})
	}
})
await connFiber

const fiber = root.plugin({
	name: 'decision-playground',
	inject: bundle.inject,
	Config: bundle.Config,
	apply: (child, resolved) => bundle.apply(child, resolved)
}, config)
await fiber
check('the carrier keeps only the shared /api prefix route', web.routes.length === 1 && web.routes[0].path === '/api', JSON.stringify(web.routes.map((entry) => entry.path)))

/* ---------------------------------------------------------------- minimal carrier server */
const server = createServer(async (req, res) => {
	const pathname = new URL(req.url ?? '/', 'http://dsh.internal').pathname
	const matched = web.match(pathname)
	if (matched === undefined) {
		res.writeHead(404, { 'content-type': 'text/plain' })
		res.end('not found')
		return
	}
	try {
		await matched.handler(req, res)
	} catch (error) {
		if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain' })
		if (!res.writableEnded) res.end(String(error))
	}
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const serverOrigin = originOf(server)

/* ---------------------------------------------------------------- panel-side client */
let clientConnection
const moduleEntries = []
globalThis.window = { __ModuleLoader__: { load: (entry) => { moduleEntries.push(entry) } } }
await import('./.carrier/node_modules/@deepseek-ai/dsh-client-connection/lib/client.browser.js')
const clientEntry = moduleEntries.find((entry) => entry.id === '@deepseek-ai/dsh-client-connection')
const clientApi = clientEntry.factory(() => { throw new Error('unexpected require') })
const requestedRoutes = []
clientApi.installConnection({
	provide(name, value) { if (name === 'connection') clientConnection = value }
}, {
	transport: {
		fetch(input, init) {
			requestedRoutes.push(String(input))
			// A browser resolves a document-relative URL against the page base
			// (`http://127.0.0.1:<port>/` for the served page).
			return fetch(new URL(String(input), `${serverOrigin}/`), init)
		}
	},
	location: { hostname: '127.0.0.1' }
})

const request = {
	state: 'The build is green.',
	questions: {
		q1: { type: 'noul', instructions: 'Is it ready?' },
		q2: { type: 'choice', instructions: 'Ship?', criteria: { ship: 'Ship now', wait: 'Wait' } }
	},
	provider: 'wire',
	model: 'wire-model'
}
const result = await clientConnection.rpc.call(bundle.DECISION_RPC_CHANNEL, bundle.DECISION_RPC_ENDPOINT, request)

check('the panel posts the document-relative route', requestedRoutes.length === 1 && requestedRoutes[0] === 'api/decision-playground/run', JSON.stringify(requestedRoutes))
check('the browser base resolves the route onto the Host root', new URL(requestedRoutes[0], `${serverOrigin}/`).pathname === '/api/decision-playground/run', new URL(requestedRoutes[0], `${serverOrigin}/`).href)
check('the exact route answers ok', result?.ok === true, JSON.stringify(result?.error))
check('the route returns the provider answers', JSON.stringify(result?.value?.answers?.map((answer) => answer.id)) === JSON.stringify(['q1', 'q2']), JSON.stringify(result?.value?.answers))
check('the noul answer survives the wire', result?.value?.answers?.[0]?.noul === 0.88)
check('the choice answer survives the wire', result?.value?.answers?.[1]?.choice === 'ship' && result?.value?.answers?.[1]?.probabilities?.ship === 0.7)
check('the shared operation ran once against the provider', upstreamRequests.length === 1 && upstreamRequests[0].url === '/v1/systemone', JSON.stringify(upstreamRequests.map((entry) => entry.url)))
check('the exact route is reachable only by POST', await (async () => {
	const response = await fetch(`${serverOrigin}/api/decision-playground/run`, { method: 'GET' })
	return response.status === 404
})(), 'GET must be 404')
const missingRoute = await fetch(`${serverOrigin}/api/decision-playground/old/run`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
check('an unregistered exact route stays 404', missingRoute.status === 404)

/* ---------------------------------------------------------------- negative: pre-fix shape */
const naiveRoot = new Context()
naiveRoot.provide('credentials', { resolve: async () => undefined })
const naiveWeb = createFakeWebServer()
const naiveWebProvider = naiveRoot.plugin({ name: 'web-server', apply(ctx) { ctx.provide('webServer', naiveWeb.service) } })
await naiveWebProvider
const naiveConnFiber = naiveRoot.plugin({
	name: 'client-connection',
	inject: ['credentials'],
	apply(ctx) { new HostConnectionService(ctx, [], fakeAuth) }
})
await naiveConnFiber
let naiveError
const naiveFiber = naiveRoot.plugin({
	name: 'naive-bridge',
	inject: ['connection'],
	apply(child) {
		try {
			child.connection.rpc.handle('/decision-playground-naive', () => ({ ok: true, value: null }))
		} catch (error) {
			naiveError = error
		}
	}
})
await naiveFiber
const naiveMessage = String(naiveError?.message)
check('the old connection.rpc.handle path remains unusable from a third-party fiber', naiveMessage.includes('cannot get property "webServer" without inject'), naiveMessage)
check('the failed old path leaves no route behind', naiveWeb.routes.length === 0, JSON.stringify(naiveWeb.routes.map((entry) => entry.path)))

/* ---------------------------------------------------------------- teardown + report */
await new Promise((resolve) => server.close(resolve))
await new Promise((resolve) => upstream.close(resolve))
finish(results, { tail: [`URL=${requestedRoutes[0]} RESOLVED=${new URL(requestedRoutes[0], `${serverOrigin}/`).pathname} ANSWER_IDS=${JSON.stringify(result?.value?.answers?.map((answer) => answer.id))}`] })
