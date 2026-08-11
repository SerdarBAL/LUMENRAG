import { answerQuestion, retrieve, type RetrievedPassage } from "@lumen/core";
import { DocTypeSchema } from "@lumen/shared";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

/**
 * The two tools.
 *
 * They correspond to the two things a client might want: the evidence, or the answer.
 * `search_documents` returns passages and lets the calling model do its own reasoning and
 * quoting; `answer_question` runs the full grounded pipeline and returns prose with
 * citations. A client that already has a capable model usually wants the first.
 *
 * Results are returned as text rather than JSON. The consumer here is a language model, and
 * a labelled passage with its source path and score is something it can quote and cite
 * directly, where a JSON blob invites it to paraphrase the structure instead of the content.
 */
export function registerTools(server: McpServer): void {
  server.registerTool(
    "search_documents",
    {
      title: "Search the Lumen corpus",
      description:
        "Retrieve passages from Lumen's internal documentation using hybrid search " +
        "(dense embeddings + BM25, fused and reranked). Returns the passages themselves " +
        "with their source paths and relevance scores, so you can quote and cite them. " +
        "Returns nothing when no passage clears the relevance threshold — that means the " +
        "corpus does not cover the question, and you should say so rather than answer " +
        "from general knowledge.",
      inputSchema: {
        query: z.string().min(2).max(500).describe("What to search for, in natural language."),
        limit: z
          .number()
          .int()
          .min(1)
          .max(20)
          .optional()
          .describe("How many passages to return. Defaults to 5."),
        docType: DocTypeSchema.optional().describe("Restrict the search to one kind of document."),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ query, limit, docType }) => {
      const result = await retrieve({ query, limit, docType });

      if (!result.confident || result.passages.length === 0) {
        return {
          content: [
            {
              type: "text",
              text: notCovered(query, result.topScore),
            },
          ],
        };
      }

      return {
        content: [
          {
            type: "text",
            text: [
              `${result.passages.length} passage(s) for "${query}":`,
              "",
              result.passages.map(formatPassage).join("\n\n"),
            ].join("\n"),
          },
        ],
      };
    },
  );

  server.registerTool(
    "answer_question",
    {
      title: "Answer from the Lumen corpus",
      description:
        "Answer a question using only Lumen's internal documentation. Returns a written " +
        "answer with numbered citations back to the source documents, or an explicit " +
        "statement that the corpus does not cover the question. Never invents a source.",
      inputSchema: {
        question: z.string().min(2).max(500).describe("The question to answer."),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ question }) => {
      const result = await answerQuestion({ question });

      if (!result.answered) {
        return { content: [{ type: "text", text: notCovered(question, result.topScore) }] };
      }

      const sources = result.citations
        .map(({ index, passage }) => {
          const status =
            passage.status === "DEPRECATED"
              ? ` [DEPRECATED${passage.supersededBy ? `, replaced by "${passage.supersededBy}"` : ""}]`
              : "";
          return `[${index}] ${passage.title} — ${passage.sourcePath}${status}`;
        })
        .join("\n");

      return {
        content: [
          {
            type: "text",
            text: `${result.answer}\n\nSources:\n${sources}`,
          },
        ],
      };
    },
  );
}

/**
 * The refusal, phrased for a model rather than a person.
 *
 * It says what to do next, because the failure mode being guarded against is a client model
 * receiving an empty result and quietly answering from its own memory instead — which would
 * produce exactly the invented, uncitable answer this whole system exists to prevent.
 */
function notCovered(query: string, topScore: number | null): string {
  return [
    `No passage in the Lumen corpus answers "${query}".`,
    topScore === null
      ? "Nothing was retrieved."
      : `The closest match scored ${topScore.toFixed(3)}, below the relevance threshold.`,
    "",
    "Tell the user the corpus does not cover this. Do not answer from general knowledge, " +
      "and do not cite a document.",
  ].join("\n");
}

function formatPassage(passage: RetrievedPassage, index: number): string {
  const header = `[${index + 1}] ${passage.title} — ${passage.sourcePath} (score ${passage.score.toFixed(3)})`;

  const notes = [
    passage.heading ? `section: ${passage.heading}` : null,
    passage.client ? `client: ${passage.client}` : null,
    passage.period ? `period: ${passage.period}` : null,
    // Flagged here as well as in the answer path: a client model quoting this passage needs
    // to know the guidance is retired, and it only sees what this string says.
    passage.status === "DEPRECATED"
      ? `DEPRECATED${passage.supersededBy ? `, replaced by "${passage.supersededBy}"` : ""}`
      : null,
  ].filter((note): note is string => note !== null);

  return [header, notes.length > 0 ? notes.join(" | ") : null, passage.content]
    .filter((part): part is string => part !== null)
    .join("\n");
}
