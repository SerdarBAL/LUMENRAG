# CLAUDE.md — working context for this repository

Engineering notes for anyone (human or AI assistant) picking this repository up mid-flight.
The product design lives in [`prd.md`](./prd.md); this file covers how the code is
organised, how to run it, and the decisions and gotchas that are not obvious from reading
the source.

---

## 1. What this is

A TypeScript monorepo that indexes a corpus of internal markdown documents into a vector
store and answers natural-language questions about them with grounded, cited answers.
Three surfaces share one retrieval engine: a chat page, an admin dashboard, and an MCP
server.

Built as a two-day case study. Timebox is the main design constraint: **a focused system
that works end to end beats an ambitious one that half-works**, and that is the tiebreaker
for every scope decision.

---

## 2. Repository layout

```
apps/
  web/      Next.js 15 (App Router) — chat page, dashboard, login
  api/      Fastify — auth, search, RAG, ingestion, stats
  mcp/      MCP server exposing search as a tool
packages/
  core/     chunking, embedding, BM25, fusion, reranking, RAG orchestration
  shared/   Zod schemas + inferred TypeScript types (the cross-boundary contract)
  db/       Prisma schema, migrations, shared client, seed
corpus/     the document corpus that gets indexed
eval/       evaluation harness (stage 10)
```

Two structural rules hold the design together:

- **`packages/core` is the only implementation of retrieval.** The API, the MCP server and
  the ingestion CLI all import from it. There must never be a second copy of "search the
  corpus", or the web UI and an MCP client will silently disagree.
- **`packages/shared` is the only definition of a wire shape.** Types are inferred from Zod
  schemas, so validation and types come from one declaration. A changed response shape is a
  compile error on both sides of the boundary rather than a runtime surprise.

### Internal packages ship raw TypeScript

Workspace packages point `main`/`types` at `./src/index.ts` rather than a build output.
Consumers compile them: Next via `transpilePackages`, the API via tsx/tsup. This removes
the "build the library before you can run the app" step.

The consequence to remember: **imports inside workspace packages must not use `.js`
extensions.** `moduleResolution` is `Bundler`, so write `from "./auth"`, not
`from "./auth.js"`. The `.js` form is correct only when Node executes compiled output, and
it breaks the Next build here.

### The API surface

Every route validates its input with a schema from `@lumen/shared` and fails with the
shared `ApiError` envelope. Authorization is re-checked server-side on every admin route —
the dashboard hiding a link is a courtesy, not a security boundary.

| Route                   | Who    | Notes                                                                 |
| ----------------------- | ------ | --------------------------------------------------------------------- |
| `POST /api/auth/login`  | public | 8 attempts/minute; identical response and timing for an unknown email |
| `POST /api/auth/logout` | public | clears the cookie                                                     |
| `GET  /api/auth/me`     | user   | who is signed in                                                      |
| `POST /api/search`      | user   | retrieval only, no LLM call; 30/minute                                |
| `POST /api/chat`        | user   | SSE stream, or JSON with `Accept: application/json`; 20/minute        |
| `GET  /api/documents`   | admin  | corpus catalogue, filterable                                          |
| `POST /api/ingest`      | admin  | runs inline; 409 if a run is already in progress                      |
| `GET  /api/stats`       | admin  | everything the dashboard overview needs, in one request               |

The chat stream emits `sources` first (retrieval has already finished), then `token`
events, then `done` with the citations. Errors after the stream opens travel in-band as an
`error` event, because the 200 status line has long since been sent.

### The chat page

Each turn owns its own passages and citations, so scrolling back to an earlier answer still
shows the evidence it was built from. A single shared sources panel would make history
unverifiable the moment a second question is asked, which would defeat the point of citing
anything.

The one interaction worth the effort is the link between a claim and its source: hovering
or clicking `[2]` lights, expands and scrolls to source 2, and hovering a source card lights
its markers in the answer. Everything else on the page stays deliberately quiet.

- **Sources are collapsed to four lines by default.** Five full passages beside a
  three-paragraph answer buries the answer they exist to support.
- **Uncited passages are dimmed, not hidden.** What retrieval considered and rejected is
  worth seeing.
- **The refusal is styled as information, not as an error.** Nothing went wrong when the
  corpus does not cover a question.
- **No markdown library.** The model emits paragraphs, short lists and inline code; those
  four cases are rendered directly as React elements, so no answer built from retrieved
  text ever passes through `dangerouslySetInnerHTML`.
- **No multi-turn memory.** Each question is answered from the corpus alone. Resolving
  "what about the other one?" from conversation history would produce a claim grounded in
  chat rather than in a document.

