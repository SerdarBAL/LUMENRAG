import type { DocType } from "@lumen/db";

import { getConfig } from "../config";
import { getEmbeddingProvider } from "../embedding";
import { getReranker } from "../rerank";
import { searchVectors, type ChunkPayload } from "../vector/qdrant";
import { reciprocalRankFusion } from "./fusion";
import { searchKeywords } from "./keyword-index";

/**
 * The retrieval pipeline.
 *
 *   question
 *     ├─ dense search  (Qdrant)      meaning, weak on exact identifiers
 *     └─ BM25 search   (in memory)   exact identifiers, blind to meaning
 *           ↓  reciprocal rank fusion
 *           ↓  deprecation penalty
 *           ↓  cross-encoder rerank of the top candidates
 *           ↓  confidence gate
 *        passages, or an honest nothing
 *
 * This is the only implementation of "search the corpus" in the project. The API, the MCP
 * server and the evaluation harness all call this function, so a user in the chat page and
 * an MCP client asking the same question cannot get different answers.
 */

/** How many results each engine contributes before fusion. */
const DENSE_CANDIDATES = 20;
const KEYWORD_CANDIDATES = 20;

/**
 * How many fused candidates reach the cross-encoder.
 *
 * Reranking costs a model pass per candidate, so this is the accuracy/latency dial. Twenty
 * is affordable in a request; the whole corpus is not.
 */
const RERANK_CANDIDATES = 20;

const DEFAULT_LIMIT = 5;

/**
 * Multiplier applied to a deprecated chunk's score.
 *
 * Deliberately a demotion and not a filter. `sdk-notes-v2.md` is deprecated, but the
 * question "what happened to lumen.track?" is *answered* by the deprecated document — a
 * good answer explains that v2 is retired and points at v3. Dropping it would make that
 * question unanswerable; demoting it means the current document wins when both are
 * relevant, and the stale one still surfaces when it is the only thing that fits.
 */
const DEPRECATED_PENALTY = 0.6;

/**
 * Minimum dense cosine similarity for the gate when reranking is switched off.
 *
 * Only used by the ablation modes in the evaluation harness; the production path gates on
 * the rerank score, which is far better calibrated.
 */
const MIN_DENSE_SCORE = 0.55;

/**
 * How the candidates were produced. The two reduced modes exist so the evaluation harness
 * can measure what hybrid search and reranking are actually worth, rather than asserting it.
 */
export type RetrievalStrategy = "dense" | "hybrid" | "reranked";

export interface RetrievalOptions {
  query: string;
  /** Passages returned after reranking. */
  limit?: number;
  docType?: DocType;
  strategy?: RetrievalStrategy;
  /** Overrides RETRIEVAL_MIN_SCORE for this call. */
  minScore?: number;
  /**
   * Returns passages that scored below the threshold instead of dropping them.
   *
   * Off in production: a passage the reranker scored at 0.003 is noise, and feeding it to
   * the LLM as context invites a citation of a document that has nothing to do with the
   * question. The evaluation harness turns it on, because measuring hit rate @5 requires
   * seeing the whole ranked list rather than the part that survived the gate.
   */
  includeBelowThreshold?: boolean;
}

export interface RetrievedPassage extends ChunkPayload {
  /** Final score on the scale of whichever stage ranked last. */
  score: number;
  /** Position in each engine's list, or null if that engine did not return it. */
  denseRank: number | null;
  keywordRank: number | null;
  rerankScore: number | null;
}

export interface RetrievalResult {
  passages: RetrievedPassage[];
  /** Score of the best passage, or null when nothing was retrieved at all. */
  topScore: number | null;
  /**
   * Whether the best passage cleared the gate. False means the corpus does not cover the
   * question and the caller must refuse rather than ask the LLM to improvise.
   */
  confident: boolean;
  strategy: RetrievalStrategy;
  /** Unique passages considered after fusion, before reranking trimmed the list. */
  candidateCount: number;
  timings: {
    embedMs: number;
    denseMs: number;
    keywordMs: number;
    rerankMs: number;
    totalMs: number;
  };
}

