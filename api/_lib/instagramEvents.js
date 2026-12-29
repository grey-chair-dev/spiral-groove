/**
 * Instagram → Neon events (replaces Make "Events From Instagram").
 * Reads recent posts via Meta Business Discovery, LLM-extracts Spiral Groove
 * attendable events, dedupes on fingerprint.
 */

const GRAPH_URL = 'https://graph.facebook.com/v27.0'
const DEFAULT_IG_USER_ID = '17841460914407885' // Grey Chair account that performs the lookup
const MEDIA_FIELDS = 'caption,timestamp,permalink,media_type,media_url,thumbnail_url'
const RATE_LIMIT_CODES = [4, 17, 32, 613, 80002]

export function stripLlmJsonFences(text) {
  let s = String(text || '')
  s = s.replace(/```json/gi, '')
  s = s.replace(/```/g, '')
  return s.trim()
}

export function parseEventExtraction(raw) {
  const cleaned = stripLlmJsonFences(raw)
  const start = cleaned.indexOf('{')
  const end = cleaned.lastIndexOf('}')
  if (start < 0 || end < start) throw new Error('LLM did not return JSON object')
  return JSON.parse(cleaned.slice(start, end + 1))
}

export function fingerprintFor(artist, eventDate) {
  return `${String(artist || '')
    .trim()
    .toLowerCase()}${String(eventDate || '').trim()}`
}

export function shouldInsertEvent(extracted) {
  if (!extracted || extracted.is_event !== true) return { ok: false, reason: 'not_event' }
  if (String(extracted.event_type || '').toLowerCase() === 'recap') return { ok: false, reason: 'recap' }
  const confidence = Number(extracted.confidence)
  if (!(confidence > 0.5)) return { ok: false, reason: 'low_confidence' }
  if (!String(extracted.artist || '').trim()) return { ok: false, reason: 'missing_artist' }
  if (!String(extracted.event_date || '').trim()) return { ok: false, reason: 'missing_date' }
  return { ok: true }
}