### The MCP server

Two tools over stdio, both thin wrappers around `packages/core`: `search_documents`
(passages, scores, source paths) and `answer_question` (grounded prose with citations). A
client that has its own capable model usually wants the first.

- **stdout belongs to the protocol.** A stray `console.log` anywhere in the process
  corrupts the JSON-RPC stream and the client disconnects on a parse error. This is the
  reason the whole codebase logs with `console.warn`/`console.error`, which Node sends to
  stderr — including "Loading embedding model…" on the first search.
- **It loads `.env` itself** from `apps/mcp/src/env.ts`, walking up from `import.meta.dirname`
  rather than the working directory, because an MCP client spawns the command from wherever
  it likes.
- **The refusal tells the calling model what to do**: state that the corpus does not cover
  it, do not answer from general knowledge, do not cite anything. An empty result would
  otherwise invite the client model to fill the gap from memory, which is the exact failure
  this project exists to prevent.

It is deliberately absent from `pnpm dev`. A stdio server is spawned per client rather than
run as a standing service, and under Turborepo it only sat there holding a database
connection. Connect from Claude Desktop or Claude Code with:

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

### What the evaluation measures

`eval/questions.json` holds 21 questions: the 5 supplied with the case, 11 written in the
same style, and 5 the corpus cannot answer. `pnpm eval` scores retrieval with
`includeBelowThreshold`, so the ranked list is measured in full, and scores the confidence
gate separately — mixing them would let a change that refuses more often look like a change
that retrieves better.

| strategy | hit@5 | hit@1 | MRR   | median latency |
| -------- | ----- | ----- | ----- | -------------- |
| dense    | 87.5% | 56.3% | 0.693 | 94 ms          |
| hybrid   | 93.8% | 81.3% | 0.859 | 80 ms          |
| reranked | 100%  | 87.5% | 0.927 | 610 ms         |

Refusal is 5/5 with 0 false refusals on all three. With `--answers`: 16/16 answered, none
without a citation, and the deprecation caveat present where required.

The ablation is the point. **BM25 barely changes hit@5 but moves hit@1 from 56% to 81%** —
fusion does not find more documents, it puts the right one first, which is what matters when
the model reads the top of the context. **Reranking is what closes hit@5 to 100%**, and it
costs 80 ms → 610 ms. That is the trade being made, stated as a number rather than a belief.

Delivery-report questions name a client and a period deliberately. Every QA finding in those
reports is boilerplate shared by twenty to forty others — "Cta contrast fell below 4.5:1"
appears in thirty-two files — so a question about the finding alone has dozens of correct
answers and measures nothing. The first draft of the set contained exactly that mistake, and
the harness reported a failure that turned out to be the question's fault, not the system's.

### How auth fits together

The API signs a JWT with `jose` and stores it in an httpOnly cookie. Next verifies that
same token with the same secret in `middleware.ts`, so route protection is decided on the
server before a protected page renders — no flash of content, and no round trip to the API
to ask who is signed in. The cookie is set by the API on port 4000 and read by Next on port
3000, which works because cookies are scoped to a host and ignore the port.

There are three layers, and each one assumes the others might be missing:

1. **Middleware** redirects: no session → `/login?next=…`; non-admin on `/dashboard` →
   `/chat?denied=dashboard`; signed-in user on `/login` → their home page.
2. **The page itself** calls `requireSession()` or `requireAdmin()`. Protection that lives
   only in a matcher pattern is one careless edit away from being gone.
3. **The API** re-checks the role on every admin route, because anyone can call it directly
   without ever loading the web app. This is the only layer that is actually a security
   boundary; the other two are user experience.

A forged token fails at every one of them: the signature is verified, never merely decoded.

---

## 3. Commands

```bash
pnpm install            # install everything; runs prisma generate via postinstall
pnpm infra:up           # start Postgres + Qdrant in Docker
pnpm db:migrate         # apply migrations (non-interactive)
pnpm db:seed            # create the two demo accounts
pnpm ingest             # index the corpus (add --force to re-embed everything)
pnpm retrieve "..."     # run one query through the retrieval pipeline and show why
pnpm eval               # measure retrieval, refusal and the ablation (add --answers, --json)
pnpm dev                # run all apps
pnpm build              # build all apps
pnpm typecheck          # tsc --noEmit everywhere
pnpm test               # unit tests (BM25, chunker, fusion, citation parsing)
pnpm lint               # eslint everywhere
pnpm format             # prettier --write
pnpm infra:reset        # destroy volumes and start clean
```

