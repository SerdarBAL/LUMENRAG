# AI Usage Log

A record of how AI was used to build this project: what it did, what I decided, where it
was wrong, and how those errors were caught.

**Tool:** Claude Code (Claude Opus 5), used as a pair programmer throughout.
**Working mode:** I have production RAG experience in Python (Qdrant, BGE embeddings,
FastAPI, hybrid BM25 + dense retrieval) but no TypeScript experience. So I directed the
architecture from what I know works, and used AI to translate those decisions into
idiomatic TypeScript and to write the implementation. Every stage was explained back to me
in plain language before it was written, because I have to be able to defend this code in
an interview.

This log is updated as each stage lands.

---

## What I decided

These were my calls, not the model's. In several cases I overrode its first suggestion.

| Decision                                                          | Reasoning                                                                                                                                                  |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Qdrant as the vector store**                                    | I have run it in production before and know its payload filtering and hybrid capabilities. Familiarity matters in a two-day build.                         |
| **Hybrid BM25 + dense retrieval with RRF fusion**                 | From experience, dense-only retrieval fails on exact identifiers and on corpora full of structurally similar documents. This corpus has both problems.     |
| **Postgres alongside Qdrant, rather than one store**              | Users, ingestion history and analytics are relational. Forcing them into a vector store would have been worse for the dashboard requirements.              |
| **Write BM25 by hand instead of pulling a library**               | It is about 60 lines and it is the one ranking function I want to be able to explain line by line in the interview. A library would have been a black box. |
| **Two-day plan front-loaded on retrieval**                        | The case states retrieval quality matters more than answer eloquence, so stages 3 and 4 get the most time and the UI is deliberately later.                |
| **The evaluation harness stays in scope even if time runs short** | It converts "I chose hybrid search" from a claim into a measured number. I would cut deployment or MCP-over-OIDC before cutting this.                      |

### Where I overrode the AI's first proposal

- It initially suggested a hosted embedding API. My Groq key only covers generation, and I
  did not want a second paid dependency or a required key just to run ingestion. I asked it
  to size an embedding model against my actual hardware (4 GB VRAM laptop) and the actual
  corpus (~100 KB, ~300 chunks). The answer was that no GPU is needed at all, and the model
  now runs in-process on CPU. That also satisfies the case's "entire project in TypeScript"
  requirement more honestly than a Python sidecar would have.

### Where it changed my mind

I expected to reuse the fixed-size chunking I have used on larger corpora. After the
assistant read the corpus and pointed out that these documents are 500–1000 bytes — already
smaller than a typical chunk — I agreed to structure-aware splitting that leaves small
documents whole instead. Proposing it was the AI's; accepting the reasoning was mine.

---

## What AI did

- Translated my Python-shaped architecture into the TypeScript equivalents (FastAPI →
  Fastify, Pydantic → Zod, SQLAlchemy/Alembic → Prisma) and explained each mapping.
- Analysed the corpus before any code was written, and identified three deliberate traps
  in it (a deprecated SDK document competing with its replacement, ~90 near-identical
  delivery reports, and questions the corpus cannot answer). The design targets these
  three specifically. This analysis was genuinely useful and shaped the schema.
- Wrote the monorepo scaffolding, the Prisma schema, and the implementation code.
- Wrote the documentation, including this file.

---

## Where AI got it wrong, and how it was caught

Every one of these was caught by a build, a linter or a database rejecting the work — not
by reading the code and spotting it. That is the point worth making: the verification
steps are what make AI-assisted work trustworthy, so every stage ends with
`typecheck`, `lint`, `build`, and an actual run against real infrastructure.

### 1. `.js` import extensions broke the Next.js build

**What happened.** Imports inside `packages/shared` were written as `from "./auth.js"`.
That is correct when Node executes compiled output, but our workspace packages ship raw
TypeScript that the consumer compiles. Next's bundler does not map `.js` back to `.ts`.

**Symptom.** `Module not found: Can't resolve './auth.js'` during `pnpm build`.

**Fix.** Extensionless imports, which is what `moduleResolution: "Bundler"` expects.

**Caught by.** The build failing. Typecheck alone passed, which is the interesting part —
TypeScript was satisfied while the bundler was not.

### 2. `prisma migrate dev` hung indefinitely

**What happened.** The AI reached for the command a developer normally types. It is
interactive — it can prompt about resetting data — and hung forever in a non-interactive
shell, leaving a half-created `_prisma_migrations` table behind.

