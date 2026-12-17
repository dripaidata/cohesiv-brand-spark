// Compiled: builds a year-in-code recap for whoever signs in with GitHub.
//
// What is stored (table public.compiled_runs, one row per finished recap):
//   the email the person typed, their GitHub username, the year and the recap
//   stats (counts, language names, builder type).
// What is never stored or logged:
//   the access token, code, repo names or commit messages.
// The access token lives only in this request's memory and is revoked before
// the response is sent, whether the recap succeeded or not.
//
// Ties are cut after the recap: the app is uninstalled from the person's own account
// straight away, and from everything else by the hourly "sweep" (see the
// compiled_disconnect_sweep migration), which also covers people who never finish.
//
// Secrets (set in Lovable, never in the repo):
//   GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET
//   GITHUB_APP_PRIVATE_KEY   the app's .pem file. Used only to uninstall the app, never to read repos.
// Optional:
//   COMPILED_ALLOWED_ORIGINS  comma-separated origins allowed as redirect targets
//   GITHUB_APP_SLUG          defaults to "drip-code-wrapped"

import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors'
import { z } from 'npm:zod@3.23.8'
import { createClient } from 'npm:@supabase/supabase-js@2'
import { createPrivateKey, createSign, type KeyObject } from 'node:crypto'

// Change this whenever this file changes. "start" reports it, and `npm run check:live` compares it
// with the deployed copy, so a missed redeploy is caught before a person hits it.
const VERSION = '2026-12-17.2'

const API = 'https://api.github.com'
const APP_SLUG = Deno.env.get('GITHUB_APP_SLUG') ?? 'drip-code-wrapped'
const ALLOWED_ORIGINS = (
  Deno.env.get('COMPILED_ALLOWED_ORIGINS') ?? 'https://dripaidata.com,https://www.dripaidata.com'
)
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean)

const MAX_REPOS = 100
const MAX_COMMIT_PAGES_PER_REPO = 10
const MAX_PR_PAGES_PER_REPO = 5
const CONCURRENCY = 6

// We promise removal within 24 hours. Starting at 12 leaves room for missed hourly runs.
const HOUR = 3_600_000
const SWEEP_AFTER_MS = 12 * HOUR
const PROMISE_MS = 24 * HOUR

const StartSchema = z.object({
  action: z.literal('start'),
  redirectUri: z.string().url().max(300),
  state: z.string().min(16).max(128),
})

const FinishSchema = z.object({
  action: z.literal('finish'),
  code: z.string().min(1).max(200),
  email: z.string().trim().email().max(255),
  redirectUri: z.string().url().max(300),
  tz: z.string().max(64).optional(),
  year: z.number().int().min(2008).max(2100).optional(),
  // accounts: list the GitHub accounts this person has connected. build: make the recap.
  mode: z.enum(['accounts', 'build']).optional(),
  // Repos the person ticked on our site (owner/name). Only repos the app can already see are used.
  repos: z.array(z.string().min(3).max(200)).max(1000).optional(),
})

// Both are safe for anyone to call: sweep only removes what is already due, check only reports yes or no.
const SweepSchema = z.object({ action: z.literal('sweep') })
const CheckSchema = z.object({ action: z.literal('check') })

const BodySchema = z.discriminatedUnion('action', [StartSchema, FinishSchema, SweepSchema, CheckSchema])

// Simple in-memory rate limit per instance
const hits = new Map<string, number[]>()
function rateLimited(ip: string, limit = 10, windowMs = 60_000) {
  const now = Date.now()
  const list = (hits.get(ip) ?? []).filter((t) => now - t < windowMs)
  list.push(now)
  hits.set(ip, list)
  return list.length > limit
}

