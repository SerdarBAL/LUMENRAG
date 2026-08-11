import {
  env as transformersEnv,
  pipeline,
  type FeatureExtractionPipeline,
} from "@huggingface/transformers";

import { getConfig } from "../config";
import { resolveFromWorkspaceRoot } from "../paths";
import type { EmbeddingProvider } from "./provider";

/**
 * Embeddings computed inside the Node process with Transformers.js.
 *
 * Groq — the only model provider this project has a key for — generates text but does not
 * embed. Rather than take on a second paid dependency, the embedding model runs locally:
 * roughly 110 MB downloaded once and cached on disk, CPU only, no API key. At this corpus
 * size (a few hundred short chunks) that is a couple of seconds of work, so a GPU would
 * make no measurable difference.
 *
 * It also keeps the promise the case makes about the stack: the whole project, model
 * inference included, is TypeScript, with no Python sidecar.
 */
export class LocalEmbeddingProvider implements EmbeddingProvider {
  readonly name: string;
  readonly dimensions: number;

  private extractor: FeatureExtractionPipeline | undefined;
  private loading: Promise<FeatureExtractionPipeline> | undefined;

  constructor(modelId: string, dimensions: number) {
    this.name = modelId;
    this.dimensions = dimensions;
  }

  async embedDocuments(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    return this.encode(texts);
  }

  async embedQuery(text: string): Promise<number[]> {
    const [vector] = await this.encode([this.withQueryInstruction(text)]);
    if (!vector) throw new Error("Embedding provider returned no vector for the query");
    return vector;
  }

  /**
   * BGE's English models are trained asymmetrically: passages are embedded bare, but
   * queries are expected to carry this instruction. Omitting it is a small, silent quality
   * loss — the query lands in a slightly different region of the space than the passages
   * were indexed into. It applies to queries only, which is why the interface separates
   * embedQuery from embedDocuments.
   */
  private withQueryInstruction(text: string): string {
    const needsInstruction = /bge-(base|small|large)-en/i.test(this.name);
    return needsInstruction
      ? `Represent this sentence for searching relevant passages: ${text}`
      : text;
  }

  private async encode(texts: string[]): Promise<number[][]> {
    const extractor = await this.load();

    // BGE models are trained with CLS pooling, and normalising here means cosine
    // similarity reduces to a dot product on Qdrant's side.
    const output = await extractor(texts, { pooling: "cls", normalize: true });
    const vectors = output.tolist() as number[][];

    const first = vectors[0];
    if (first && first.length !== this.dimensions) {
      throw new Error(
        `Embedding model ${this.name} produced ${first.length} dimensions, but the index ` +
          `expects ${this.dimensions}. Update EMBEDDING_DIMENSIONS and re-ingest.`,
      );
    }

    return vectors;
  }

  /**
   * Loads the model once, lazily.
   *
   * The promise is cached rather than the result, so concurrent callers during startup
   * wait on the same download instead of each kicking off their own.
   */
  private load(): Promise<FeatureExtractionPipeline> {
    if (this.extractor) return Promise.resolve(this.extractor);
    if (this.loading) return this.loading;

    // Anchored to the repository root so every consumer shares one model cache instead of
    // downloading the weights again per package.
    transformersEnv.cacheDir = resolveFromWorkspaceRoot(getConfig().MODEL_CACHE_DIR);

    console.warn(`Loading embedding model ${this.name} (first run downloads ~110 MB)...`);

    this.loading = pipeline("feature-extraction", this.name, { dtype: "q8" }).then((extractor) => {
      this.extractor = extractor;
      console.warn(`Embedding model ready: ${this.name}`);
      return extractor;
    });

    return this.loading;
  }
}
