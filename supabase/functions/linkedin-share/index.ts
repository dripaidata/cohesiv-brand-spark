// LinkedIn share: posts a person's chosen Compiled cards to their own LinkedIn feed.
//
// Nothing is posted until the person has seen the post, pressed the button and approved it on LinkedIn.
// Nothing is stored or logged: the access token, images and text live only in this request's memory.
//
// Secrets (set in Supabase, never in the repo):
//   LINKEDIN_CLIENT_ID, LINKEDIN_CLIENT_SECRET
// Shared with github-compiled:
//   COMPILED_ALLOWED_ORIGINS  comma-separated origins allowed as redirect targets

import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors'
import { z } from 'npm:zod@3.23.8'

// Change this whenever this file changes. `npm run check:live` compares it with the deployed copy.
const VERSION = '2026-12-16.1'

// LinkedIn retires each API version after about a year. Supported versions:
// https://learn.microsoft.com/en-us/linkedin/marketing/versioning
const LINKEDIN_VERSION = '202611'
const SCOPES = 'openid profile w_member_social'
const ALLOWED_ORIGINS = (
  Deno.env.get('COMPILED_ALLOWED_ORIGINS') ?? 'https://dripaidata.com,https://www.dripaidata.com'
)
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean)

const StartSchema = z.object({
  action: z.literal('start'),
  redirectUri: z.string().url().max(300),
  state: z.string().min(16).max(128),
})

const PostSchema = z.object({
  action: z.literal('post'),
  code: z.string().min(1).max(2000),
  redirectUri: z.string().url().max(300),
  text: z.string().trim().min(1).max(2800),
  images: z
    .array(z.object({ alt: z.string().max(300), data: z.string().min(1).max(4_000_000) }))
    .min(1)
    .max(10),
})

const BodySchema = z.discriminatedUnion('action', [StartSchema, PostSchema])

// Simple in-memory rate limit per instance
const hits = new Map<string, number[]>()
function rateLimited(ip: string, limit = 20, windowMs = 60_000) {
  const now = Date.now()
  const list = (hits.get(ip) ?? []).filter((t) => now - t < windowMs)
  list.push(now)
  hits.set(ip, list)
  return list.length > limit
}

function allowedRedirect(uri: string) {
  try {
    const u = new URL(uri)
    return ALLOWED_ORIGINS.includes(u.origin) && u.pathname === '/compiled/linkedin'
  } catch {
    return false
  }
}