function allowedRedirect(uri: string) {
  try {
    const u = new URL(uri)
    return ALLOWED_ORIGINS.includes(u.origin) && u.pathname === '/compiled/callback'
  } catch {
    return false
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    })

  const clientId = Deno.env.get('GITHUB_CLIENT_ID')
  const clientSecret = Deno.env.get('GITHUB_CLIENT_SECRET')
  if (!clientId || !clientSecret) return json({ error: 'Compiled is not set up yet.' }, 503)

  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'
  if (rateLimited(ip)) return json({ error: 'Too many requests. Try again in a minute.' }, 429)

  let body: z.infer<typeof BodySchema>
  try {
    const parsed = BodySchema.safeParse(await req.json())
    if (!parsed.success) return json({ error: 'Bad request' }, 400)
    body = parsed.data
  } catch {
    return json({ error: 'Bad request' }, 400)
  }

  if (body.action === 'sweep') return json({ ok: await sweep(clientId) })
  if (body.action === 'check') return json(await checkDisconnect(clientId))

  if (!allowedRedirect(body.redirectUri)) return json({ error: 'Redirect not allowed' }, 400)

  if (body.action === 'start') {
    const authorize = new URL('https://github.com/login/oauth/authorize')
    authorize.searchParams.set('client_id', clientId)
    authorize.searchParams.set('redirect_uri', body.redirectUri)
    authorize.searchParams.set('state', body.state)
    const install = new URL(`https://github.com/apps/${APP_SLUG}/installations/new`)
    install.searchParams.set('state', body.state)
    return json({ authorizeUrl: authorize.toString(), installUrl: install.toString(), version: VERSION })
  }

  // finish: swap the one-time code for a token, build the recap, revoke the token.
  const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      code: body.code,
      redirect_uri: body.redirectUri,
    }),
  })
  const tokenJson = await tokenRes.json().catch(() => ({}))
  const token: string | undefined = tokenJson?.access_token
  if (!token) {
    // Our setup being wrong is not the same as the person's sign-in expiring, so say which it was.
    const setupProblem =
      tokenRes.status === 404 ||
      ['incorrect_client_credentials', 'redirect_uri_mismatch'].includes(tokenJson?.error)
    if (setupProblem) return json({ error: 'GitHub sign-in is not set up correctly on our side.' }, 503)
    return json({ error: 'GitHub sign-in expired. Please start again.' }, 400)
  }

  let finished = false
  try {
    if (body.mode === 'accounts') return json(await listAccounts(token))
    const result = await buildRecap(token, body.tz, body.year, body.repos)
    if (result.needsInstall || !result.stats) return json(result)
    const saved = await saveRun(body.email, result)
    finished = true
    const { installations, ...recap } = result
    return json({ ...recap, saved, ...(await disconnect(clientId, result.user.login, installations ?? [])) })
  } catch (_err) {
    return json({ error: 'We could not read your GitHub activity. Please try again.' }, 502)
  } finally {
    await revokeAccess(clientId, clientSecret, token, finished)
  }
})

async function saveRun(
  email: string,
  result: { user: { login: string }; year: number; stats?: unknown },
): Promise<boolean> {
  const url = Deno.env.get('SUPABASE_URL')
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !key) {
    console.error('compiled_runs save failed: database settings are missing')
    return false
  }
  const db = createClient(url, key, { auth: { persistSession: false } })
  // A failed save should not cost the person their recap. Log only the status and code: the full
  // error can repeat the row, which holds their email.
  try {
    const { error, status } = await db
      .from('compiled_runs')
      .insert({ email: email.toLowerCase(), github_login: result.user.login, year: result.year, stats: result.stats })
    if (!error) return true
    console.error(`compiled_runs save failed: status ${status}, code ${error.code || 'none'}`)
  } catch {
    console.error('compiled_runs save failed: no answer from the database')
  }
  return false
}

/** Cancels this sign-in. Once the recap is made, also cancels the person's approval of the app. */
async function revokeAccess(clientId: string, clientSecret: string, token: string, finished: boolean) {
  const cancel = (what: 'grant' | 'token') =>
    fetch(`${API}/applications/${clientId}/${what}`, {
      method: 'DELETE',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Basic ${btoa(`${clientId}:${clientSecret}`)}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'drip-code-wrapped',
      },
      body: JSON.stringify({ access_token: token }),
    })
  try {
    if (finished && (await cancel('grant')).ok) return
    await cancel('token')
  } catch {
    // Best effort. GitHub user tokens for this app also expire on their own after 8 hours.
  }
}

// ---------- Cutting ties ----------

