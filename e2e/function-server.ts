// Runs the real github-compiled and linkedin-share functions with stand-ins for GitHub, LinkedIn and the database.
// Only outgoing calls are faked. Nothing here touches real accounts, secrets or data.
//
// The sign-in code says which case to play: "good-<n>" (one personal account),
// "good-<n>-org" (an organization too), "good-<n>-none" (app not installed),
// "good-<n>-stuck" (GitHub fails to uninstall the app),
// "badsecret" (our setup is wrong). Anything else, or a reused code, is expired.
// For LinkedIn: "li-<n>" works, "li-<n>-denied" lacks permission to post.

import { createVerify } from 'node:crypto'

const LOG = Deno.env.get('E2E_LOG')!
const year = new Date().getUTCMonth() === 0 ? new Date().getUTCFullYear() - 1 : new Date().getUTCFullYear()
const used = new Set<string>()

const reply = (data: unknown, status = 200) =>
  new Response(status === 204 ? null : JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
const log = (entry: unknown) => Deno.writeTextFileSync(LOG, JSON.stringify(entry) + '\n', { append: true })

const repo = (owner: string, name: string, language: string) => ({
  full_name: `${owner}/${name}`,
  name,
  language,
  owner: { type: owner === 'acme' ? 'Organization' : 'User' },
  private: true,
  fork: false,
  pushed_at: `${year}-06-01T00:00:00Z`,
})
const REPOS: Record<string, ReturnType<typeof repo>[]> = {
  '1': [repo('octocat', 'alpha', 'TypeScript'), repo('octocat', 'beta', 'Python')],
  '2': [repo('acme', 'gamma', 'Go')],
  '3': [repo('octocat', 'alpha', 'TypeScript')],
}
// Commits per repo, so a recap's total shows exactly which repos were counted.
const COMMITS: Record<string, number> = { 'octocat/alpha': 5, 'octocat/beta': 20, 'acme/gamma': 100 }

const realConsoleError = console.error
console.error = (...args: unknown[]) => {
  log({ type: 'error-log', text: args.map(String).join(' ') })
  realConsoleError(...args)
}

const realFetch = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input))
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
  const bodyText = typeof init?.body === 'string' ? init.body : ''

  if (url.href === 'https://github.com/login/oauth/access_token') {
    const { code, client_id, client_secret, redirect_uri } = JSON.parse(bodyText)
    if (!client_id || !client_secret || !redirect_uri) return reply({ error: 'Not Found' }, 404)
    if (code === 'badsecret') return reply({ error: 'incorrect_client_credentials' })
    if (!code.startsWith('good-') || used.has(code)) return reply({ error: 'bad_verification_code' })
    used.add(code)
    return reply({ access_token: `token-${code}` })
  }

  if (url.hostname === 'api.github.com') {
    const cancelled = url.pathname.match(/^\/applications\/test-client\/(token|grant)$/)
    if (init?.method === 'DELETE' && cancelled) {
      log({ type: 'revoked', what: cancelled[1], token: JSON.parse(bodyText).access_token })
      return reply(null, 204)
    }
    if (url.pathname === '/app' || url.pathname.startsWith('/app/')) {
      // Only a correctly signed, short-lived note from the app itself is accepted.
      const [head, claims, signature] = (headers.get('authorization') ?? '').replace('Bearer ', '').split('.')
      const signed = createVerify('RSA-SHA256').update(`${head}.${claims}`).verify(Deno.env.get('E2E_APP_PUBLIC_KEY')!, signature ?? '', 'base64url')
      const { iss, iat, exp } = JSON.parse(atob(claims.replace(/-/g, '+').replace(/_/g, '/')))
      const now = Date.now() / 1000
      if (!signed || iss !== 'test-client' || iat > now || exp < now || exp > now + 600) return reply({ message: 'Bad credentials' }, 401)
      if (url.pathname === '/app') return reply({ slug: 'drip-code-wrapped' })
      if (url.pathname === '/app/installations') {
        const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString()
        return reply([{ id: 901, created_at: hoursAgo(1) }, { id: 902, created_at: hoursAgo(13) }, { id: 903, created_at: hoursAgo(50) }])
      }
      const id = Number(url.pathname.split('/').pop())
      if (init?.method !== 'DELETE') return reply({}, 404)
      if (id === 3) return reply({ message: 'Server Error' }, 500)
      log({ type: 'uninstalled', id })
      return reply({}, id === 903 ? 404 : 202)
    }
    const token = headers.get('authorization')?.replace('Bearer ', '') ?? ''
    if (!token.startsWith('token-good-')) return reply({ message: 'Bad credentials' }, 401)
    if (url.pathname === '/user') return reply({ login: 'octocat', name: 'Octo Cat', avatar_url: null })
    if (url.pathname === '/user/installations') {
      const personal = { id: 1, html_url: 'https://github.com/settings/installations/1', repository_selection: 'all', account: { login: 'octocat', type: 'User' } }
      const org = { id: 2, html_url: 'https://github.com/organizations/acme/settings/installations/2', repository_selection: 'all', account: { login: 'acme', type: 'Organization' } }
      const stuck = { ...personal, id: 3, html_url: 'https://github.com/settings/installations/3' }
      // A friend's personal account this person can see. It is not theirs to disconnect.
      const friend = { id: 4, html_url: 'https://github.com/settings/installations/4', repository_selection: 'all', account: { login: 'hubot', type: 'User' } }
      if (token.endsWith('-stuck')) return reply({ installations: [stuck, friend] })
      const installations = token.endsWith('-none') ? [] : token.endsWith('-org') ? [personal, org] : [personal]
      return reply({ installations })
    }
    const inst = url.pathname.match(/^\/user\/installations\/(\d+)\/repositories$/)
    if (inst) return reply({ repositories: REPOS[inst[1]] ?? [] })
    const commits = url.pathname.match(/^\/repos\/(.+)\/commits$/)
    if (commits) {
      return reply(
        Array.from({ length: COMMITS[commits[1]] }, (_, i) => ({
          commit: { author: { date: `${year}-03-${String((i % 5) + 1).padStart(2, '0')}T15:00:00Z` }, message: 'work' },
        })).slice(0, url.searchParams.get('page') === '1' ? 100 : 0),
      )
    }
    if (/^\/repos\/.+\/pulls$/.test(url.pathname)) return reply([])
    return reply({ message: 'Not Found' }, 404)
  }

  if (url.href === 'https://www.linkedin.com/oauth/v2/accessToken') {
    const form = new URLSearchParams(String(init?.body))
    const code = form.get('code') ?? ''
    const complete = ['client_id', 'client_secret', 'redirect_uri'].every((k) => form.get(k))
    if (!complete || form.get('grant_type') !== 'authorization_code' || !code.startsWith('li-') || used.has(code)) {
      return reply({ error: 'invalid_request' }, 401)
    }
    used.add(code)
    return reply({ access_token: `token-${code}` })
  }
  if (url.hostname === 'api.linkedin.com' || url.hostname === 'upload.linkedin.test') {
    const token = headers.get('authorization')?.replace('Bearer ', '') ?? ''
    if (!token.startsWith('token-li-')) return reply({}, 401)
    if (url.pathname === '/v2/userinfo') return reply({ sub: 'me123', name: 'Octo Cat' })
    if (url.hostname === 'upload.linkedin.test') {
      const bytes = init?.body as Uint8Array
      // A PNG's width and height sit at fixed places in its header.
      const view = new DataView(bytes.buffer, bytes.byteOffset)
      log({ type: 'li-upload', image: url.pathname.slice(1), method: init?.method, width: view.getUint32(16), height: view.getUint32(20) })
      return reply({}, 201)
    }
    if (!/^20\d{4}$/.test(headers.get('linkedin-version') ?? '') || headers.get('x-restli-protocol-version') !== '2.0.0') {
      return reply({ code: 'VERSION_MISSING' }, 400)
    }
    const payload = JSON.parse(bodyText)
    if (url.pathname === '/rest/images' && url.searchParams.get('action') === 'initializeUpload') {
      if (token.endsWith('-denied')) return reply({ code: 'ACCESS_DENIED' }, 403)
      if (payload.initializeUploadRequest.owner !== 'urn:li:person:me123') return reply({}, 400)
      const n = crypto.randomUUID()
      return reply({ value: { uploadUrl: `https://upload.linkedin.test/${n}`, image: `urn:li:image:${n}` } })
    }
    if (url.pathname === '/rest/posts') {
      const many = payload.content.multiImage?.images
      if (many && (many.length < 2 || many.length > 20)) return reply({}, 400)
      log({ type: 'li-post', payload })
      return new Response(null, { status: 201, headers: { 'x-restli-id': 'urn:li:share:777' } })
    }
    return reply({}, 404)
  }

  if (url.hostname === 'db.test') {
    const row = JSON.parse(bodyText)
    // This address plays a database that refuses the row, repeating it in the error as Postgres does.
    if (row.email.startsWith('savefails')) return reply({ code: '23514', message: 'refused', details: `Failing row contains ${row.email}` }, 400)
    log({ type: 'saved', path: url.pathname, row })
    return reply(null, 201)
  }

  // Refuse everything else, so a test can never reach a real service.
  if (url.hostname !== '127.0.0.1') throw new Error(`Unexpected outgoing call to ${url.hostname}`)
  return realFetch(input, init)
}

// Each function starts its own server. Collect them and run both behind one address, as Supabase does.
type Handler = (req: Request) => Response | Promise<Response>
const handlers: Record<string, Handler> = {}
const realServe = Deno.serve
for (const name of ['github-compiled', 'linkedin-share']) {
  Object.defineProperty(Deno, 'serve', { configurable: true, value: (h: Handler) => (handlers[name] = h) })
  await import(`../supabase/functions/${name}/index.ts`)
}
realServe((req) => handlers[new URL(req.url).pathname.split('/').pop()!]?.(req) ?? new Response('Not found', { status: 404 }))
