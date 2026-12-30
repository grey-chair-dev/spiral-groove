# Spiral Groove Records

Online record store with Square payments: shop, events, locations and used-vinyl buying.

<p align="center"><img src="docs/screenshot.png" width="760" alt="Home page with search, navigation and a new-arrivals banner"></p>

## Run it

You need Node.js, and a Postgres database and Square keys for live products.

```bash
git clone https://github.com/grey-chair-dev/spiral-groove.git
cd spiral-groove
npm install
npm run dev
```

Open <http://localhost:3000>. For products and the other `/api` routes, copy the settings from `.env.example` to `.env.local`, then run `npm run dev:api` in a second terminal.

## Commands

| Command | Does |
|---|---|
| `npm run build` | Production build |
| `npm run typecheck` | TypeScript check |
| `npm run lint` | Fails today: ESLint is not installed by `npm install` |
| `npm test` | Script tests |

> [!WARNING]
> `npm run send:weekly-newsletter` sends real email.

Built with React, Vite, Tailwind CSS and serverless API routes in `api/`.

## More

[docs/reference.md](docs/reference.md) has the longer notes from the previous README.
