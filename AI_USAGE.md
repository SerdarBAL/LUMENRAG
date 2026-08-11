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

---

## Stages 4 to 6: retrieval, the API, and auth

The second half of the build was where the interesting failures moved. The first half's
errors were environmental — encoding, paths, interactive CLIs. These were different: the
code compiled, ran, and produced plausible output, and several were only visible by reading
what the system actually returned. The numbering continues from above.

### 10. `pnpm search` was shadowed by pnpm's own command

**What happened.** The retrieval CLI was added as a workspace script named `search`, which
seemed obvious. `pnpm search` is a built-in pnpm command that queries the npm registry, and
a workspace script by that name is never reached.

**Symptom.** Running `pnpm search "How do I initialize the current Lumen SDK…"` returned
`ERR_PNPM_SEARCH_FAILED … The 'text' parameter must be between 2 and 64 characters`. pnpm
had sent my question to the npm registry as a package search.

**Fix.** Renamed the script to `retrieve`. Recorded in `CLAUDE.md` so it is not
rediscovered.

**Caught by.** Running the command. Nothing in a typecheck or lint would ever have found
this — the script itself was correct, it simply was not reachable by the name I gave it.

### 11. A 47-second measurement that measured the wrong thing

**What happened.** The first end-to-end retrieval run reported `rerank 46893ms`. Taken at
face value, reranking was unusable in a request and the design needed rethinking.

**Cause.** The timer was started immediately before `getReranker().rerank(...)`, and the
reranker loads its model lazily on first use — so the ~90 MB model download sat inside the
region being measured. The steady-state cost is 690 ms.

**Fix.** None in the code; the instrumentation is correct for what it claims to measure. I
re-ran it warm and now quote the warm number, and I say explicitly in the write-up that the
first run includes a one-time download.

**Why it is in this log.** The number was real, it was just an answer to a question I had
not asked. I nearly redesigned a stage around it. This is the same class of problem as the
IPv6 false negative in error 5 — the tooling reported something true and misleading at the
same time.

### 12. Retrieval returned passages it had already decided were irrelevant

**What happened.** For "Why are sound assets built in a separate pass?", the pipeline
returned five passages: the correct document at 0.998, a related guide at 0.255, and then
three scoring 0.003, 0.001 and 0.001. All five would have gone into the prompt as context.

**Why that is a bug and not a detail.** The confidence gate compared only the _top_ score
against the threshold. Once the top passage cleared it, everything below rode along. Feeding
a model four passages it will not use is how a citation to an unrelated document appears in
an otherwise correct answer — the exact failure the whole design is meant to prevent.

**Fix.** The threshold now filters every passage, not just the best one. Because the
evaluation harness needs the full ranked list to measure hit rate @5, an explicit
`includeBelowThreshold` option restores it for measurement without weakening the gate in
production.

**Caught by.** Reading the output of a query I ran to check something else. No compiler,
linter or test would have flagged this; the code did exactly what it said, and what it said
was wrong.

### 13. Three signature errors from libraries that had moved on

All three surfaced in a single `pnpm typecheck` while building the API, and all three are
the same underlying problem as the Qdrant `search` method in error 6: plausible code
written against an older version of a library.

- **A circular type constraint.** The compile-time check that the Zod enums in
  `packages/shared` still match the Prisma enums was written as
  `type AssertEqual<A extends B, B extends A> = true`, which TypeScript rejects outright
  (`TS2313: Type parameter 'A' has a circular constraint`). Rewritten as a conditional type
  that resolves to `never` on a mismatch, assigned to a real value so the mismatch is a
  compile error rather than an unused type nobody checks.
- **Fastify 5 types a thrown error as `unknown`.** The error handler read
  `error.statusCode` directly, which is Fastify 4 shape (`TS18046: 'error' is of type
'unknown'`). Replaced with a narrowing helper — correct anyway, since JavaScript permits
  throwing a string or a plain object.
- **Header types on a hijacked response.** Spreading `reply.getHeaders()` into
  `reply.raw.writeHead()` does not typecheck (`TS2322`). Replaced with an explicit
  `setHeader` loop, which is clearer about _why_ those headers are being copied at all.

**Caught by.** Typecheck, in one pass, before the server was ever started.

### 14. The API server never read its own `.env`

**What happened.** `apps/api` started with `tsx watch src/main.ts` and no environment
loading at all. It had worked for four stages purely because every variable it needed had a
default in the schema. Stage 5 added `JWT_SECRET`, which has no sensible default and must
not have one, so the server would have exited on boot with a validation error.

