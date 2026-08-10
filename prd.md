# PRD — Lumen RAG (Playable Factory AI SE Case Study)

**Author:** Serdar Bal
**Timebox:** 2 days
**Repo:** https://github.com/SerdarBAL/Playable_Factory (private)

---

## 1. What we are building

A TypeScript monorepo that indexes a corpus of internal company documents into a vector
store and answers natural-language questions about them with grounded, cited answers.

Three surfaces, one retrieval engine:

| Surface        | Who                  | What it does                                                                     |
| -------------- | -------------------- | -------------------------------------------------------------------------------- |
| **Chat page**  | any signed-in user   | Ask a question, see the answer with citations and the passages it came from      |
| **Dashboard**  | admin only           | Documents and their index status, ingestion runs, index health, search analytics |
| **MCP server** | external MCP clients | The same search, exposed as a callable tool                                      |

The rule that shapes everything: **when the corpus does not contain the answer, say so.**
No invented citations.

---

## 2. The corpus (what we are actually indexing)

142 markdown files, ~100 KB total. Each file is 100–1000 bytes. Fictional company "Lumen"
that builds playable ads.

```
corpus/
  *.md                  13 reference docs (SDK notes, build pipeline, network specs, guides)
  changelogs/            6 build changelogs (lumen-build-3.8 … 4.3)
  client-briefs/        10 client briefs (one per game)
  delivery-reports/     ~90 per-client, per-month delivery reports
  guides/                3 process guides
  meeting-notes/        ~10 production syncs and incident notes
  postmortems/           postmortem documents
```

### The three traps in this dataset

The corpus is small but adversarial by design. Retrieval quality is scored, so the system
is designed around these three specific failure modes.

**Trap 1 — stale vs. current documents.**
`sdk-notes-v2.md` opens with `# Lumen SDK v2 (DEPRECATED)` and `Status: deprecated since
January 2026 … See "Lumen SDK v3"`. `sdk-notes-v3.md` is current. Naive vector search
returns both (they are near-identical semantically) and the model quotes the dead API.
Sample question #2 tests this explicitly.

**Trap 2 — ~90 near-identical delivery reports.**
Same headings, same vocabulary ("QA findings", "CTA contrast", "Korean line breaks",
"fail-to-retry conversion"). Pure dense retrieval smears a question about one client across
five others.

**Trap 3 — out-of-corpus questions.**
`sample_questions.md` requires testing a question the corpus cannot answer (e.g. salaries,
vacation policy). Correct behaviour is an honest refusal with no citation.

---

## 3. Technology decisions

| Layer          | Choice                                                     | Rationale                                                                           |
| -------------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Monorepo       | pnpm workspaces + Turborepo                                | Native workspace support, cached task graph, minimal config                         |
| Frontend       | Next.js 15 (App Router) + Tailwind CSS                     | Required by the case; App Router gives server-side route protection                 |
| Backend        | Fastify + Zod                                              | Fast, first-class TypeScript, schema validation that also generates types           |
| Relational DB  | PostgreSQL + Prisma                                        | Users, documents, chunks, ingestion runs, query logs                                |
| Vector store   | Qdrant (Docker)                                            | Named vectors, payload filtering, strong filter+search performance                  |
| Embeddings     | `bge-base-en-v1.5` via Transformers.js, in-process         | 768-dim, ~110 MB quantized, CPU-only, no API key, keeps the project 100% TypeScript |
| Keyword search | BM25 implemented in `packages/core` (~60 LOC)              | No black box; fully explainable. In-memory is correct at this corpus size           |
| Fusion         | Reciprocal Rank Fusion (RRF)                               | Rank-based, needs no score normalization between two very different scoring systems |
| Reranking      | `ms-marco-MiniLM-L-6-v2` cross-encoder via Transformers.js | ~23 MB, CPU, applied to top-20 only                                                 |
| Generation     | Groq `llama-3.3-70b-versatile`, streaming                  | Available API key; very low latency                                                 |
| Auth           | JWT (jose) + argon2, httpOnly cookies                      | Shared secret verified by both Next.js middleware and Fastify                       |
| MCP            | `@modelcontextprotocol/sdk` (TypeScript)                   | Official SDK                                                                        |

### Why the embedding model runs in-process

Groq provides generation only — no embedding endpoint. The alternatives were a second
paid API, or a local model. Local wins here:

- The case requires TypeScript for the entire project; running inference in Node keeps
  even the model layer in TypeScript, with no Python sidecar.
- A reviewer on a fresh machine needs no embedding API key. `pnpm ingest` just works.
- The corpus is ~300 chunks. Embedding it takes seconds on CPU; a GPU is irrelevant at
  this scale.

