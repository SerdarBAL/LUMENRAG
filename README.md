# Lumen RAG

Retrieval-augmented search over a corpus of internal company documents, with grounded and
cited answers. Three surfaces — a chat page, an admin dashboard, and an MCP server — share
one retrieval engine.

The rule the whole system is built around: **when the corpus does not answer a question, say
so.** No invented citations.

```
                      ┌─ dense search (Qdrant) ──┐
question ─ embed ─────┤                          ├─ RRF fusion ─ rerank ─ confidence gate ─┬─ answer + citations
                      └─ BM25 (in-process) ──────┘                                         └─ "not covered"
```

|               |                                                                                               |
| ------------- | --------------------------------------------------------------------------------------------- |
| **Stack**     | TypeScript everywhere — Next.js 15, Fastify, Prisma/Postgres, Qdrant, Transformers.js, Groq   |
| **Retrieval** | hybrid dense + BM25, reciprocal rank fusion, cross-encoder reranking                          |
| **Measured**  | hit@5 **100%**, MRR **0.927**, refusal **5/5** with 0 false refusals ([details](#evaluation)) |

---

## Running it

**Prerequisites:** Node 22+, pnpm 11+, Docker.

```bash
pnpm install                      # installs everything
cp .env.example .env              # then add your GROQ_API_KEY

pnpm infra:up                     # Postgres + Qdrant in Docker
pnpm db:migrate                   # apply the schema
pnpm db:seed                      # create the two demo accounts
pnpm ingest                       # index the corpus (~90s the first time)

pnpm dev                          # http://localhost:3000
```

A Groq key is free at [console.groq.com/keys](https://console.groq.com/keys) and is needed
only to generate answers — ingestion, search and the evaluation harness all run without one.
The embedding and reranking models run locally and download ~130 MB on first use.

Use `localhost` rather than `127.0.0.1` in the browser: the session cookie is set by the API
on port 4000 and read by the web app on port 3000, which works because cookies are scoped to
a host name and ignore the port.

> **Run it locally rather than in Codespaces or a similar remote workspace.** Those give
> each forwarded port its own hostname — `…-3000.app.github.dev` and `…-4000.app.github.dev`
> — and a cookie set on one hostname is never sent to the other, so sign-in appears to
> succeed and then bounces straight back to the login page. Two ports on one host is the
> arrangement this depends on. Putting both behind a single origin (proxying `/api` through
> Next, or serving them from one domain) is the fix if it ever needs to run split-host, and
> is what the deployment notes below assume.

### Demo credentials

Created by `pnpm db:seed`, which is safe to re-run — it upserts, so it resets these two
accounts rather than failing on a duplicate.

| Account           | Password    | Role  | Sees               |
| ----------------- | ----------- | ----- | ------------------ |
| `admin@lumen.dev` | `admin1234` | ADMIN | chat and dashboard |
| `user@lumen.dev`  | `user1234`  | USER  | chat only          |

### The two servers

`pnpm dev` starts both. To run them separately — useful when you want the API's logs on
their own:

```bash
pnpm --filter @lumen/api dev      # backend  → http://localhost:4000
pnpm --filter @lumen/web dev      # frontend → http://localhost:3000
```

For a production build:

```bash
pnpm build
pnpm --filter @lumen/api start    # backend
pnpm --filter @lumen/web start    # frontend
```

The MCP server is not part of either command; it is spawned by its client (see
[MCP server](#mcp-server)).

### External services

Two run locally in Docker via `docker-compose.yml`, started by `pnpm infra:up`:

| Service     | Port | What it holds                                                     |
| ----------- | ---- | ----------------------------------------------------------------- |
| Postgres 17 | 5432 | users, document catalogue, chunk text, ingestion runs, query logs |
| Qdrant 1.15 | 6333 | the embeddings; dashboard at http://localhost:6333/dashboard      |

**Groq** is the only external API, and only for generating answers. The embedding and
reranking models run inside the Node process, so no other account or key is needed.

### Environment variables

`.env.example` is the complete list with comments; copy it to `.env`. Only `GROQ_API_KEY`
and `JWT_SECRET` have no working default.

| Variable                                          | Default                   | Purpose                                               |
| ------------------------------------------------- | ------------------------- | ----------------------------------------------------- |
| `DATABASE_URL`                                    | local Docker Postgres     | Prisma connection string                              |
| `QDRANT_URL` / `QDRANT_COLLECTION`                | local Docker Qdrant       | vector store                                          |
| `GROQ_API_KEY`                                    | **none — set this**       | answer generation                                     |
| `GROQ_MODEL`                                      | `llama-3.3-70b-versatile` | generation model                                      |
| `EMBEDDING_MODEL` / `RERANKER_MODEL`              | BGE + MiniLM              | run in-process via Transformers.js                    |
| `MODEL_CACHE_DIR`                                 | `./.cache/models`         | where the ~130 MB of weights land                     |
| `RETRIEVAL_MIN_SCORE`                             | `0.12`                    | below this the system refuses instead of answering    |
| `CORPUS_PATH`                                     | `./corpus`                | which folder to index                                 |
| `JWT_SECRET`                                      | **none — set this**       | signs sessions; the API and the web app must share it |
| `API_PORT` / `WEB_ORIGIN` / `NEXT_PUBLIC_API_URL` | 4000 / 3000               | ports and CORS origin                                 |

### Indexing a different corpus

Ingestion takes any folder of markdown files. Point it somewhere else with a flag or a
variable — nothing else changes:

```bash
pnpm ingest --path ./some/other/corpus
CORPUS_PATH=./some/other/corpus pnpm ingest
pnpm ingest --force                        # re-embed everything, ignoring content hashes
```

Documents are re-embedded only when their SHA-256 changes, so re-running against an
unchanged corpus takes about 250 ms. Files that disappeared are removed from both stores.

---

## What to try

The corpus is small but adversarial, and the interesting behaviour is at its edges.

**Ask something it cannot answer** — "what is the vacation policy?" The system refuses in
about 600 ms without ever calling the LLM, and cites nothing. A model that is not called
cannot invent a source.

**Ask about the SDK** — "how do I initialize the current Lumen SDK, and what happened to
`lumen.track`?" Two documents compete: `sdk-notes-v2.md` is deprecated and `sdk-notes-v3.md`
replaces it. The answer comes from v3 and says explicitly that v2 is retired.

**Ask about one client among ninety near-identical reports** — "what did QA find for Bubble
Bakery in May 2025?" The delivery reports share their headings and most of their sentences;
telling them apart is the hardest retrieval problem in this corpus.

**Follow a citation.** Clicking `[2]` in an answer expands, highlights and scrolls to the
passage it came from, with your own search terms marked inside it.

**Open the dashboard** as the admin account: index health, every ingestion run with its
timings, and the query log — including which questions were refused.

---

## Features

**Required**

- Monorepo with pnpm workspaces and Turborepo; every wire type inferred from a shared Zod schema
- Ingestion pipeline: structure-aware chunking, local embeddings, Qdrant + Postgres, every run recorded
- Semantic search and RAG with citations back to source documents, and an explicit refusal when the corpus does not cover the question
- Chat page with streaming answers and the passages each claim rests on
- Admin dashboard: index health, document catalogue, ingestion history, query analytics, re-index on demand
- MCP server exposing the same retrieval engine as two callable tools
- Authentication with role-based authorization enforced in the middleware, in each page, and again in the API
- Responsive from 360 px; light and dark themes

**Bonus work**

- **Hybrid retrieval** — dense embeddings fused with a hand-written BM25 index via reciprocal rank fusion
- **Cross-encoder reranking** — measured to take hit@5 from 93.8% to 100%
- **Incremental re-indexing** — documents are re-embedded only when their SHA-256 changes; new, changed and deleted files are all detected, so a re-index of an unchanged corpus costs ~250 ms instead of ~90 s. Triggered manually or from the dashboard; there is no watcher process
- **Evaluation harness** — 21 questions, retrieval and refusal metrics, and an ablation across all three retrieval strategies
- **Streaming answers** over server-sent events, with sources delivered before the first token
- **Result highlighting** — query terms marked inside each retrieved passage, and citations that expand to the passage they came from
- **Confidence gate** — a calibrated threshold below which the system refuses without calling the LLM at all

Not attempted: MCP over OIDC, live deployment, user-management CRUD.

---

## API

All routes are JSON, validated with the shared Zod schemas, and every failure returns the
same envelope: `{ "error": { "code", "message", "details?" } }`. Authentication is a
`lumen_session` httpOnly cookie issued by `/api/auth/login`.

| Route                   | Access | Notes                                                                              |
| ----------------------- | ------ | ---------------------------------------------------------------------------------- |
| `POST /api/auth/login`  | public | 8 attempts/minute; identical response and timing for an unknown email              |
| `POST /api/auth/logout` | public | clears the cookie                                                                  |
| `GET /api/auth/me`      | user   | the signed-in user                                                                 |
| `POST /api/search`      | user   | retrieval only, no LLM call; 30/minute                                             |
| `POST /api/chat`        | user   | SSE stream, or JSON with `Accept: application/json`; 20/minute                     |
| `GET /api/documents`    | admin  | corpus catalogue; `docType`, `indexState`, `search`, `limit`, `offset`             |
| `POST /api/ingest`      | admin  | runs inline; `{ "force": true }` re-embeds everything; 409 if a run is in progress |
| `GET /api/stats`        | admin  | everything the dashboard overview needs, in one request                            |

```bash
# Sign in and keep the session cookie
curl -c cookies.txt -X POST http://localhost:4000/api/auth/login \
  -H 'content-type: application/json' \
  -d '{"email":"admin@lumen.dev","password":"admin1234"}'
# → {"user":{"id":"…","email":"admin@lumen.dev","name":"Ada Admin","role":"ADMIN",…}}

# Retrieval only — no model call
curl -b cookies.txt -X POST http://localhost:4000/api/search \
  -H 'content-type: application/json' \
  -d '{"query":"maximum file size for an AppLovin playable","limit":3}'
# → {"query":"…","passages":[{"sourcePath":"network-specs-applovin.md","score":1.0,…}],
#    "covered":true,"topScore":1.0,"latencyMs":1225}

# A grounded answer in one response
curl -b cookies.txt -X POST http://localhost:4000/api/chat \
  -H 'content-type: application/json' -H 'accept: application/json' \
  -d '{"question":"How do I initialize the current Lumen SDK?"}'
# → {"answer":"…LumenSDK.init(config)… [1]","answered":true,
#    "citations":[{"index":1,"sourcePath":"sdk-notes-v3.md",…}],…}

# The same question as a stream: sources first, then tokens, then citations
curl -N -b cookies.txt -X POST http://localhost:4000/api/chat \
  -H 'content-type: application/json' \
  -d '{"question":"Which languages must every playable ship with?"}'
# → data: {"type":"sources","passages":[…],"covered":true}
#   data: {"type":"token","text":"Every"}
#   data: {"type":"done","answered":true,"citations":[…],"latencyMs":1145}

# Admin: re-index, and read the dashboard numbers
curl -b cookies.txt -X POST http://localhost:4000/api/ingest \
  -H 'content-type: application/json' -d '{"force":false}'
curl -b cookies.txt http://localhost:4000/api/stats
```

A regular user calling an admin route gets `403 FORBIDDEN`; an anonymous caller gets
`401 UNAUTHORIZED`. Both are enforced in the API itself, not only in the UI.

---

## Evaluation

`pnpm eval` scores 21 questions: the 5 supplied with the case, 11 written in the same style,
and 5 the corpus cannot answer.

| strategy        | hit@5    | hit@1     | MRR       | median latency |
| --------------- | -------- | --------- | --------- | -------------- |
| dense only      | 87.5%    | 56.3%     | 0.693     | 94 ms          |
| dense + BM25    | 93.8%    | 81.3%     | 0.859     | 80 ms          |
| **+ reranking** | **100%** | **87.5%** | **0.927** | 610 ms         |

The confidence gate refuses 5 of 5 unanswerable questions with **0 false refusals**. With
`--answers`, all 16 answerable questions are answered, none without a citation.

The ablation is the point of the harness. **BM25 barely changes hit@5 but moves hit@1 from
56% to 81%** — fusion does not find more documents, it puts the right one first, which is
what matters when the model reads the top of the context. **Reranking is what closes hit@5
to 100%**, and it costs 80 ms → 610 ms. That is the trade, as a number rather than a belief.

```bash
pnpm eval                 # retrieval, refusal and the ablation
pnpm eval --answers       # also generates answers and checks their citations
pnpm retrieve "..."       # run one query and see why each passage came back
```

---

## MCP server

Two tools over stdio: `search_documents` (passages, scores, source paths) and
`answer_question` (grounded prose with citations). Both import the same retrieval engine as
the web app, so an MCP client and the chat page cannot disagree about what the corpus says.

It is not part of `pnpm dev` — a stdio server is spawned by its client rather than run as a
standing service. Add it to your Claude Desktop or Claude Code MCP config instead:

```json
{
  "mcpServers": {
    "lumen-rag": {
      "command": "pnpm",
      "args": ["--filter", "@lumen/mcp", "start"],
      "cwd": "/absolute/path/to/Playable_Factory"
    }
  }
}
```

---

## How it is put together

```
apps/
  web/      Next.js 15 — chat, dashboard, login
  api/      Fastify — auth, search, RAG, ingestion, stats
  mcp/      MCP server
packages/
  core/     chunking, embedding, BM25, fusion, reranking, RAG orchestration
  shared/   Zod schemas; every wire type is inferred from them
  db/       Prisma schema, migrations, seed
corpus/     the documents that get indexed
eval/       the evaluation harness and its question set
```

Two rules hold the design together:

- **`packages/core` is the only implementation of retrieval.** The API, the MCP server and
  the ingestion CLI all import it. A second copy of "search the corpus" is how a web UI and
  an MCP client start giving different answers to the same question.
- **`packages/shared` is the only definition of a wire shape.** Types are inferred from Zod
  schemas, so a changed response is a compile error on both sides of the boundary rather
  than a runtime surprise.

### Decisions worth defending

**Hybrid retrieval, not just vectors.** The corpus holds ~90 delivery reports with
near-identical structure and vocabulary. Dense search alone smears a question about one
client across five others, and it is weak on exact identifiers like `lumen.track`. BM25
covers precisely those cases. The measured hit@1 gap above is that argument in numbers.

**BM25 written by hand.** About sixty lines in `packages/core`, no dependency, and every
ranking decision explainable line by line. At a few hundred chunks that is the right trade
against a library built for millions.

**Embeddings run inside Node.** Groq only generates text. Rather than take a second paid
dependency, the embedding model runs in-process via Transformers.js — CPU only, no key,
~110 MB cached once. That keeps the whole project TypeScript, as the case requires, and lets
a reviewer ingest the corpus with no credentials at all.

**Deprecation is detected at ingest time, not query time.** `sdk-notes-v2.md` announces its
own retirement in prose. Detecting that once during ingestion and storing it as `status` and
`supersededBy` is far more reliable than hoping the LLM notices while answering.

**The refusal never reaches the model.** When nothing clears the confidence threshold, the
API returns a fixed sentence and no citations without calling Groq. Asking a model to phrase
its own refusal invites it to soften the refusal into a guess.

**Chunks are small and rarely split.** These documents are 500–1000 bytes — most are already
smaller than a conventional chunk — so the chunker splits on `##` headings, merges anything
under ~200 characters, and leaves small documents whole.

---

## Technology stack

| Layer          | Choice                                           | Why                                                                              |
| -------------- | ------------------------------------------------ | -------------------------------------------------------------------------------- |
| Monorepo       | pnpm workspaces + Turborepo                      | Workspace catalogs pin one version per dependency; turbo orders and caches tasks |
| Frontend       | Next.js 15 (App Router), React 19, Tailwind v4   | Server components let route protection happen before a page renders              |
| Backend        | Fastify 5 + Zod                                  | Fast, strong TypeScript story, and schemas double as types                       |
| Database       | Postgres 17 + Prisma                             | Users, document catalogue, chunk text, ingestion runs, query logs                |
| Vector store   | Qdrant 1.15                                      | Payload filtering inside the search, not after it                                |
| Embeddings     | `bge-base-en-v1.5` via Transformers.js           | Runs in-process on CPU; no second API key                                        |
| Keyword search | BM25, hand-written in `packages/core`            | ~60 lines, explainable line by line                                              |
| Reranking      | `ms-marco-MiniLM-L-6-v2` cross-encoder           | Reads query and passage together, applied to the top 20                          |
| Generation     | Groq `llama-3.3-70b-versatile`                   | Low latency, streams well                                                        |
| Auth           | `jose` JWT + `@node-rs/argon2`, httpOnly cookies | One secret verified by both Fastify and Next middleware                          |
| MCP            | `@modelcontextprotocol/sdk` over stdio           | The official SDK                                                                 |
| Tooling        | TypeScript 5.9 strict, ESLint 9, Prettier, `tsx` | `noUnusedLocals`, `noUnusedParameters`, `noImplicitOverride`                     |

---

## Deployment

Not deployed — the bonus was skipped in favour of retrieval quality and the evaluation
harness. How it would go:

**The two servers.** Both are containerised the same way: `node:22-slim`, `pnpm install
--frozen-lockfile`, and the app started with `tsx` rather than a bundle. The API is
stateless, so it scales horizontally behind any load balancer; Next runs as a standard
Node server, not a static export, because every protected page is server-rendered on demand.

**The stores.** Managed Postgres (Neon, Supabase, RDS) and Qdrant Cloud. `pnpm db:migrate`
runs as a release step; it uses `migrate deploy` and is already non-interactive.

**The models.** The embedding and reranking weights are ~130 MB and download on first use.
In a container that means either baking them into the image at build time or mounting a
persistent volume at `MODEL_CACHE_DIR` — otherwise every cold start pays the download, and
every replica pays it separately. This is the one piece of the deployment that needs real
thought, and it is the argument for switching `EMBEDDING_PROVIDER` to a hosted embedding
service if this ever ran at scale. Both models sit behind interfaces for exactly that reason.

**Ingestion.** Currently an inline request. In production it would move to a job — a
scheduled container running `pnpm ingest`, or a queue consumer — so that a slow rebuild
cannot hold an HTTP connection open.

**Configuration.** Every variable in `.env.example` supplied as a secret. `JWT_SECRET` must
be identical for the API and the web app, `WEB_ORIGIN` must be the real origin for CORS, and
`NODE_ENV=production` turns on the `Secure` flag for the session cookie.

**The one thing that has to be got right.** The session cookie is host-scoped, so the API
and the web app must be reachable under one hostname — either behind a single origin with
`/api` proxied to the backend, or on two subdomains of a shared parent with the cookie
domain widened to match. Deploying them to two unrelated hostnames looks fine until the
first sign-in, which succeeds and then loops back to the login page. It is the same
constraint that makes this a local-first setup rather than a Codespaces one.

---

## The rest of the documentation

| File                           | What is in it                                                                            |
| ------------------------------ | ---------------------------------------------------------------------------------------- |
| [`CLAUDE.md`](./CLAUDE.md)     | Engineering context: how each part works, and the environment gotchas found the hard way |
| [`AI_USAGE.md`](./AI_USAGE.md) | How AI was used, what it got wrong, and how each error was caught                        |
| [`prd.md`](./prd.md)           | The plan this was built against                                                          |

---

## Commands

```bash
pnpm dev              # run everything
pnpm build            # build all apps
pnpm typecheck        # tsc --noEmit across the workspace
pnpm test             # unit tests for the retrieval engine's pure functions
pnpm lint             # eslint across the workspace
pnpm ingest           # index the corpus (--force to re-embed everything)
pnpm eval             # measure retrieval and refusal
pnpm infra:reset      # destroy the volumes and start clean
```
