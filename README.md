# Incident Desk

A small MERN incident tracker for on-call teams. You log an incident, someone acknowledges and owns it, and it moves through a **strict lifecycle** to resolution. Every change lands in an **append-only audit timeline**, and the dashboard shows **MTTA** (mean time to acknowledge) and **MTTR** (mean time to resolve) for the last 30 days.

The problem it solves: during an outage, teams lose track of who owns what, what has been tried, and how long things take. Incident Desk keeps one place for that. Its rules stop impossible moves, like resolving with no explanation or two people acknowledging the same incident at once.

![Dashboard](docs/screenshots/dashboard.jpg)

## Features

- **Report incidents** with title, description, severity (SEV1–SEV4) and affected service.
- **Strict lifecycle**: `triggered → acknowledged → investigating → mitigated → resolved`, plus shortcuts and reopen (see the diagram below). The server decides which moves are valid; the UI only shows those buttons.
- **Acknowledge = take ownership**: acknowledging assigns the incident to you.
- **Resolve needs a summary**: what was wrong and what fixed it.
- **Reopen needs a reason**: it clears the resolution but keeps the original acknowledge time.
- **Safe under concurrency**: if two people act on the same incident at once, one wins and the other gets a clear `409` instead of a silent overwrite.
- **Audit timeline** of every status change, assignment, field edit and note, with who did it and when.
- **Assign / reassign** and change severity from the detail page.
- **Dashboard**: open incidents (any age) by severity, MTTA and MTTR over the last 30 days, and the incident list filtered by Open / Resolved / All.
- **"Acting as" picker** to choose which (seeded) person is making changes.

## Tech stack

| Layer | Choice |
| --- | --- |
| Frontend | React 19, Vite 8, plain CSS, a tiny hash router |
| Backend | Node.js 22+, Express 5 (CommonJS) |
| Database | MongoDB with Mongoose 9 |
| Validation | zod 4 (request bodies and query strings) |
| Tests | Jest 30, Supertest, mongodb-memory-server |

All dependency versions are pinned exactly.

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI["React screens<br/>Dashboard · New · Detail"]
    API["lib/api.js<br/>fetch + X-User-Id"]
  end
  subgraph "Express server"
    MW["Middleware<br/>json · actor · zod validate"]
    R["Routes<br/>incidents · metrics · users/services"]
    D["Domain (pure)<br/>lifecycle.js · metrics.js"]
    E["Error handler<br/>error envelope"]
  end
  DB[("MongoDB<br/>users · services · incidents")]

  UI --> API -->|/api via Vite proxy| MW --> R
  R -->|plan the change| D
  R -->|findOneAndUpdate| DB
  R -. thrown errors .-> E
```

The key design choice is that **the rules live in pure functions**. `server/src/domain/lifecycle.js` takes the current incident and a requested change. It returns what to set, unset and append to the timeline, or throws. It never touches the database or the clock, so it is unit-tested directly. Every save bumps the incident's `version`. A transition that sends an out-of-date `version` is rejected with 409 `CONFLICT` *before* the lifecycle rules run, so a stale page hears "it changed, reload" rather than "invalid move". The route then saves the plan in **one atomic update** that only matches if nothing changed since it was loaded:

```js
Incident.findOneAndUpdate({ _id, status: plan.from, version }, { $set, $unset, $push: { timeline }, $inc: { version: 1 } })
// null → someone changed it first → 409 CONFLICT, database untouched
```

### Lifecycle

```mermaid
stateDiagram-v2
  [*] --> triggered
  triggered --> acknowledged: acknowledge (self-assigns)
  triggered --> resolved: resolve (summary required)
  acknowledged --> investigating
  acknowledged --> resolved
  investigating --> mitigated
  investigating --> resolved
  mitigated --> resolved
  mitigated --> investigating: mitigation did not hold
  resolved --> investigating: reopen (note required)
