# AI Usage Log

**Tool:** Claude Code (Claude Opus 5), used as a pair programmer throughout.

I should be upfront about the split of work, because it is unusual and I would rather
state it than have it inferred from the commit history.

I did not hand-write the code in this repository. TypeScript is something I am still
building depth in, which I said when I applied, and in two days the honest move was to
lean on what I do know: the architecture. So I decided what gets built and why, and then
checked that what came back was actually that.

What I do know is RAG in Python: Qdrant, BGE embeddings, FastAPI, hybrid BM25 + dense
retrieval, in production. The design here is that same system. The TypeScript is a
translation of it, and I asked for each mapping to be explained back to me in plain
language before it was written, because I have to defend this code in an interview.

---

## What I decided

These were my calls.

| Decision | Why |
| --- | --- |
| **Qdrant as the vector store** | I have run it in production. I know its payload filtering and hybrid behaviour, and familiarity is worth a lot in a two-day build. |
| **Fastify + Zod** | Closest thing to the FastAPI + Pydantic pairing I already think in: schema-first validation, types derived from the schema rather than duplicated next to it. |
| **Hybrid BM25 + dense, fused with RRF** | Dense-only retrieval falls over on exact identifiers and on corpora full of near-identical documents. This corpus has both problems, so keyword matching is not optional here. |
| **BM25 written by hand rather than pulled from a library** | About 60 lines, and it is the one ranking function I want to be able to walk through line by line. I chose the k1 and b values myself rather than accepting defaults, given how short these documents are. |
| **Postgres alongside Qdrant** | Users, ingestion history and analytics are relational. Bending them into a vector store to avoid a second dependency would have made the dashboard worse. |
| **Retrieval first in the schedule** | The case says retrieval quality matters more than answer eloquence, so retrieval and RAG got the most hours and the UI came later. |
| **Keep the evaluation harness** | It turns "I chose hybrid search" from a claim into a number. Deployment and MCP-over-OIDC were the things I was willing to cut instead. |

### Where I overrode the first suggestion

**Embedding model.** The first proposal was a hosted embedding API. My Groq key only
covers generation, and I did not want a second paid dependency, or a required key just to
run ingestion. So I asked it to size a model against my actual hardware (4 GB VRAM laptop)
and the actual corpus (~100 KB, roughly 300 chunks). It turned out no GPU is needed at
all. The model now runs in-process on CPU, which also satisfies the "entire project in
TypeScript" requirement more honestly than a Python sidecar would have.

**Chunking.** It proposed fixed-size chunks. The documents here are 500–1000 bytes, which
is already smaller than a typical chunk, so fixed-size splitting would have cut them for
no reason. I pushed for structure-aware splitting that leaves small documents whole.

---

## What the AI did

- Translated the architecture into TypeScript equivalents (FastAPI → Fastify, Pydantic →
  Zod, SQLAlchemy/Alembic → Prisma) and explained each mapping.
- Read the corpus before any code existed and found three deliberate traps in it: a
  deprecated SDK document competing with its replacement, around 90 near-identical
  delivery reports, and questions the corpus simply cannot answer. This was the most
  useful thing it did unprompted, and the schema and retrieval design target those three
  specifically.
- Wrote the monorepo scaffolding, the Prisma schema, the implementation and the
  documentation, including this file.

The one place I slowed down and read every line myself was auth. Role checks are the thing
I least wanted to take on trust, so I went through the middleware and the route guards
by hand and tested the dashboard endpoints as a regular user before believing they were
protected.

---

## Where it got things wrong

Five of these six were caught by a build, a linter, or a database refusing the work. That
is the useful part. I was not going to spot them by reading, so every stage ends with
`typecheck`, `lint`, `build`, and a real run against actual Postgres and Qdrant
containers.

**1. `.js` import extensions broke the Next.js build.**
Imports in `packages/shared` were written as `from "./auth.js"`. Correct when Node runs
compiled output, wrong here, because our workspace packages ship raw TypeScript that the
consumer compiles and Next's bundler does not map `.js` back to `.ts`. Fixed with
extensionless imports, which is what `moduleResolution: "Bundler"` expects. Typecheck
passed the whole time. Only the build caught it.

**2. `prisma migrate dev` hung forever.**
It reached for the command a developer normally types. That one is interactive, it can
prompt about resetting data, and in a non-interactive shell it just sat there. I killed it
after a few minutes and went into `psql` to see what it had left behind: a half-created
`_prisma_migrations` table. For scripted use the answer is `prisma migrate diff` to
generate the SQL and `prisma migrate deploy` to apply it. `migrate dev` is still right
when a human runs it in a real terminal.

**3. A byte-order mark corrupted the migration SQL.**
The SQL was written with PowerShell's `Out-File -Encoding utf8`, which prepends a BOM.
Postgres will not take one. The error was `syntax error at or near "﻿"`, pointing at a
character you cannot see. Fixed by stripping the BOM and normalising line endings.

**4. Terminal output ended up inside a `.sql` file.**
The generation command was captured with `2>&1`. Prisma prints an upgrade notice to
stderr, so a "a new version is available" banner got embedded in the middle of the
migration. Postgres complained about `syntax error at or near "node"`. The file looked
fine when I opened it; the junk was a few hundred lines down. Capture stdout only.

**5. A smoke test reported a failure that had not happened.**
The health check said the API was unreachable. It was not, and it had logged that it was
listening. On Windows `localhost` resolves to IPv6 `::1`, the server binds `0.0.0.0`, and
`Invoke-WebRequest` does not fall back. Testing against `127.0.0.1` fixed it. This is the
one I find worth flagging: had I trusted the tool, the next hour would have gone into
fixing a server that was working.

**6. Commit message formatting.**
No blank line between subject and body, so Git treated all six lines as the subject. I
noticed because `git log --oneline` printed the whole thing on one line.

---

## Honest assessment

It was strongest where feedback is fast and objective: schema design, config plumbing,
translating an architecture I already knew into syntax I did not, and explaining why a
TypeScript idiom exists at all. It was weakest around my local environment. Windows
encoding, interactive CLI tools, IPv4 versus IPv6. In those places it produced commands
that were confidently wrong, and once told me something had failed when it had not.

Worth noting what is missing from that list: no retrieval or ranking bug made it far
enough to be caught, which I put down to the design being one I had already run in
production rather than to the model getting it right on its own. The evaluation harness is
what actually backs up the retrieval claims, not this file.

The conclusion I would draw is that the verification loop is doing the work. Nothing
counted as done until it built, linted, typechecked and ran against real infrastructure,
and that loop surfaced five of the six errors above within seconds of each being
introduced.