interface Candidate {
  payload: ChunkPayload;
  denseRank: number | null;
  keywordRank: number | null;
  fusedScore: number;
}

export async function retrieve(options: RetrievalOptions): Promise<RetrievalResult> {
  const startedAt = Date.now();
  const strategy = options.strategy ?? "reranked";
  const limit = options.limit ?? DEFAULT_LIMIT;
  const query = options.query.trim();

  const timings = { embedMs: 0, denseMs: 0, keywordMs: 0, rerankMs: 0, totalMs: 0 };

  if (query.length === 0) {
    return {
      passages: [],
      topScore: null,
      confident: false,
      strategy,
      candidateCount: 0,
      timings,
    };
  }

  const embedStartedAt = Date.now();
  const queryVector = await getEmbeddingProvider().embedQuery(query);
  timings.embedMs = Date.now() - embedStartedAt;

  // The two engines are independent, so they run concurrently: the request waits for the
  // slower of the two rather than for their sum.
  const searchStartedAt = Date.now();
  const [dense, keyword] = await Promise.all([
    searchVectors(queryVector, { limit: DENSE_CANDIDATES, docType: options.docType }).then(
      (hits) => {
        timings.denseMs = Date.now() - searchStartedAt;
        return hits;
      },
    ),
    strategy === "dense"
      ? Promise.resolve([])
      : searchKeywords(query, KEYWORD_CANDIDATES).then((hits) => {
          timings.keywordMs = Date.now() - searchStartedAt;
          return hits;
        }),
  ]);

  // BM25 has no payload filter of its own, so a docType-scoped search applies it here.
  const filteredKeyword = options.docType
    ? keyword.filter((hit) => hit.payload.docType === options.docType)
    : keyword;

  const denseScores = new Map(dense.map((hit) => [hit.payload.chunkId, hit.score]));
  const candidates = fuse(
    dense.map((hit) => hit.payload),
    filteredKeyword.map((hit) => hit.payload),
  );

  if (candidates.length === 0) {
    timings.totalMs = Date.now() - startedAt;
    return { passages: [], topScore: null, confident: false, strategy, candidateCount: 0, timings };
  }

  if (strategy !== "reranked") {
    // Without a cross-encoder there is no calibrated score to gate on, so these modes fall
    // back to raw cosine similarity. They exist for the ablation, not for production.
    const passages = candidates.slice(0, limit).map((candidate) => ({
      ...candidate.payload,
      score:
        strategy === "dense"
          ? (denseScores.get(candidate.payload.chunkId) ?? 0)
          : candidate.fusedScore,
      denseRank: candidate.denseRank,
      keywordRank: candidate.keywordRank,
      rerankScore: null,
    }));

    const bestDense = Math.max(
      0,
      ...candidates.map((c) => denseScores.get(c.payload.chunkId) ?? 0),
    );
    timings.totalMs = Date.now() - startedAt;

    return {
      passages,
      topScore: passages[0]?.score ?? null,
      confident: bestDense >= MIN_DENSE_SCORE,
      strategy,
      candidateCount: candidates.length,
      timings,
    };
  }

  const shortlist = candidates.slice(0, RERANK_CANDIDATES);
  const byChunkId = new Map(shortlist.map((candidate) => [candidate.payload.chunkId, candidate]));

  const rerankStartedAt = Date.now();
  const scores = await getReranker().rerank(
    query,
    shortlist.map((candidate) => ({
      id: candidate.payload.chunkId,
      text: buildRerankText(candidate.payload),
    })),
  );
  timings.rerankMs = Date.now() - rerankStartedAt;

  const threshold = options.minScore ?? getConfig().RETRIEVAL_MIN_SCORE;

  const ranked = scores
    .map((score): RetrievedPassage | null => {
      const candidate = byChunkId.get(score.id);
      if (!candidate) return null;

      return {
        ...candidate.payload,
        // The deprecation penalty is applied here as well as at fusion. Reranking recomputes
        // relevance from scratch and would otherwise silently undo the demotion.
        score: applyStatusPenalty(score.score, candidate.payload.status),
        denseRank: candidate.denseRank,
        keywordRank: candidate.keywordRank,
        rerankScore: score.score,
      };
    })
    .filter((passage): passage is RetrievedPassage => passage !== null)
    .sort((left, right) => right.score - left.score)
    .slice(0, limit);

  const topScore = ranked[0]?.score ?? null;
  timings.totalMs = Date.now() - startedAt;

  return {
    // Passages below the threshold are dropped rather than passed on as weak context.
    // Half the job of this system is knowing what it does not know, and a citation list
    // padded with irrelevant documents is exactly the failure the confidence gate exists
    // to prevent.
    passages: options.includeBelowThreshold
      ? ranked
      : ranked.filter((passage) => passage.score >= threshold),
    topScore,
    // The cheapest defence against a fabricated answer is not calling the model at all.
    // The grounded prompt is the second layer of that defence, not the only one.
    confident: topScore !== null && topScore >= threshold,
    strategy,
    candidateCount: candidates.length,
    timings,
  };
}