Demo accounts created by the seed:

| Email             | Password    | Role  |
| ----------------- | ----------- | ----- |
| `admin@lumen.dev` | `admin1234` | ADMIN |
| `user@lumen.dev`  | `user1234`  | USER  |

---

## 4. Stack, and why

| Layer          | Choice                                            | Why                                                                      |
| -------------- | ------------------------------------------------- | ------------------------------------------------------------------------ |
| Monorepo       | pnpm workspaces + Turborepo                       | Workspace catalogs centralise versions; turbo orders and caches tasks    |
| Frontend       | Next.js 15 + Tailwind v4                          | Required by the case; App Router allows server-side route protection     |
| Backend        | Fastify + Zod                                     | Fast, strong TypeScript story, schemas double as types                   |
| Relational DB  | Postgres + Prisma                                 | Users, document catalogue, chunk text, ingestion runs, query logs        |
| Vector store   | Qdrant                                            | Payload filtering and named vectors; already familiar from prior work    |
| Embeddings     | `bge-base-en-v1.5` in-process via Transformers.js | Groq has no embedding endpoint; local keeps the project 100% TypeScript  |
| Keyword search | BM25 written by hand in `packages/core`           | ~60 lines, no black box, explainable line by line; correct at this scale |
| Fusion         | Reciprocal Rank Fusion                            | Rank-based, so cosine and BM25 scores need no normalisation between them |
| Reranking      | MiniLM cross-encoder via Transformers.js          | Reads query and passage together; applied to the top ~20 only            |
| Generation     | Groq `llama-3.3-70b-versatile`                    | The available API key; low latency, streams well                         |
| Auth           | JWT (jose) + argon2id, httpOnly cookies           | Stateless, one secret verified by both Next middleware and Fastify       |

### Decisions worth defending out loud

**Why embeddings run inside Node.** Groq only generates text. Rather than take a second
paid API dependency, the embedding model runs in-process via Transformers.js: ~110 MB
downloaded once and cached, CPU only, no key. That keeps the whole project TypeScript (as
the case requires) and means a reviewer on a fresh machine can ingest with no credentials.
Both the embedder and reranker sit behind interfaces, so switching to Ollama with `bge-m3`
or a hosted API is one environment variable.

**Why hybrid retrieval, not just vectors.** The corpus contains ~90 delivery reports with
near-identical structure and vocabulary. Dense search alone smears a question about one
client across five others, and it is weak on exact identifiers like `lumen.track`. BM25
covers precisely those cases. Neither is sufficient alone.

**Why deprecation is handled at ingest time, not query time.** `sdk-notes-v2.md` is marked
deprecated and names its successor in prose. Detecting that once during ingestion and
storing it as `status` + `supersededBy` is far more reliable than hoping the LLM notices at
answer time. Retrieval demotes deprecated chunks; the prompt flags them if they still rank.

**Why chunks are small and rarely split.** Corpus documents are 500–1000 bytes — most are
already smaller than a conventional chunk. Splitting aggressively would destroy context, so
the chunker splits on `##` headings, merges anything under ~200 characters, and leaves small
documents whole.

**Why the refusal never reaches the model.** When retrieval clears nothing, `/api/chat`
returns a fixed sentence and no citations without calling Groq at all. Asking a model to
phrase its own refusal is an invitation for it to soften the refusal into a guess, and a
model that is not called cannot invent a source. That path costs ~450 ms instead of ~1.5 s,
which is a pleasant side effect rather than the point.

**Why the confidence gate drops weak passages instead of passing them along.** The
cross-encoder's score is squashed to 0–1, which makes it comparable across queries and
therefore usable as a threshold (`RETRIEVAL_MIN_SCORE`, default 0.12). Below it, retrieval
returns no passages at all and the caller refuses — the LLM is never asked to improvise
over context that does not answer the question. Passages that score 0.003 are noise; handing
them to the model is how invented citations happen. The evaluation harness passes
`includeBelowThreshold` to see the full ranked list without disabling the gate.

**Why the reranker sees the provenance prefix too.** The chunker prefixes title, client and
period before embedding, which is what keeps ninety near-identical delivery reports apart in
vector space. The cross-encoder needs exactly the same thing: a delivery report chunk reads
"QA findings and fixes / - Cta contrast fell below 4.5:1…" and never names its client in the
body, because the client lives in the filename. Fed only that text, the reranker scored
every Bubble Bakery question at ~0.001 and the confidence gate refused it — while dense
search and BM25 had both ranked the right document first. Prefixing at the rerank stage
moved those queries from 0.001 to 0.99.