Both the embedding model and the reranker sit behind interfaces (`EmbeddingProvider`,
`Reranker`) so swapping to Ollama + `bge-m3` or a hosted API is one environment variable.

---

## 4. Repository structure

```
apps/
  web/          Next.js 15 — chat page, dashboard, login
  api/          Fastify — auth, search, RAG, ingestion, stats
  mcp/          MCP server exposing the search tool
packages/
  core/         chunking, embedding, BM25, fusion, reranking, RAG orchestration
  shared/       Zod schemas + inferred TypeScript types (the contract)
  db/           Prisma schema, client, seed script
corpus/         the provided dataset
eval/           evaluation harness + question set
docker-compose.yml
```

`packages/core` is the point of the architecture: the API, the MCP server, and the CLI
ingester all import the **same** retrieval function. One implementation, three surfaces.

`packages/shared` holds Zod schemas; TypeScript types are inferred from them, so the
frontend and backend cannot drift apart — a change to a response shape is a compile error
on both sides.

---

## 5. Ingestion pipeline

**Repeatable and observable** — every run is recorded in Postgres.

### Chunking strategy

The documents are 500–1000 bytes, i.e. most are already smaller than a conventional chunk.
Aggressive splitting would destroy context, so:

1. Split on markdown `##` headers (structure-aware).
2. Merge any section under ~200 characters into its neighbour.
3. Never split a document already under the target size — index it whole.
4. Result: ~1–3 chunks per document, each a complete thought.

### Context prefixing (the fix for Trap 2)

Before embedding, each chunk is prefixed with its provenance:

```
# Delivery Report: Bubble Bakery | 2025-05 | type: delivery-report | client: bubble-bakery

<chunk text>
```

The embedding therefore encodes _which_ client and _which_ month, instead of generic QA
vocabulary shared by 90 sibling documents.

### Metadata extraction

Derived at ingest time and stored on every chunk in both Postgres and the Qdrant payload:

- `docType` — from the folder (`delivery-report`, `client-brief`, `changelog`,
  `meeting-note`, `postmortem`, `guide`, `reference`)
- `client`, `period` — parsed from filenames like `2025-05-bubble-bakery.md`
- `status` — `current` | `deprecated`, detected from document text
  (`DEPRECATED`, `Status: deprecated`, `superseded by`)
- `supersededBy` — the replacement document, when the text names one (the fix for Trap 1)
- `contentHash` — SHA-256 of the file contents

### Incremental re-indexing (bonus: self-updating pipeline)

Ingestion compares each file's `contentHash` against what is stored:

- **new file** → chunk, embed, upsert
- **changed hash** → delete old chunks from Qdrant + Postgres, re-embed
- **unchanged** → skip (no embedding cost)
- **missing file** → delete its chunks, mark the document removed

Runs are recorded as an `IngestionRun` row: started/finished timestamps, files added,
updated, skipped, deleted, chunk count, status, and error message on failure. This is what
the dashboard renders. An optional file watcher (chokidar) triggers re-ingestion on change.

---

## 6. Retrieval pipeline

```
question
  ├─ dense search  (Qdrant, top 20)      → meaning, weak on exact identifiers
  └─ BM25 search   (in-memory, top 20)   → exact identifiers, blind to meaning
        ↓
   RRF fusion  →  ~30 unique candidates
        ↓
   status penalty (deprecated chunks demoted)
        ↓
   cross-encoder rerank  →  top 5
        ↓
   confidence gate  →  below threshold? return "not covered", skip the LLM
        ↓
   Groq llama-3.3-70b, streaming, grounded prompt
        ↓
   answer + citations
```

**Why hybrid:** dense search finds "how do I start the SDK" ≈ "initialization". BM25 finds
the literal token `lumen.track`. Neither alone handles both, and this corpus needs both.

**Why RRF rather than weighted score blending:** cosine similarity and BM25 scores live on
incomparable scales. RRF uses only rank position, so no normalization or tuning is needed.

**Why rerank only the top 20:** a cross-encoder reads the question and the passage together
and is far more accurate than comparing two independent vectors, but costs a model pass per
candidate. Twenty is affordable; the whole corpus is not.

**Why the confidence gate:** the cheapest and most reliable defence against hallucination is
not calling the model at all. The grounded prompt is the second layer, not the only one.

---

## 7. Auth and authorization

Two roles: `USER` and `ADMIN`.