/**
 * Merges the two ranked lists into one, ordered by fused score.
 *
 * A passage found by both engines is recognised as the same passage because both carry the
 * same chunk id — Qdrant's point id and Postgres' `Chunk.vectorId` are the same value,
 * which is exactly what that column exists for.
 */
function fuse(dense: ChunkPayload[], keyword: ChunkPayload[]): Candidate[] {
  const fused = reciprocalRankFusion([
    dense.map((payload) => payload.chunkId),
    keyword.map((payload) => payload.chunkId),
  ]);

  const denseRanks = new Map(dense.map((payload, index) => [payload.chunkId, index + 1]));
  const keywordRanks = new Map(keyword.map((payload, index) => [payload.chunkId, index + 1]));
  const payloads = new Map([...keyword, ...dense].map((payload) => [payload.chunkId, payload]));

  return [...fused.entries()]
    .map(([chunkId, score]) => {
      const payload = payloads.get(chunkId);
      if (!payload) return null;

      return {
        payload,
        denseRank: denseRanks.get(chunkId) ?? null,
        keywordRank: keywordRanks.get(chunkId) ?? null,
        fusedScore: applyStatusPenalty(score, payload.status),
      };
    })
    .filter((candidate): candidate is Candidate => candidate !== null)
    .sort((left, right) => right.fusedScore - left.fusedScore);
}

/**
 * The text the cross-encoder actually reads.
 *
 * It has to carry the same provenance the embedding text carries, and for the same reason.
 * A delivery report chunk reads "QA findings and fixes / - Cta contrast fell below 4.5:1…"
 * and never names its client anywhere in the body — the client lives in the filename. Given
 * only that text, a cross-encoder asked "what did QA find for Bubble Bakery?" correctly
 * concludes the passage is not about Bubble Bakery, and scores it at zero.
 *
 * That is how ninety near-identical delivery reports became unanswerable while dense search
 * and BM25 were both ranking the right document first: the provenance prefix solved the
 * problem at the embedding stage, and the reranker then threw the answer away for want of
 * the same three words.
 */
function buildRerankText(payload: ChunkPayload): string {
  const provenance = [
    payload.title,
    payload.client ? `client: ${payload.client}` : null,
    payload.period ? `period: ${payload.period}` : null,
    payload.heading,
  ].filter((part): part is string => part !== null && part.length > 0);

  return `${provenance.join(" | ")}\n${payload.content}`;
}

function applyStatusPenalty(score: number, status: string): number {
  return status === "DEPRECATED" ? score * DEPRECATED_PENALTY : score;
}