/** Reads the .pem text, including when a secrets form has flattened its line breaks. */
function readPrivateKey(): KeyObject | null {
  const text = (Deno.env.get('GITHUB_APP_PRIVATE_KEY') ?? '').replace(/\\n/g, '\n')
  const m = text.match(/-----BEGIN ([A-Z ]*PRIVATE KEY)-----([\s\S]+?)-----END/)
  if (!m) return null
  const lines = m[2].replace(/\s+/g, '').match(/.{1,64}/g) ?? []
  try {
    return createPrivateKey(`-----BEGIN ${m[1]}-----\n${lines.join('\n')}\n-----END ${m[1]}-----\n`)
  } catch {
    return null
  }
}

/** GitHub access as the app itself. Null when the private key is missing or GitHub refuses it. */
async function appClient(clientId: string) {
  const key = readPrivateKey()
  if (!key) {
    console.error('Cannot disconnect: GITHUB_APP_PRIVATE_KEY is missing or unreadable')
    return null
  }
  const part = (v: unknown) => btoa(JSON.stringify(v)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  const now = Math.floor(Date.now() / 1000)
  const unsigned = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({ iat: now - 60, exp: now + 540, iss: clientId })}`
  const jwt = `${unsigned}.${createSign('RSA-SHA256').update(unsigned).sign(key, 'base64url')}`
  const call = (path: string, method = 'GET') =>
    fetch(`${API}${path}`, {
      method,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${jwt}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'drip-code-wrapped',
      },
    })

  const me = await call('/app').catch(() => null)
  await me?.body?.cancel()
  if (!me?.ok) {
    console.error(`Cannot disconnect: GitHub refused the app's private key, status ${me?.status ?? 'none'}`)
    return null
  }

  return {
    async uninstall(id: number): Promise<boolean> {
      const res = await call(`/app/installations/${id}`, 'DELETE').catch(() => null)
      await res?.body?.cancel()
      const gone = !!res && (res.ok || res.status === 404) // 404: someone already removed it.
      if (!gone) console.error(`Uninstall failed: status ${res?.status ?? 'none'}`)
      return gone
    },
    /** Installations made more than this long ago. */
    async olderThan(ms: number): Promise<number[]> {
      const ids: number[] = []
      for (let page = 1; page <= 50; page++) {
        const res = await call(`/app/installations?per_page=100&page=${page}`)
        if (!res.ok) throw new Error(`list ${res.status}`)
        const batch: { id: number; created_at: string }[] = await res.json()
        for (const inst of batch) if (Date.now() - Date.parse(inst.created_at) > ms) ids.push(inst.id)
        if (batch.length < 100) break
      }
      return ids
    },
  }
}

/**
 * Uninstalls the app from the person's own account. Organizations, and other people's accounts they
 * can see, wait for the sweep so nobody else is cut off partway through their own recap.
 */
async function disconnect(clientId: string, login: string, installations: Installation[]) {
  const app = await appClient(clientId).catch(() => null)
  const connections = await Promise.all(
    installations.map(async (inst) => {
      const name = inst.account?.login ?? 'unknown'
      const organization = inst.account?.type === 'Organization'
      const own = !organization && name.toLowerCase() === login.toLowerCase()
      return {
        login: name,
        // Only where this person could remove it themselves.
        manageUrl: own || organization ? (inst.html_url ?? null) : null,
        removed: own && !!app && (await app.uninstall(inst.id)),
      }
    }),
  )
  return { connections, autoDisconnect: !!app }
}

/** Runs every hour. Uninstalls the app everywhere it has been installed for a while. */
async function sweep(clientId: string): Promise<boolean> {
  try {
    const app = await appClient(clientId)
    if (!app) return false
    const results = await pool(await app.olderThan(SWEEP_AFTER_MS), CONCURRENCY, app.uninstall)
    return results.every(Boolean)
  } catch {
    console.error('Sweep failed: could not list installations')
    return false
  }
}

/** For npm run check:live. Changes nothing. */
async function checkDisconnect(clientId: string) {
  try {
    const app = await appClient(clientId)
    if (!app) return { canDisconnect: false, overdue: false }
    return { canDisconnect: true, overdue: (await app.olderThan(PROMISE_MS)).length > 0 }
  } catch {
    return { canDisconnect: false, overdue: false }
  }
}

// ---------- GitHub reads ----------

type Repo = {
  full_name: string
  language: string | null
  pushed_at: string | null
  fork: boolean
  owner?: { type?: string }
}