- Passwords hashed with argon2; JWT signed with `jose`, stored in an httpOnly cookie.
- Next.js middleware guards `/dashboard`; unauthenticated users are redirected to login.
- **Every** admin API route independently re-checks the role server-side. Hiding a UI link
  is not authorization — the API is the security boundary.
- Rate limiting on search and login endpoints.
- Seeded demo accounts (documented in the README) for both roles.

Route protection matrix:

| Route                                | USER   | ADMIN  |
| ------------------------------------ | ------ | ------ |
| `POST /api/auth/login`               | public | public |
| `POST /api/search`, `POST /api/chat` | ✅     | ✅     |
| `GET /api/documents`                 | ❌     | ✅     |
| `POST /api/ingest`                   | ❌     | ✅     |
| `GET /api/stats`                     | ❌     | ✅     |
| `GET/POST /api/users` (bonus)        | ❌     | ✅     |

---

## 8. MCP server

Exposes the same retrieval engine as a tool over stdio (and optionally HTTP).

**Tool: `search_documents`**

- Input: `query: string`, `limit?: number` (default 5), `docType?: string`
- Output: passages with `documentTitle`, `sourcePath`, `score`, `text`, `status`

**Tool: `answer_question`**

- Input: `question: string`
- Output: grounded answer plus citations

README documents connecting from Claude Desktop / Claude Code with a copy-pasteable config
block.

_Stretch (significant bonus):_ OIDC-protected HTTP transport, so only authenticated clients
can call the tool. Decided at the end of Day 2 based on remaining time.

---

## 9. Frontend

Tailwind CSS, responsive from 360 px upward. Mobile-first; the dashboard collapses to
stacked cards on small screens.

**Chat page** — message thread, streaming answer, numbered inline citations that expand to
the retrieved passage with the matching text highlighted, retrieved-passages panel with
scores, empty/loading/error states.

**Dashboard** — stat tiles (documents, chunks, last ingestion, average query latency),
document table with type / status / chunk count / last indexed, "Re-index now" button with
live run progress, ingestion run history, recent queries with latency and whether the
question was answered or refused.

Shared UI primitives in `apps/web/components/ui` so buttons, cards, tables, and badges are
defined once.

---

## 10. Evaluation (bonus)

`eval/questions.json` — the 5 provided sample questions, 10 more in the same style, and 5
deliberately unanswerable ones.

`pnpm eval` reports:

- **hit rate @5** — was the expected source document retrieved?
- **MRR** — how highly was it ranked?
- **refusal accuracy** — did the system correctly refuse the unanswerable questions?
- an ablation: dense only vs. dense+BM25 vs. dense+BM25+rerank

This turns "we chose hybrid search" from a claim into a measured result, and gives concrete
numbers to discuss in the interview.

---

## 11. Two-day plan

Each stage ends in a commit with a meaningful message.

### Day 1

| #   | Stage                 | Output                                                                                     |
| --- | --------------------- | ------------------------------------------------------------------------------------------ |
| 1   | Monorepo scaffold     | pnpm workspaces, Turborepo, TS config, ESLint/Prettier, docker-compose (Postgres + Qdrant) |
| 2   | Shared contracts + DB | Zod schemas, Prisma schema, migration, seed with demo users                                |
| 3   | Ingestion             | Chunker, metadata extraction, embedding provider, Qdrant upsert, incremental hashing, CLI  |
| 4   | Retrieval             | BM25, dense search, RRF, reranker, confidence gate                                         |
| 5   | RAG + API             | Grounded prompt, Groq streaming, Fastify routes, auth middleware, error handling           |

### Day 2

| #   | Stage           | Output                                                         |
| --- | --------------- | -------------------------------------------------------------- |
| 6   | Auth end-to-end | Login page, JWT cookies, Next.js middleware, role guards       |
| 7   | Chat page       | Streaming UI, citations, passage panel, responsive             |
| 8   | Dashboard       | Stats, document table, ingestion trigger + history, query log  |
| 9   | MCP server      | `search_documents` + `answer_question`, connection docs        |
| 10  | Eval harness    | Question set, metrics, ablation, results table                 |
| 11  | Docs + polish   | README, AI_USAGE.md, `.env.example`, error states, mobile pass |
| 12  | Stretch         | MCP OIDC, file watcher, or deployment — whichever time allows  |

---

## 12. Scope boundaries

**In:** the eight must-haves, plus hybrid search, reranking, incremental re-indexing,
streaming, result highlighting, and the evaluation harness.

**Out unless time allows:** live deployment, MCP over OIDC, admin user-management CRUD,
multi-turn conversation memory.

A focused system that works end-to-end beats an ambitious one that half-works — the case
document says this explicitly, and it is the tiebreaker for every scope decision here.
