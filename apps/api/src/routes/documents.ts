import { db, type Prisma } from "@lumen/db";
import { DocumentsQuerySchema, type DocumentsResponse } from "@lumen/shared";
import type { FastifyInstance } from "fastify";

/**
 * The corpus catalogue behind the dashboard's document table.
 *
 * Admin only, and guarded here rather than in the UI: the dashboard not rendering a link
 * is not authorization.
 */
export async function registerDocumentRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/api/documents",
    { onRequest: app.requireAdmin },
    async (request): Promise<DocumentsResponse> => {
      const query = DocumentsQuerySchema.parse(request.query);

      const where: Prisma.DocumentWhereInput = {
        ...(query.docType ? { docType: query.docType } : {}),
        ...(query.indexState ? { indexState: query.indexState } : {}),
        ...(query.search
          ? {
              OR: [
                { title: { contains: query.search, mode: "insensitive" } },
                { sourcePath: { contains: query.search, mode: "insensitive" } },
              ],
            }
          : {}),
      };

      // Count and page in one round trip; the dashboard needs both to render pagination.
      const [documents, total] = await Promise.all([
        db.document.findMany({
          where,
          orderBy: [{ docType: "asc" }, { sourcePath: "asc" }],
          take: query.limit,
          skip: query.offset,
        }),
        db.document.count({ where }),
      ]);

      return {
        documents: documents.map((document) => ({
          id: document.id,
          sourcePath: document.sourcePath,
          title: document.title,
          docType: document.docType,
          status: document.status,
          supersededBy: document.supersededBy,
          client: document.client,
          period: document.period,
          indexState: document.indexState,
          indexError: document.indexError,
          chunkCount: document.chunkCount,
          byteSize: document.byteSize,
          indexedAt: document.indexedAt?.toISOString() ?? null,
        })),
        total,
      };
    },
  );
}
