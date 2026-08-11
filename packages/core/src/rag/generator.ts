import Groq from "groq-sdk";

import { getConfig } from "../config";

/**
 * The generation boundary.
 *
 * Third and last of the swappable model interfaces, alongside EmbeddingProvider and
 * Reranker. Everything above this line — retrieval, prompting, citation parsing — is
 * independent of who generates the text.
 */
export interface AnswerGenerator {
  readonly name: string;
  /** Yields the answer in fragments as the model writes it. */
  stream(systemPrompt: string, userMessage: string): AsyncIterable<string>;
}

/**
 * Sampling settings, chosen for a documentation assistant rather than for prose.
 *
 * Temperature is low because there is exactly one correct answer to "what is the maximum
 * file size for an AppLovin playable" and no value whatsoever in varying it. The token cap
 * is generous enough for a three-paragraph answer and tight enough that a runaway
 * generation cannot hold a request open indefinitely.
 */
const TEMPERATURE = 0.2;
const MAX_TOKENS = 800;

export class GroqAnswerGenerator implements AnswerGenerator {
  readonly name: string;

  private client: Groq | undefined;

  constructor(private readonly model: string) {
    this.name = `groq:${model}`;
  }

  async *stream(systemPrompt: string, userMessage: string): AsyncIterable<string> {
    const completion = await this.getClient().chat.completions.create({
      model: this.model,
      temperature: TEMPERATURE,
      max_tokens: MAX_TOKENS,
      stream: true,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userMessage },
      ],
    });

    for await (const chunk of completion) {
      const text = chunk.choices[0]?.delta?.content;
      if (text) yield text;
    }
  }

  /**
   * Built on first use, not in the constructor.
   *
   * The generator is constructed at module load, but the API key is only needed when
   * someone actually asks a question. Deferring the check means ingestion and the
   * evaluation harness run on a machine with no key at all, and the error — when it does
   * come — names the variable to set.
   */
  private getClient(): Groq {
    if (this.client) return this.client;

    const apiKey = getConfig().GROQ_API_KEY;
    if (!apiKey) {
      throw new Error(
        "GROQ_API_KEY is not set, so answers cannot be generated. Retrieval and search " +
          "work without it; add the key to .env to enable answering.",
      );
    }

    this.client = new Groq({ apiKey });
    return this.client;
  }
}

let cached: AnswerGenerator | undefined;

export function getAnswerGenerator(): AnswerGenerator {
  cached ??= new GroqAnswerGenerator(getConfig().GROQ_MODEL);
  return cached;
}