```

| Move | Side effects |
| --- | --- |
| → acknowledged | sets `acknowledgedAt`; assigns the actor |
| → mitigated | sets `mitigatedAt` |
| → resolved | sets `resolvedAt` and `resolutionSummary` (required) |
| resolved → investigating (reopen) | note required; clears `resolvedAt` and `resolutionSummary`; **keeps** `acknowledgedAt` |

### Metrics

Over incidents **created in the last 30 days**:

- **MTTA** = mean(`acknowledgedAt − createdAt`) over incidents that were acknowledged
- **MTTR** = mean(`resolvedAt − createdAt`) over incidents that are resolved
- Each is `null` (shown as "—") when there is nothing to average.

**Open counts** include every unresolved incident, whatever its age.

### Data model

- **User** `{ name, email (unique) }`, seeded only
- **Service** `{ name (unique) }`, seeded only
- **Incident** `{ title, description, severity, status, service, assignee, reporter, acknowledgedAt, mitigatedAt, resolvedAt, resolutionSummary, timeline[], createdAt, updatedAt }`
  - `timeline[]` entries: `{ type: created | status_changed | assigned | updated | note, from, to, message, actor, at }`

### Project layout

```
server/
  src/
    app.js              Express app (no listen, so tests can import it)
    server.js           connects to MongoDB, then listens
    domain/             lifecycle.js, metrics.js (pure, unit-tested)
    models/             User, Service, Incident (Mongoose)
    schemas/            zod request schemas
    middleware/         actor header, validation, error handler
    routes/             incidents, metrics, users/services
    lib/errors.js       AppError + helpers
  scripts/seed.js       demo data, built by replaying real transitions
  tests/unit/           lifecycle + metrics
  tests/integration/    API tests against in-memory MongoDB
client/
  src/
    pages/              Dashboard, NewIncident, IncidentDetail
    components/         ActingAsPicker, Timeline, Badges, ErrorBanner
    lib/                api.js, AppData context, router, formatting