/** LinkedIn treats some characters as formatting. Escape them, and keep #words as real hashtags. */
function toCommentary(text: string) {
  const escape = (s: string) => s.replace(/[|{}@[\]()<>#\\*_~]/g, '\\$&')
  let out = ''
  let last = 0
  for (const m of text.matchAll(/(?<=^|\s)#([\p{L}\p{N}]+)/gu)) {
    out += escape(text.slice(last, m.index)) + `{hashtag|\\#|${m[1]}}`
    last = m.index! + m[0].length
  }
  return out + escape(text.slice(last))
}

function pngBytes(base64: string) {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
  const png = [0x89, 0x50, 0x4e, 0x47]
  if (!png.every((b, i) => bytes[i] === b)) throw new Error('not a png')
  return bytes
}

/** A failure whose message is safe and useful to show the person. */
class Shown extends Error {}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    })

  const clientId = Deno.env.get('LINKEDIN_CLIENT_ID')
  const clientSecret = Deno.env.get('LINKEDIN_CLIENT_SECRET')
  if (!clientId || !clientSecret) {
    return json({ error: 'LinkedIn sharing is not set up yet.', version: VERSION }, 503)
  }

  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'
  if (rateLimited(ip)) return json({ error: 'Too many requests. Try again in a minute.' }, 429)

  const parsed = BodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return json({ error: 'Bad request' }, 400)
  const body = parsed.data
  if (!allowedRedirect(body.redirectUri)) return json({ error: 'Redirect not allowed' }, 400)

  if (body.action === 'start') {
    const authorize = new URL('https://www.linkedin.com/oauth/v2/authorization')
    authorize.searchParams.set('response_type', 'code')
    authorize.searchParams.set('client_id', clientId)
    authorize.searchParams.set('redirect_uri', body.redirectUri)
    authorize.searchParams.set('state', body.state)
    authorize.searchParams.set('scope', SCOPES)
    return json({ authorizeUrl: authorize.toString(), version: VERSION })
  }

  let images: { alt: string; bytes: Uint8Array }[]
  try {
    images = body.images.map((i) => ({ alt: i.alt, bytes: pngBytes(i.data) }))
  } catch {
    return json({ error: 'Bad request' }, 400)
  }

  const tokenRes = await fetch('https://www.linkedin.com/oauth/v2/accessToken', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: body.code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: body.redirectUri,
    }),
  })
  const tokenJson = await tokenRes.json().catch(() => ({}))
  const token: string | undefined = tokenJson?.access_token
  if (!token) {
    if (tokenJson?.error === 'invalid_client') {
      return json({ error: 'LinkedIn sharing is not set up correctly on our side.' }, 503)
    }
    return json({ error: 'LinkedIn sign-in expired. Please try again.' }, 400)
  }

  try {
    return json({ url: await publish(token, body.text, images) })
  } catch (err) {
    const message = err instanceof Shown ? err.message : 'LinkedIn did not accept the post. Please try again.'
    return json({ error: message }, 502)
  }
})

async function publish(token: string, text: string, images: { alt: string; bytes: Uint8Array }[]) {
  const auth = { Authorization: `Bearer ${token}` }
  const rest = (path: string, payload: unknown) =>
    fetch(`https://api.linkedin.com/rest/${path}`, {
      method: 'POST',
      headers: {
        ...auth,
        'Content-Type': 'application/json',
        'LinkedIn-Version': LINKEDIN_VERSION,
        'X-Restli-Protocol-Version': '2.0.0',
      },
      body: JSON.stringify(payload),
    })

  const me = await fetch('https://api.linkedin.com/v2/userinfo', { headers: auth })
  const sub = (await me.json().catch(() => null))?.sub
  if (!me.ok || !sub) throw new Error('userinfo')
  const author = `urn:li:person:${sub}`

  // Uploads keep their order, so the cards appear in the post in the same order as on the page.
  const uploaded = await Promise.all(
    images.map(async ({ alt, bytes }) => {
      const init = await rest('images?action=initializeUpload', { initializeUploadRequest: { owner: author } })
      if (init.status === 403) throw new Shown('LinkedIn did not give permission to post. Please try again and allow it.')
      const value = (await init.json().catch(() => null))?.value
      if (!init.ok || !value?.uploadUrl || !value?.image) throw new Error('initializeUpload')
      const put = await fetch(value.uploadUrl, {
        method: 'PUT',
        headers: { ...auth, 'Content-Type': 'image/png' },
        body: new Uint8Array(bytes),
      })
      if (!put.ok) throw new Error('upload')
      return { id: value.image as string, altText: alt }
    }),
  )

  const res = await rest('posts', {
    author,
    commentary: toCommentary(text),
    visibility: 'PUBLIC',
    distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
    // LinkedIn's multi-image format needs at least two images.
    content: uploaded.length === 1 ? { media: uploaded[0] } : { multiImage: { images: uploaded } },
    lifecycleState: 'PUBLISHED',
    isReshareDisabledByAuthor: false,
  })
  if (res.status === 429) throw new Shown('LinkedIn says you have posted too much today. Please try again tomorrow.')
  if (!res.ok) throw new Error('post')
  const id = res.headers.get('x-restli-id')
  return id ? `https://www.linkedin.com/feed/update/${id}/` : 'https://www.linkedin.com/feed/'
}
