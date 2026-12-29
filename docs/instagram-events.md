# Instagram → Events sync

Replaces Make scenario **Events From Instagram** (4018128).

## Flow

1. Daily Vercel Cron `40 22 * * *` → `GET /api/instagram-events-sync`
2. Meta Business Discovery (`graph.facebook.com`, 12 latest posts of `INSTAGRAM_USERNAME`)
3. LLM extracts Spiral Groove attendable events (same rules as Make)
4. Insert into Neon `events` when fingerprint is new, confidence > 0.5, not recap, artist present

Uses a Grey Chair Page token (Meta app "Grey Chair Events", `1182205111017158`, development mode). Site already reads events via `/api/events`.

## Env

| Var | Notes |
|---|---|
| `META_PAGE_ACCESS_TOKEN` | Required. Page token for Page `105270961872366`. Server-side only |
| `META_IG_USER_ID` | Default `17841460914407885` (Grey Chair IG account) |
| `STAFF_PICKS_LLM_API_KEY` / `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` | Required for extraction |
| `INSTAGRAM_USERNAME` | Default `spiral_groove_records_` |
| `INSTAGRAM_EVENTS_TZ` | Default `America/New_York` (relative dates) |
| `INSTAGRAM_EVENTS_DRY_RUN=1` | Log inserts without writing |
| `WEBHOOK_SECRET` | Manual `POST` with `x-webhook-secret` |
| `CRON_SECRET` | Cron `Authorization: Bearer …` when set |

## Manual smoke

```bash
curl -X POST -H "x-webhook-secret: $WEBHOOK_SECRET" \
  "https://www.spiralgrooverecords.com/api/instagram-events-sync?dryRun=1"
```

## Limits

- 12 posts per run — daily cron is enough if they post regularly
- Relative dates resolve against each post's publish time
- Graph error 190 (bad or expired token) → 503 `auth`; rate limits → 503 `rate`
- `media_url` can be missing on some reels; videos use `thumbnail_url`
- Image URLs are Instagram CDN links and expire after a while
