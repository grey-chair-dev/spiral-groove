/**
 * Run yourself in a terminal: node scripts/meta-page-token.mjs
 * Turns a short-lived Graph API Explorer user token into the Page token,
 * saves it to .env.meta.local (mode 600). Never prints the token or secret.
 */
import { writeFileSync, chmodSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { Writable } from 'node:stream'

const APP_ID = '1182205111017158'
const PAGE_ID = '105270961872366'
const GRAPH = 'https://graph.facebook.com/v27.0'

function askHidden(label) {
  process.stdout.write(label)
  const muted = new Writable({ write: (_chunk, _enc, done) => done() })
  const rl = createInterface({ input: process.stdin, output: muted, terminal: true })
  return new Promise((resolve) =>
    rl.question('', (answer) => {
      rl.close()
      process.stdout.write('\n')
      resolve(answer.trim())
    }),
  )
}

async function graph(path, params) {
  const res = await fetch(`${GRAPH}/${path}?${new URLSearchParams(params)}`)
  const body = await res.json()
  if (body.error) throw new Error(`${path}: ${body.error.message}`)
  return body
}

const when = (seconds) => (seconds ? new Date(seconds * 1000).toISOString() : 'never')

const secret = await askHidden('App secret (hidden): ')
const shortToken = await askHidden('User token from Graph API Explorer (hidden): ')

const long = await graph('oauth/access_token', {
  grant_type: 'fb_exchange_token',
  client_id: APP_ID,
  client_secret: secret,
  fb_exchange_token: shortToken,
})
const pages = await graph('me/accounts', { access_token: long.access_token, limit: '100' })
const page = pages.data?.find((p) => p.id === PAGE_ID)
if (!page?.access_token) throw new Error(`Page ${PAGE_ID} not in this user's Page list`)

const { data } = await graph('debug_token', { input_token: page.access_token, access_token: `${APP_ID}|${secret}` })
writeFileSync('.env.meta.local', `META_PAGE_ACCESS_TOKEN=${page.access_token}\n`, { mode: 0o600 })
chmodSync('.env.meta.local', 0o600)

console.log('Saved .env.meta.local')
console.log(`valid: ${data.is_valid}`)
console.log(`token expires: ${when(data.expires_at)}`)
console.log(`data access expires: ${when(data.data_access_expires_at)}`)