**Fix.** All three apps now start through `dotenv -e ../../.env`, matching the ingestion
CLI. Next has the same problem for a different reason — it only looks for `.env` inside
`apps/web`, not at the repository root.

**Caught by.** Asking where the process was supposed to get `JWT_SECRET` from, before
starting it. Had I started it first, the error message would have been clear — but this is
the one on this list that a reviewer running `pnpm dev` on a fresh clone would have hit
instead of me.

### 15. A new payload field that would have been silently missing

**What happened.** The answer prompt needs to say _what_ replaces a deprecated document,
not merely that one is deprecated, so `supersededBy` was added to the chunk payload. The
field was added to the type, the ingestion pipeline and the BM25 index — but roughly 350
vectors were already sitting in Qdrant without it.

**Why it matters.** Nothing would have failed. The payload would have deserialised with
`supersededBy: undefined`, the prompt would have quietly omitted the replacement document,
and the deprecated-SDK question would have produced a slightly worse answer for a reason
invisible in the code.

**Fix.** `pnpm ingest --force`, which rewrote all 142 documents and 351 vectors in 41
seconds. That also re-exercised the incremental pipeline end to end.

**Caught by.** Knowing that a schema change and a populated store are two different things.
Adding a field to a type is not the same as adding it to data already written.

### 16. Two redirect bugs that only a browser found

**What happened.** After the auth flow typechecked and passed a set of `curl` checks, I
drove it in a real browser. Two things were wrong:

- An admin signing in from a bare `/login` landed on `/chat`, while every other path in the
  app sends an admin to `/dashboard`. The redirect target was a fixed default instead of a
  function of the role.
- A signed-out visit to `/` took two redirect hops — `/` to `/chat` to `/login` — because
  the root page decided by role and the middleware then re-decided by session.

**Fix.** The login form picks the destination from the role that comes back in the response;
the middleware handles the signed-out root directly.

**Caught by.** Actually signing in as both accounts and watching where I ended up. Neither is
an error in any strict sense — both "worked" — and neither would ever fail a test I had
thought to write.

### 17. A hydration error that was not mine

**What happened.** The browser console showed a React hydration mismatch on the login form:
the client had `style={{caret-color: "transparent"}}` on both inputs, the server did not.

**Cause.** A browser extension in the test browser mutating the DOM before React loaded.
Nothing in the codebase sets `caret-color`; React's own message lists this as a possibility.

**Fix.** None. Verified by searching the source for the property rather than assuming
either way.

**Why it is in this log.** The instinct with a red console error is to fix it, and "fixing"
this one would have meant changing correct code to accommodate someone else's extension. It
is the third example in this document of a tool reporting a problem that did not exist.

### 18. A push to an SSH remote with no key behind it

**What happened.** I asked for the work to be pushed over SSH and gave the SSH remote URL.
The remote was switched, the push failed on host key verification, the host key was added
after checking its fingerprint against GitHub's published one — and then it failed again
with `Permission denied (publickey)`.

**Cause.** There was no SSH key on the machine at all. `~/.ssh` contained nothing.

**Fix.** Pushed over HTTPS, which already had working credentials, and restored `origin` to
the HTTPS URL so my own pushes keep working.

**Caught by.** The push failing twice. Worth noting the order: the assistant reconfigured the
remote first and discovered the missing key second. Checking whether a key existed would have
been one command and would have skipped both failures.

---

## Second honest assessment

The failure modes changed shape in the second half, and that is the part I would want to
talk through in an interview.

In stages 1 to 3 the errors were environmental and loud: a BOM, a hung command, a path that
meant two different things. Tooling caught nearly all of them within seconds, and the
lesson was simply to keep the loop tight.

In stages 4 to 6 the compiler kept catching the mechanical mistakes — error 13 is three
library-signature errors surfaced in one pass — but the mistakes that mattered were not
mechanical. Errors 11, 12, 16 and 17 have nothing in common with a failing build. In two of
them the code did precisely what it claimed and the claim was wrong; in two of them a tool
reported something true and misleading, or false outright. Every one was found by reading
output, running the query, or clicking through the flow as a user.

So the verification loop is necessary and it is not sufficient. `typecheck`, `lint` and
`build` tell me the code is well-formed. They cannot tell me the retrieval pipeline is
handing four irrelevant passages to the model, or that an admin lands on the wrong page.
For a system whose entire purpose is not stating things it cannot support, that gap is the
part worth being deliberate about — which is why the evaluation harness in stage 10 is
scope I would defend over almost anything else on the list.
