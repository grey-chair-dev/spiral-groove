/**
 * node scripts/instagram-dry-run.mjs <env-file> [more env files]
 * Runs the Instagram sync without writing events; prints the summary only.
 */
import dotenv from 'dotenv'

for (const path of process.argv.slice(2)) dotenv.config({ path, quiet: true })

const { query } = await import('../api/db.js')
const { createCompleter } = await import('../api/_lib/staffPicks.js')
const { syncInstagramEvents } = await import('../api/_lib/instagramEvents.js')

const summary = await syncInstagramEvents({
  query,
  complete: createCompleter(process.env, fetch, { maxTokens: 1024 }),
  dryRun: true,
})
console.log(JSON.stringify(summary, null, 2))
process.exit(0)