**Fix.** For scripted use, generate SQL with `prisma migrate diff` and apply it with
`prisma migrate deploy`, which is non-interactive. `migrate dev` remains correct when a
human runs it in a real terminal.

**Caught by.** The command never returning, then inspecting the database directly with
`psql` to see what state it had actually left behind.

### 3. A byte-order mark corrupted the migration SQL

**What happened.** The generated SQL was written to disk with PowerShell's
`Out-File -Encoding utf8`, which prepends a BOM. Postgres does not tolerate one.

**Symptom.** `ERROR: syntax error at or near "﻿"` — an error pointing at an invisible
character.

**Fix.** Strip the BOM and normalise line endings when writing the file.

**Caught by.** Postgres rejecting the migration.

### 4. Terminal output was written into a `.sql` file

**What happened.** The SQL generation command was captured with `2>&1`, which merges error
output into standard output. Prisma prints an upgrade notice to stderr, so a decorative
"a new version is available" banner ended up embedded in the middle of the migration file.

**Symptom.** `syntax error at or near "node"` — Postgres trying to execute a terminal
banner as SQL.

**Fix.** Capture stdout only.

**Caught by.** Postgres again. Worth noting that the file _looked_ fine at a glance; the
contamination was hundreds of lines in.

### 5. A false negative in the API smoke test

**What happened.** The health check reported the API unreachable. The API was in fact
healthy and had logged that it was listening.

**Cause.** On Windows, `localhost` resolves to IPv6 `::1`, and the server binds `0.0.0.0`,
which is IPv4 only. `Invoke-WebRequest` does not fall back between the two.

**Fix.** Test against `127.0.0.1`.

**Why it is in this log.** This is the failure mode I find most worth flagging: the tool
reported a problem that did not exist. Had it been trusted, the next step would have been
"fixing" a server that was working correctly.

### 6. A Qdrant method that no longer exists

**What happened.** The vector search was written against `client.search(...)`, which is the
API I remember and which the assistant produced from memory. Recent Qdrant clients replaced
it with a unified `query` method covering search, hybrid and multi-stage queries.

**Symptom.** `error TS2339: Property 'search' does not exist on type 'QdrantClient'`.

**Fix.** Rather than guess a second time, we read the installed client's type definitions in
`node_modules` and wrote the call against the real signature.

**Caught by.** Typecheck. This is the general shape of the problem with AI and fast-moving
libraries: the code is plausible and would have been correct a few versions ago.

### 7. A dependency range that silently outran the server

**What happened.** The Qdrant client was declared as `^1.15.0`, which resolved to 1.19.0,
while docker-compose runs Qdrant 1.15.1. The client warned that the versions are
incompatible.

**Fix.** Pinned to `~1.15.0` so the client tracks the server version we actually run.

**Caught by.** A warning printed during the first ingestion run — easy to scroll past, which
is precisely why the run output is read rather than skimmed.

### 8. A relative path that meant different things in different packages

**What happened.** `CORPUS_PATH="./corpus"` was resolved against the current working
directory. The ingestion CLI runs inside `packages/core`, so it looked for
`packages/core/corpus` and failed.

**Fix.** A helper that walks up the tree to find `pnpm-workspace.yaml` and anchors relative
paths to the repository root, so one setting behaves identically no matter which package a
command is launched from.

**Caught by.** Running the ingestion for the first time.

### 9. Commit message formatting

**What happened.** The AI-suggested commit body was pasted without a blank line between
the subject and the body, so Git treated all six lines as one subject.

**Fix.** Blank line after the subject line, then the body.

**Caught by.** Noticing that `git log --oneline` printed the entire message on one line.

---

## Honest assessment

The AI was strongest at things with a fast, objective feedback loop: schema design, config
plumbing, translating a known architecture into unfamiliar syntax, and explaining _why_ a
TypeScript idiom exists. It was weakest at anything involving the local environment —
Windows path and encoding behaviour, interactive CLI tools, IPv4 versus IPv6 — where it
confidently produced commands that were subtly wrong and, in one case, confidently reported
a failure that had not occurred.

The practical conclusion is that the value came from keeping the verification loop tight.
Nothing was considered finished until it built, linted, typechecked and ran against real
Postgres and Qdrant containers. Four of the six errors above were surfaced by that loop
within seconds of being introduced.