```

## API

All write requests need an `X-User-Id` header naming a seeded user (see Limitations).

| Method | Path | Body | Notes |
| --- | --- | --- | --- |
| GET | `/api/health` | | liveness |
| GET | `/api/users`, `/api/services` | | picker data |
| GET | `/api/incidents?status=open\|<status>` | | newest first, max 200, no timeline |
| POST | `/api/incidents` | `{ title, description?, severity, serviceId }` | 201, status `triggered` |
| GET | `/api/incidents/:id` | | includes `timeline` and `allowedTransitions` |
| PATCH | `/api/incidents/:id` | `{ severity?, assigneeId? }` | strict: unknown keys (e.g. `status`) are rejected |
| POST | `/api/incidents/:id/transitions` | `{ to, note?, resolutionSummary?, version? }` | the only way to change status; `version` is the one you loaded (stale → 409 `CONFLICT`) |
| POST | `/api/incidents/:id/notes` | `{ message }` | 201 |
| GET | `/api/metrics` | | `{ windowDays, created, acknowledged, resolved, mttaMs, mttrMs, open: { total, bySeverity } }` |

Errors always look like `{ "error": { "code", "message", "details?" } }`:

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | bad body/query, missing summary/reopen note, unknown service/assignee, malformed JSON |
| 413 | `VALIDATION_ERROR` | request body over 100 kB |
| 400 | `INVALID_ID` | malformed `:id` |
| 401 | `UNAUTHORIZED` | write without a valid `X-User-Id` |
| 404 | `NOT_FOUND` | incident or route does not exist |
| 409 | `INVALID_TRANSITION` | move not allowed from the current status |
| 409 | `CONFLICT` | the incident changed since you loaded it (stale `version`, or a save landed between load and write); reload and retry |
| 500 | `INTERNAL_ERROR` | anything unexpected (logged on the server) |

## Setup

Prerequisites: **Node.js 22.12+** (see `.nvmrc`) and **MongoDB** running locally (Community Server, default port 27017) or a MongoDB Atlas connection string.

```bash
git clone https://github.com/AdityaThakur193/Frigga_Assignment.git
cd Frigga_Assignment
npm run setup                               # installs root, server and client packages
cp server/.env.example server/.env          # edit MONGODB_URI if not using local MongoDB
npm run seed                                # wipes and loads demo users, services, incidents
```

`server/.env`:

```
API_PORT=4000
MONGODB_URI=mongodb://127.0.0.1:27017/incident-desk
```

## Running

```bash
npm run dev     # API on http://localhost:4000, app on http://localhost:5173
```

Open http://localhost:5173, pick a person in **Acting as** (top right), and try:

1. **Report incident**: fill in the form, and you land on the detail page.
2. **Acknowledge**: the incident is assigned to you and the timeline records both events.
3. **Start investigating → Mark mitigated → Resolve**: Resolve asks for a summary.
4. **Reopen** with a reason; the dashboard's MTTR drops it until it is resolved again.

## Testing

```bash
npm test
```

Runs **35 tests** (Jest runs with `--experimental-vm-modules`; see Known issues). The integration tests do not use your MongoDB: mongodb-memory-server starts a throwaway one. **The first run downloads a MongoDB binary (a few hundred MB) and can take several minutes**; later runs take about 5 seconds.

- **Unit (18)**, `server/tests/unit/`: the full transition table, every side effect (self-assign, timestamps, reopen clearing), summary/note rules, MTTA/MTTR means, null cases, the 30-day boundary, open counts.
- **Integration (17)**, `server/tests/integration/`: real HTTP against an in-memory MongoDB, covering:
  - the 401 rules for `X-User-Id`
  - create, then read back
  - validation details
  - `INVALID_ID` vs `404`
  - acknowledge self-assigns
  - an invalid transition returns 409 **and the stored document is unchanged**
  - two simultaneous acknowledges: exactly one wins
  - the resolve summary rule
  - reopen keeps `acknowledgedAt` and removes `resolvedAt`
  - strict PATCH
  - assignment and note timeline entries
  - metrics with back-dated data
  - a body over 100 kB gets 413, not 500
  - the 404 envelope for unknown routes

Manually tested in the browser: the full lifecycle, the stale-page 409 (the page reloads and explains), notes, reassignment, and the "API not running" message.

![Incident detail](docs/screenshots/incident-detail.jpg)

Acting on a page that is out of date (someone else acknowledged first) gives a 409. The page reloads and says so:

![Stale page conflict](docs/screenshots/conflict-409.jpg)

## Known limitations

1. **`X-User-Id` is attribution, not authentication.** Anyone can send any seeded user's id, so the app trusts the client about who is acting. A real deployment needs login (sessions or JWT) and per-team authorization. The header exists only so the audit timeline can record who made each change.
2. Users and services can only be created by the seed script (`npm run seed`), and the seed **wipes** the database.
3. No pagination or search: the list returns the newest 200 incidents.
4. The metrics window is fixed at 30 days and computed in application code (fine for hundreds of incidents; a MongoDB aggregation would scale better).
5. Only status transitions are protected against concurrent edits. Two people editing title/assignee at the same moment is last-write-wins (each change is still in the timeline).
6. `mitigatedAt` records the most recent mitigation; earlier ones are only in the timeline.
7. No real-time updates: other people's changes appear on reload (or automatically after a 409).
8. Timeline entries for assignment and service changes store ids; the UI maps them to names using the current users/services list.

## Known issues

- **Jest needs `--experimental-vm-modules`.** MongoDB driver 7 loads Node's `os` module with a dynamic `import()`. Jest's sandbox rejects that unless the flag is set, and the driver then sends an empty handshake that MongoDB refuses ("Missing required sub-document 'driver'"). `npm test` sets the flag.
- The server reads `API_PORT`, not `PORT`, because tools that set `PORT` for the frontend (as some dev launchers do) would otherwise move the API onto Vite's port.

## Demo

Video (about 2 min): _link to be added_

## AI tools and Code0

_To be completed by Adi: the 3–5 specific tasks where Code0 (frigga.code0) was used, each with what Code0 did, what was verified by hand, and the outcome. Also say honestly which other AI tools were used and for what._

| # | Task | How Code0 helped | What I verified myself | Outcome |
| --- | --- | --- | --- | --- |
| 1 | | | | |
| 2 | | | | |
| 3 | | | | |
