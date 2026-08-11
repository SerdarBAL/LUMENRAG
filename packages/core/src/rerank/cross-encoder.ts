import {
  AutoModelForSequenceClassification,
  AutoTokenizer,
  env as transformersEnv,
  type PreTrainedModel,
  type PreTrainedTokenizer,
} from "@huggingface/transformers";

import { getConfig } from "../config";
import { resolveFromWorkspaceRoot } from "../paths";
import type { Reranker, RerankCandidate, RerankScore } from "./reranker";

/**
 * A cross-encoder reranker running in-process via Transformers.js.
 *
 * `ms-marco-MiniLM-L-6-v2` is a small model trained on exactly this task: given a query and
 * a passage, output one number saying how well the passage answers the query. It is ~23 MB,
 * runs on CPU, and needs no API key — the same argument that put the embedding model
 * in-process applies here.
 *
 * This is the stage that fixes the hard cases in this corpus. Ninety delivery reports look
 * alike to a bi-encoder because their vectors were computed without ever seeing the
 * question; the cross-encoder reads both at once and can tell that a passage about
 * Bubble Bakery's May build does not answer a question about their June rejection rate.
 */
const BATCH_SIZE = 8;

/**
 * Cross-encoders truncate long inputs, and 512 tokens is the model's limit. Chunks here are
 * well under that, so truncation should never actually fire — but a malformed corpus
 * document should degrade to a truncated score rather than throw.
 */
const MAX_INPUT_TOKENS = 512;

interface SequenceClassifierOutput {
  logits: { tolist(): number[][] };
}

export class CrossEncoderReranker implements Reranker {
  readonly name: string;

  private tokenizer: PreTrainedTokenizer | undefined;
  private model: PreTrainedModel | undefined;
  private loading: Promise<void> | undefined;

  constructor(modelId: string) {
    this.name = modelId;
  }

  async rerank(query: string, candidates: RerankCandidate[]): Promise<RerankScore[]> {
    if (candidates.length === 0) return [];

    await this.load();
    const scores: RerankScore[] = [];

    for (let index = 0; index < candidates.length; index += BATCH_SIZE) {
      const batch = candidates.slice(index, index + BATCH_SIZE);
      scores.push(...(await this.scoreBatch(query, batch)));
    }

    return scores.sort((left, right) => right.score - left.score);
  }

  private async scoreBatch(query: string, batch: RerankCandidate[]): Promise<RerankScore[]> {
    const { tokenizer, model } = this.requireLoaded();

    // The query is repeated once per candidate: a cross-encoder scores *pairs*, so the two
    // sequences are tokenized together with a separator between them. That joint encoding
    // is the entire reason this model is more accurate than comparing two vectors.
    const inputs = tokenizer(
      batch.map(() => query),
      {
        text_pair: batch.map((candidate) => candidate.text),
        padding: true,
        truncation: true,
        max_length: MAX_INPUT_TOKENS,
      },
    );

    const output = (await model(inputs)) as SequenceClassifierOutput;
    const logits = output.logits.tolist();

    return batch.map((candidate, index) => {
      const logit = logits[index]?.[0];
      return {
        id: candidate.id,
        score: typeof logit === "number" ? sigmoid(logit) : 0,
      };
    });
  }

  private requireLoaded(): { tokenizer: PreTrainedTokenizer; model: PreTrainedModel } {
    if (!this.tokenizer || !this.model) {
      throw new Error(`Reranker ${this.name} was used before it finished loading`);
    }
    return { tokenizer: this.tokenizer, model: this.model };
  }

  /** Loads once, lazily; concurrent callers share the same download. */
  private load(): Promise<void> {
    if (this.tokenizer && this.model) return Promise.resolve();
    if (this.loading) return this.loading;

    transformersEnv.cacheDir = resolveFromWorkspaceRoot(getConfig().MODEL_CACHE_DIR);

    console.warn(`Loading reranker ${this.name} (first run downloads ~23 MB)...`);

    this.loading = Promise.all([
      AutoTokenizer.from_pretrained(this.name),
      // Full precision deliberately: the model is only 23 MB, and this is the stage that
      // decides the final ordering and whether the system answers at all. Quantisation
      // saves nothing worth having here.
      AutoModelForSequenceClassification.from_pretrained(this.name, { dtype: "fp32" }),
    ]).then(([tokenizer, model]) => {
      this.tokenizer = tokenizer;
      this.model = model;
      console.warn(`Reranker ready: ${this.name}`);
    });

    return this.loading;
  }
}

/**
 * Maps the model's raw logit onto 0–1.
 *
 * The raw output is unbounded and its scale means nothing on its own, which makes it
 * useless as a threshold. A sigmoid gives a stable, comparable number — which is what the
 * confidence gate needs in order to say "nothing here answers the question" with the same
 * meaning for every query.
 */
function sigmoid(value: number): number {
  return 1 / (1 + Math.exp(-value));
}