export function mapDiscoveryPosts(media) {
  const list = Array.isArray(media) ? media : []
  return list
    .map((item) => {
      const permalink = String(item?.permalink || '')
      const code = permalink.match(/\/(?:p|reel|tv)\/([^/?#]+)/)?.[1]
      if (!code) return null
      // Videos need the still frame; Meta may also omit media_url on reels.
      const image = item.media_type === 'VIDEO' ? item.thumbnail_url : item.media_url
      return {
        code,
        caption: String(item.caption || ''),
        timestamp: item.timestamp || null,
        mediaUrl: image || null,
        permalink,
      }
    })
    .filter(Boolean)
}

/** "Saturday, 2026-12-26 14:05" in the shop's timezone, or null. */
export function localPostTime(timestamp, timezone) {
  const date = new Date(timestamp || '')
  if (Number.isNaN(date.getTime())) return null
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      weekday: 'long',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(date)
      .map((part) => [part.type, part.value]),
  )
  return `${parts.weekday}, ${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`
}

export function eventExtractionPrompt({ caption, timestamp, nowIso, timezone }) {
  const zone = timezone || 'America/New_York'
  return `You are an event extraction engine for Spiral Groove Records (a record shop; captions often say "the shop" or "our store" — that means Spiral Groove Records).

Given an Instagram post, determine whether it represents a real-world event
that people can attend at the shop.

An event must invite people to show up at a specific date or time
(explicit or clearly implied, e.g. "this Saturday", "tonight", "Saturday 3–5").

Examples that ARE events: "Join us … this Saturday … live from 3–5", named artist playing at the shop, open mic with a date/time.
Examples that are NOT events: restock/new arrivals only, customer appreciation collages with no show time, pure past-weekend recaps with no future invite.

If it is NOT an event, return is_event=false and null for all other fields.

If it IS an event, extract and normalize the details.

Rules:
- Do NOT invent dates or times.
- Resolve relative dates like "this Saturday" or "tonight" against the date the post was published ("Posted" below), not today.
- Use "Today" only to tell whether the event is upcoming or already over.
- If the post is only a recap of a past event with no upcoming invite, set event_type="recap" (and is_event can still be true only if you also extract the past show; prefer is_event=false for pure recaps).
- If the event location is clearly elsewhere (not the shop / Spiral Groove), set is_event=false.
- Prefer is_event=true when a named artist is invited to play at the shop on a dated day.
- Output valid JSON only. No commentary.

Return format (always exactly this shape):

{
  "is_event": boolean,
  "event_type": "upcoming" | "same_day" | "recap" | null,
  "event_name": string | null,
  "artist": string | null,
  "venue": "Spiral Groove Records" | null,
  "event_date": "YYYY-MM-DD" | null,
  "start_time": "HH:MM" | null,
  "end_time": "HH:MM" | null,
  "event_description": string | null,
  "confidence": number
}

Post data:
- Caption: ${caption || '(empty)'}
- Posted (shop local time): ${localPostTime(timestamp, zone) || '(unknown)'}
- Today (ISO): ${nowIso}
- Timezone: ${zone}
`
}

export class InstagramFetchError extends Error {
  /**
   * @param {string} message
   * @param {{ class?: string }} [meta]
   */
  constructor(message, meta = {}) {
    super(message)
    this.name = 'InstagramFetchError'
    this.class = meta.class || 'other'
  }
}

/**
 * @param {{ username?: string, token?: string, igUserId?: string, fetchImpl?: typeof fetch }} [opts]
 */
export async function fetchRecentPosts(opts = {}) {
  const token = opts.token ?? process.env.META_PAGE_ACCESS_TOKEN
  if (!token) throw new InstagramFetchError('META_PAGE_ACCESS_TOKEN not set', { class: 'auth' })

  const igUserId = opts.igUserId || process.env.META_IG_USER_ID || DEFAULT_IG_USER_ID
  const username = String(opts.username || process.env.INSTAGRAM_USERNAME || 'spiral_groove_records_').replace(/^@/, '')
  const url = new URL(`${GRAPH_URL}/${igUserId}`)
  url.searchParams.set('fields', `business_discovery.username(${username}){media.limit(12){${MEDIA_FIELDS}}}`)

  let response
  let body
  try {
    // Token goes in a header so it never appears in a logged URL.
    response = await (opts.fetchImpl || fetch)(url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(20000),
    })
    body = await response.json()
  } catch (e) {
    throw new InstagramFetchError(`Instagram request failed: ${e?.message || e}`)
  }

  if (!response.ok || body?.error) {
    const code = body?.error?.code
    const cls = code === 190 ? 'auth' : RATE_LIMIT_CODES.includes(code) ? 'rate' : 'other'
    throw new InstagramFetchError(body?.error?.message || `Graph API HTTP ${response.status}`, { class: cls })
  }
  return mapDiscoveryPosts(body?.business_discovery?.media?.data)
}

/**
 * @param {{
 *   query: (sql: string, params?: any[]) => Promise<{ rows: any[], rowCount?: number }>,
 *   complete: (prompt: string) => Promise<string>,
 *   fetchPosts?: () => Promise<ReturnType<typeof mapDiscoveryPosts>>,
 *   now?: () => Date,
 *   dryRun?: boolean,
 *   sleepMs?: (ms: number) => Promise<void>,
 * }} opts
 */
export async function syncInstagramEvents(opts) {
  const {
    query,
    complete,
    fetchPosts = () => fetchRecentPosts(),
    now = () => new Date(),
    dryRun = process.env.INSTAGRAM_EVENTS_DRY_RUN === '1',
    sleepMs = (ms) => new Promise((r) => setTimeout(r, ms)),
  } = opts

  const posts = await fetchPosts()
  const timezone = process.env.INSTAGRAM_EVENTS_TZ || 'America/New_York'
  const nowIso = now().toISOString()

  const summary = {
    posts: posts.length,
    considered: 0,
    inserted: 0,
    skipped: [],
    dryRun: Boolean(dryRun),
  }

  for (let i = 0; i < posts.length; i++) {
    const post = posts[i]
    if (i > 0) await sleepMs(400)
    summary.considered += 1

    let extracted
    try {
      const raw = await complete(
        eventExtractionPrompt({
          caption: post.caption,
          timestamp: post.timestamp,
          nowIso,
          timezone,
        }),
      )
      extracted = parseEventExtraction(raw)
    } catch (e) {
      summary.skipped.push({ code: post.code, reason: 'llm_parse', detail: e?.message || String(e) })
      continue
    }

    const gate = shouldInsertEvent(extracted)
    if (!gate.ok) {
      summary.skipped.push({ code: post.code, reason: gate.reason })
      continue
    }

    const fingerprint = fingerprintFor(extracted.artist, extracted.event_date)
    const existing = await query(`SELECT id FROM events WHERE fingerprint = $1 LIMIT 1`, [fingerprint])
    if (existing.rows?.length) {
      summary.skipped.push({ code: post.code, reason: 'duplicate', fingerprint })
      continue
    }

    if (dryRun) {
      summary.skipped.push({
        code: post.code,
        reason: 'dry_run',
        fingerprint,
        eventDate: extracted.event_date,
        posted: localPostTime(post.timestamp, timezone),
        hasImage: Boolean(post.mediaUrl),
      })
      continue
    }

    await query(
      `INSERT INTO events (
        is_event, event_type, event_name, artist, venue,
        event_date, start_time, end_time, event_description, confidence,
        event_image_url, event_permalink, fingerprint, created_at, updated_at
      ) VALUES (
        $1, $2, $3, $4, $5,
        $6::date, NULLIF($7, '')::time, NULLIF($8, '')::time, $9, $10,
        $11, $12, $13, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
      )`,
      [
        true,
        extracted.event_type || null,
        extracted.event_name || null,
        extracted.artist || null,
        extracted.venue || 'Spiral Groove Records',
        extracted.event_date,
        extracted.start_time || '',
        extracted.end_time || '',
        extracted.event_description || null,
        Number(extracted.confidence),
        post.mediaUrl,
        post.permalink,
        fingerprint,
      ],
    )
    summary.inserted += 1
  }

  return summary
}