type Installation = {
  id: number
  html_url?: string
  account?: { login?: string; type?: string }
}

function client(token: string) {
  return async function gh(path: string): Promise<{ status: number; data: any }> {
    const res = await fetch(path.startsWith('http') ? path : `${API}${path}`, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'drip-code-wrapped',
      },
    })
    const data = res.status === 204 ? null : await res.json().catch(() => null)
    return { status: res.status, data }
  }
}

async function pool<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let i = 0
  const workers = Array.from({ length: Math.min(size, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++
      out[idx] = await fn(items[idx])
    }
  })
  await Promise.all(workers)
  return out
}

type CommitFact = { at: Date; ai: boolean; language: string | null; org: boolean }
type PrFact = { createdAt: Date; mergedAt: Date | null }

const AI_TRAILER =
  /(co-authored-by:[^\n]*(claude|copilot|cursor|devin|codex|gemini|chatgpt|openai|lovable|windsurf|aider|anthropic))|(generated with \[?claude)|(\[bot\])/i

async function buildRecap(
  token: string,
  tzIn: string | undefined,
  yearIn: number | undefined,
  picked?: string[],
) {
  const gh = client(token)
  const tz = validTz(tzIn) ? tzIn! : 'UTC'
  const now = new Date()
  const year = yearIn ?? (now.getUTCMonth() === 0 ? now.getUTCFullYear() - 1 : now.getUTCFullYear())
  const since = `${year}-01-01T00:00:00Z`
  const until = `${year + 1}-01-01T00:00:00Z`
  const sinceDate = new Date(since)

  const me = await gh('/user')
  if (me.status !== 200) throw new Error('user')
  const login: string = me.data.login

  // Repos this person chose when installing the app.
  const installs = await gh('/user/installations?per_page=100')
  const installations: Installation[] = installs.data?.installations ?? []
  const repoMap = new Map<string, Repo>()
  for (const inst of installations) {
    for (let page = 1; page <= 5; page++) {
      const r = await gh(`/user/installations/${inst.id}/repositories?per_page=100&page=${page}`)
      const repos: Repo[] = r.data?.repositories ?? []
      for (const repo of repos) repoMap.set(repo.full_name, repo)
      if (repos.length < 100) break
    }
  }

  const user = { login, name: me.data.name ?? null, avatarUrl: me.data.avatar_url ?? null }
  if (repoMap.size === 0) return { needsInstall: true, user, year }

  if (picked && picked.length > 0) {
    const keep = new Set(picked.map((n) => n.toLowerCase()))
    for (const name of [...repoMap.keys()]) if (!keep.has(name.toLowerCase())) repoMap.delete(name)
    if (repoMap.size === 0) return { needsInstall: true, user, year }
  }

  const repos = [...repoMap.values()]
    .filter((r) => !r.pushed_at || new Date(r.pushed_at) >= sinceDate)
    .sort((a, b) => (b.pushed_at ?? '').localeCompare(a.pushed_at ?? ''))
    .slice(0, MAX_REPOS)

  const commits: CommitFact[] = []
  const prs: PrFact[] = []
  const reposWithCommits = new Set<string>()

  await pool(repos, CONCURRENCY, async (repo) => {
    for (let page = 1; page <= MAX_COMMIT_PAGES_PER_REPO; page++) {
      const r = await gh(
        `/repos/${repo.full_name}/commits?author=${encodeURIComponent(login)}&since=${since}&until=${until}&per_page=100&page=${page}`,
      )
      if (r.status !== 200 || !Array.isArray(r.data)) break
      for (const c of r.data) {
        const dateStr = c?.commit?.author?.date ?? c?.commit?.committer?.date
        if (!dateStr) continue
        const msg: string = c?.commit?.message ?? ''
        commits.push({ at: new Date(dateStr), ai: AI_TRAILER.test(msg), language: repo.language, org: repo.owner?.type === 'Organization' })
        reposWithCommits.add(repo.full_name)
      }
      if (r.data.length < 100) break
    }
    for (let page = 1; page <= MAX_PR_PAGES_PER_REPO; page++) {
      const r = await gh(`/repos/${repo.full_name}/pulls?state=all&sort=created&direction=desc&per_page=100&page=${page}`)
      if (r.status !== 200 || !Array.isArray(r.data)) break
      let older = false
      for (const p of r.data) {
        const created = new Date(p.created_at)
        if (created < sinceDate) {
          older = true
          continue
        }
        if (created >= new Date(until)) continue
        if (p?.user?.login !== login) continue
        prs.push({ createdAt: created, mergedAt: p.merged_at ? new Date(p.merged_at) : null })
      }
      if (older || r.data.length < 100) break
    }
  })

  return { needsInstall: false, user, year, tz, installations, stats: computeStats(commits, prs, reposWithCommits.size, year, tz) }
}

// The accounts (personal and organizations) this person has installed the app on, with repo counts.
async function listAccounts(token: string) {
  const gh = client(token)
  const me = await gh('/user')
  if (me.status !== 200) throw new Error('user')
  const user = { login: me.data.login, name: me.data.name ?? null, avatarUrl: me.data.avatar_url ?? null }
  const installs = await gh('/user/installations?per_page=100')
  const list: any[] = installs.data?.installations ?? []
  const accounts = await pool(list, CONCURRENCY, async (inst) => {
    const repos: { fullName: string; name: string; private: boolean; pushedAt: string | null }[] = []
    for (let page = 1; page <= 5; page++) {
      const r = await gh(`/user/installations/${inst.id}/repositories?per_page=100&page=${page}`)
      const batch: any[] = r.data?.repositories ?? []
      for (const repo of batch) {
        repos.push({ fullName: repo.full_name, name: repo.name, private: !!repo.private, pushedAt: repo.pushed_at ?? null })
      }
      if (batch.length < 100) break
    }
    repos.sort((a, b) => (b.pushedAt ?? '').localeCompare(a.pushedAt ?? ''))
    return {
      login: inst.account?.login ?? 'unknown',
      type: inst.account?.type === 'Organization' ? 'organization' : 'personal',
      avatarUrl: inst.account?.avatar_url ?? null,
      allRepos: inst.repository_selection === 'all',
      repoCount: repos.length,
      repos,
    }
  })
  return { user, accounts }
}

function validTz(tz: string | undefined) {
  if (!tz) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
    return true
  } catch {
    return false
  }
}

