// Runs the real github-compiled function with a stand-in for GitHub and the database.
// Only outgoing calls are faked. Nothing here touches real accounts, secrets or data.
//
// The sign-in code says which case to play: "good-<n>" (one personal account),
// "good-<n>-org" (an organization too), "good-<n>-none" (app not installed),
// "badsecret" (our setup is wrong). Anything else, or a reused code, is expired.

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
}
// Commits per repo, so a recap's total shows exactly which repos were counted.
const COMMITS: Record<string, number> = { 'octocat/alpha': 5, 'octocat/beta': 20, 'acme/gamma': 100 }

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
    if (init?.method === 'DELETE' && url.pathname.endsWith('/token')) {
      log({ type: 'revoked' })
      return reply(null, 204)
    }
    const token = headers.get('authorization')?.replace('Bearer ', '') ?? ''
    if (!token.startsWith('token-good-')) return reply({ message: 'Bad credentials' }, 401)
    if (url.pathname === '/user') return reply({ login: 'octocat', name: 'Octo Cat', avatar_url: null })
    if (url.pathname === '/user/installations') {
      const personal = { id: 1, repository_selection: 'all', account: { login: 'octocat', type: 'User' } }
      const org = { id: 2, repository_selection: 'all', account: { login: 'acme', type: 'Organization' } }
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

  if (url.hostname === 'db.test') {
    log({ type: 'saved', path: url.pathname, row: JSON.parse(bodyText) })
    return reply(null, 201)
  }

  // Refuse everything else, so a test can never reach a real service.
  if (url.hostname !== '127.0.0.1') throw new Error(`Unexpected outgoing call to ${url.hostname}`)
  return realFetch(input, init)
}

await import('../supabase/functions/github-compiled/index.ts')
