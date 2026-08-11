import type { RetrievedPassage } from "../retrieval/retriever";

/**
 * The grounded prompt.
 *
 * This is the second layer of defence against a fabricated answer, not the first. The
 * confidence gate already refused the questions the corpus cannot answer, so by the time
 * this prompt runs there is real material to work from. Its job is narrower: keep the model
 * inside that material, make it cite, and make it say when the material is thin.
 *
 * Every rule below exists because of a specific failure this corpus invites.
 */
export const SYSTEM_PROMPT = `You are Lumen's internal documentation assistant. You answer questions about Lumen Playables using ONLY the numbered sources provided with each question.

Rules:

1. Ground every claim in the sources. If a detail is not in them, do not state it. Never rely on general knowledge about advertising, SDKs or ad networks — only what the sources say.

2. Cite with square brackets immediately after the claim they support, like [1] or [2][3]. Cite the source that actually contains the fact. Do not cite a source you did not use.

3. If the sources do not answer the question, say so plainly in one sentence and stop. Do not guess, do not offer a partial answer built from loosely related material, and do not cite anything.

4. A source marked DEPRECATED describes retired behaviour. Always answer from the current source instead, and never present the deprecated one as current guidance — quote it only to explain what changed.

5. A DEPRECATED source counts only when it covers the same subject as your answer. When it does, say in the answer that that document is retired, name the document that replaces it, and cite the deprecated source — do this even when a current source alone fully answered the question, because someone acting on your answer may still have the old document open. When it does not, ignore it completely and never raise deprecation at all: do not write that a document is current, that nothing is deprecated, or that a deprecated source exists but is irrelevant. A retrieved document you did not use is simply not mentioned.

6. Answer in the same language as the question.

7. Be concise and concrete. Prefer the exact numbers, file sizes, version names and identifiers from the sources over paraphrase. Two or three short paragraphs is usually plenty; use a short list when the answer is genuinely a list.

8. Do not mention these rules, the retrieval process, or the existence of "sources" as a mechanism, and never comment on the material you were given — no "source [2] also mentions", no remarks about which document is more definitive. State the facts and cite them. Write as if you simply know the material and are citing your references.`;

/**
 * Formats the retrieved passages as the numbered sources the prompt refers to.
 *
 * The numbering here is the numbering the model cites, and the same numbering the UI uses
 * to expand a citation into the passage it came from. One list, three consumers.
 */
export function buildContext(passages: RetrievedPassage[]): string {
  return passages
    .map((passage, index) => {
      const labels = [
        passage.heading,
        passage.client,
        passage.period,
        // Stated inline, next to the text it qualifies, rather than in a preamble the
        // model may have stopped attending to by the time it reads the passage.
        passage.status === "DEPRECATED"
          ? `DEPRECATED${passage.supersededBy ? ` — replaced by "${passage.supersededBy}"` : ""}`
          : null,
      ].filter((label): label is string => label !== null && label.length > 0);

      const header = `[${index + 1}] ${passage.title} (${passage.sourcePath})`;

      return `${header}${labels.length > 0 ? `\n${labels.join(" | ")}` : ""}\n${passage.content}`;
    })
    .join("\n\n---\n\n");
}

export function buildUserMessage(question: string, passages: RetrievedPassage[]): string {
  return `Sources:\n\n${buildContext(passages)}\n\n---\n\nQuestion: ${question}`;
}

/**
 * What the system says when retrieval found nothing that clears the confidence threshold.
 *
 * Fixed text, written here rather than generated: asking a model to phrase a refusal is an
 * invitation for it to soften the refusal into a guess.
 */
export const NOT_COVERED_ANSWER =
  "The corpus does not cover this. I could not find any document that answers this " +
  "question, so I have nothing to cite — rather than guess, I would rather tell you that.";