**Why chunk text lives in Postgres as well as Qdrant.** BM25 needs to read every chunk's
words to build its index. Scanning is what a relational database is for; Qdrant is for
similarity search.

---

## 5. Conventions

- **TypeScript is strict**, plus `noUnusedLocals`, `noUnusedParameters`,
  `noImplicitOverride`. Do not loosen `tsconfig.base.json` to make an error go away.
- **Validate at the edges.** Anything crossing a boundary — HTTP body, environment
  variable, external API response — is parsed with a Zod schema from `@lumen/shared`.
- **Environment variables are validated once at startup** and the process exits with a
  readable message if one is wrong. Never reach into `process.env` deep inside logic.
- **Errors use the shared `ApiError` envelope**, so the frontend has one error shape.
- **Comments explain why, not what.** The reader can see what the code does.
- Prettier at 100 columns, LF endings enforced by `.gitattributes`.
- Conventional Commit prefixes (`feat:`, `fix:`, `chore:`, `docs:`), subject under ~70
  characters, blank line, then a body explaining the reasoning.

---

## 6. Environment gotchas discovered the hard way

Recorded so they are not rediscovered. Fuller detail in [`AI_USAGE.md`](./AI_USAGE.md).

- **`prisma migrate dev` blocks in a non-interactive shell.** It waits on a prompt that
  never comes. In scripts use `prisma migrate diff` to produce the SQL and
  `prisma migrate deploy` to apply it. Interactively, `migrate dev` is fine.
- **PowerShell's `Out-File -Encoding utf8` writes a BOM.** Postgres rejects it with
  `syntax error at or near "﻿"`. Generate SQL through a BOM-free path.
- **Never `2>&1` when capturing a file.** Prisma writes upgrade notices to stderr; merging
  streams embedded that banner in the middle of a `.sql` file.
- **`localhost` resolves to IPv6 `::1` on Windows.** The API binds `0.0.0.0` (IPv4), so
  `Invoke-WebRequest http://localhost:4000` fails while the server is healthy. Test against
  `127.0.0.1`.
- **pnpm 11 blocks install scripts by default.** Approved packages are listed under
  `allowBuilds` in `pnpm-workspace.yaml` with a comment explaining each.
- **Relative paths must be anchored to the repository root.** Use
  `resolveFromWorkspaceRoot` from `packages/core/src/paths.ts`; a bare `./corpus` resolves
  against whichever package the command was launched from.
- **The Qdrant client version must track the server in docker-compose.** It is pinned with
  `~` for that reason; a caret range drifted to a client that refused to talk to the server.
- **Qdrant's client uses `query`, not `search`.** The older method is gone. When an API
  looks unfamiliar, read the type definitions in `node_modules` rather than guessing.
- **Cookies ignore ports, so use `localhost` everywhere.** The session cookie is set by the
  API on port 4000 and read by Next on port 3000, which works because cookies are scoped to
  a host, not a host and port. Mixing `127.0.0.1` for one server and `localhost` for the
  other makes them two different hosts, and the session silently disappears.
- **The Next dev server does not read the repository-root `.env`.** It only looks inside
  `apps/web`. All three apps therefore start through `dotenv -e ../../.env`, so one file
  configures the whole system.
- **`pnpm search` is a built-in pnpm command.** A workspace script by that name is shadowed
  and never runs — pnpm queries the npm registry instead. The retrieval CLI is therefore
  called `retrieve`.
- **Generated files must be excluded from lint.** `next-env.d.ts` and
  `packages/db/generated/` are ignored by ESLint and Prettier.
- The repository lives inside a OneDrive folder. If file watching or installs behave
  strangely, sync is the first suspect.

---

## 7. Progress

| #   | Stage                                       | State |
| --- | ------------------------------------------- | ----- |
| 1   | Monorepo scaffold                           | done  |
| 2   | Shared contracts + database                 | done  |
| 3   | Ingestion pipeline                          | done  |
| 4   | Retrieval: BM25, dense, fusion, reranking   | done  |
| 5   | RAG + API routes                            | done  |
| 6   | Auth end to end                             | done  |
| 7   | Chat page                                   | done  |
| 8   | Dashboard                                   | done  |
| 9   | MCP server                                  | done  |
| 10  | Evaluation harness                          | done  |
| 11  | README, AI usage log, polish                | done  |
| 12  | Stretch: MCP over OIDC, watcher, deployment | todo  |

Keep this table current — it is the fastest way to see where the work stands.
