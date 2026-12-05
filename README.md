# Loop Backend

A Node.js API for the Loop recycling frontend.

## Features

- Persistent Postgres (Neon) accounts and bearer sessions
- Location and recycling-rule lookup
- Item search
- Profile updates
- Image scan upload endpoint
- Teachable Machine class-to-item mapping for the published image model
- Password hashing with Node.js `scrypt`

## Run

```bash
npm install
cp .env.example .env
npm run dev
```

The API runs at `http://localhost:3001` by default. Without `DATABASE_URL`, it
uses an in-memory Postgres (PGlite), so local data resets on restart. Set
`DATABASE_URL` to a Neon connection string to use a real database.
Cross-origin requests are enabled for `http://localhost:5173`, `http://localhost:8443` and
`https://bingotesting238.netlify.app` by default. Override `CORS_ORIGIN` with a
comma-separated list of exact origins if needed.

## Deploy (Neon + Render)

1. **Neon**: create a project at neon.com, then copy the **pooled** connection
   string from *Connect* (host contains `-pooler`, ends with `?sslmode=require`).
   Tables are created automatically on first start.
2. **Render**: *New → Blueprint*, pick this repo. Render reads `render.yaml`.
   When prompted, paste the Neon string as `DATABASE_URL`.
3. Point the frontend at `https://<your-service>.onrender.com/api`. If the
   frontend origin changes, update `CORS_ORIGIN` in Render.

Free Render services sleep after inactivity, so the first request can take
about 30–60 seconds.

## API

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/health` | Health check |
| GET | `/api/locations` | Supported locations |
| GET | `/api/items?search=` | Item catalog |
| POST | `/api/lookup` | Resolve a sorting rule |
| POST | `/api/auth/register` | Create an account |
| POST | `/api/auth/login` | Sign in |
| POST | `/api/auth/logout` | Sign out |
| GET | `/api/auth/me` | Get the signed-in account |
| PATCH | `/api/profile` | Update account and location |
| POST | `/api/scans` | Upload an item photo and resolve a rule |
| GET | `/api/scanner/config` | Teachable Machine model URL and supported labels |

Send authenticated requests with `Authorization: Bearer <token>`.

The scanner model runs in the browser. Load the `modelUrl` from
`GET /api/scanner/config`, pass the top prediction's `className` and `probability`
to `POST /api/scans` along with the user's `city` and optional `homeType`. The
configured model is
`https://teachablemachine.withgoogle.com/models/BtkIYoKqp/`; the scanner config
endpoint lists all of its class labels. The labels map to their matching catalog
examples. The model's background/no-item class and unknown labels are rejected
rather than assigned a sorting rule. A photo may optionally be included as
multipart field `photo`.