// ---------- Stats ----------

function computeStats(commits: CommitFact[], prs: PrFact[], repoCount: number, year: number, tz: string) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
    weekday: 'short',
  })
  const months = new Array(12).fill(0)
  const hours = new Array(24).fill(0)
  const weekday = new Array(7).fill(0) // Mon..Sun
  const wdIndex: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 }
  const daily = new Map<string, number>()
  const langs = new Map<string, number>()
  let ai = 0
  let aiSecondHalf = 0
  let org = 0

  for (const c of commits) {
    const parts = Object.fromEntries(fmt.formatToParts(c.at).map((p) => [p.type, p.value]))
    if (Number(parts.year) !== year) continue
    const day = `${parts.year}-${parts.month}-${parts.day}`
    months[Number(parts.month) - 1]++
    hours[Number(parts.hour) % 24]++
    weekday[wdIndex[parts.weekday] ?? 0]++
    daily.set(day, (daily.get(day) ?? 0) + 1)
    if (c.language) langs.set(c.language, (langs.get(c.language) ?? 0) + 1)
    if (c.org) org++
    if (c.ai) {
      ai++
      if (Number(parts.month) > 6) aiSecondHalf++
    }
  }

  const total = months.reduce((a, b) => a + b, 0)
  const pct = (n: number) => (total ? Math.round((n / total) * 100) : 0)

  // Longest streak of consecutive active days
  const days = [...daily.keys()].sort()
  let best = 0
  let bestStart: string | null = null
  let bestEnd: string | null = null
  let run = 0
  let runStart: string | null = null
  let prev: number | null = null
  for (const d of days) {
    const t = Date.parse(`${d}T00:00:00Z`)
    if (prev !== null && t - prev === 86_400_000) run++
    else {
      run = 1
      runStart = d
    }
    if (run > best) {
      best = run
      bestStart = runStart
      bestEnd = d
    }
    prev = t
  }

  const biggestDays = [...daily.entries()]
    .map(([date, n]) => ({ date, commits: n }))
    .sort((a, b) => b.commits - a.commits || a.date.localeCompare(b.date))
  const topDay = biggestDays[0] ?? null

  const peakHour = total ? hours.indexOf(Math.max(...hours)) : null
  const lateNight = hours.slice(21).reduce((a, b) => a + b, 0) + hours.slice(0, 4).reduce((a, b) => a + b, 0)
  const early = hours.slice(4, 9).reduce((a, b) => a + b, 0)
  const busiestMonth = total ? months.indexOf(Math.max(...months)) : null
  const secondHalf = months.slice(6).reduce((a, b) => a + b, 0)
  const busiestWeekday = total ? weekday.indexOf(Math.max(...weekday)) : null

  const langTotal = [...langs.values()].reduce((a, b) => a + b, 0)
  const topLanguages = [...langs.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([name, n]) => ({ name, pct: langTotal ? Math.round((n / langTotal) * 100) : 0 }))

  const yearPrs = prs.filter((p) => p.createdAt.getUTCFullYear() === year)
  const merged = yearPrs.filter((p) => p.mergedAt)
  const mergeMinutes = merged
    .map((p) => (p.mergedAt!.getTime() - p.createdAt.getTime()) / 60_000)
    .sort((a, b) => a - b)
  const medianMerge = mergeMinutes.length ? Math.round(mergeMinutes[Math.floor(mergeMinutes.length / 2)]) : null
  const mergesByMonth = new Array(12).fill(0)
  for (const p of merged) mergesByMonth[p.mergedAt!.getUTCMonth()]++
  const busiestMergeMonth = merged.length ? mergesByMonth.indexOf(Math.max(...mergesByMonth)) : null
  const sameDay = mergeMinutes.filter((m) => m < 24 * 60).length

  const top5Days = [...daily.values()].sort((a, b) => b - a).slice(0, 5).reduce((a, b) => a + b, 0)

  const builderType = pickType({
    lateNightPct: pct(lateNight),
    secondHalfPct: pct(secondHalf),
    medianMerge,
    mergedCount: merged.length,
    streak: best,
    top5Pct: pct(top5Days),
    repoCount,
    languageCount: langs.size,
  })

  return {
    commits: total,
    activeDays: daily.size,
    repos: repoCount,
    months,
    hours,
    weekday,
    peakHour,
    lateNightPct: pct(lateNight),
    earlyPct: pct(early),
    busiestMonth,
    busiestWeekday,
    secondHalfPct: pct(secondHalf),
    topDay,
    nextDays: biggestDays.slice(1, 3),
    firstDay: days[0] ?? null,
    streak: { days: best, start: bestStart, end: bestEnd },
    topLanguages,
    aiPct: pct(ai),
    aiSecondHalfPct: ai ? Math.round((aiSecondHalf / ai) * 100) : 0,
    // Share of commits in organization repos. Only the split is reported, never a name.
    orgPct: pct(org),
    prs: {
      opened: yearPrs.length,
      merged: merged.length,
      medianMergeMinutes: medianMerge,
      busiestMonth: busiestMergeMonth === null ? null : { month: busiestMergeMonth, merged: mergesByMonth[busiestMergeMonth] },
      sameDayPct: merged.length ? Math.round((sameDay / merged.length) * 100) : 0,
    },
    builderType,
  }
}

function pickType(s: {
  lateNightPct: number
  secondHalfPct: number
  medianMerge: number | null
  mergedCount: number
  streak: number
  top5Pct: number
  repoCount: number
  languageCount: number
}) {
  if (s.lateNightPct >= 25) return { name: 'The Night Owl', why: 'A big share of your work landed after 9pm.' }
  if (s.secondHalfPct >= 60 && s.mergedCount >= 10 && s.medianMerge !== null && s.medianMerge <= 60)
    return { name: 'The Closer', why: 'You finished the year strong and merged fast.' }
  if (s.streak >= 21) return { name: 'The Marathoner', why: 'You kept a long run of days without a break.' }
  if (s.top5Pct >= 25) return { name: 'The Sprinter', why: 'A handful of huge days carried your year.' }
  if (s.repoCount >= 10 && s.languageCount >= 4) return { name: 'The Explorer', why: 'You spread out across many projects and languages.' }
  return { name: 'The Steady Hand', why: 'You showed up and shipped all year.' }
}
