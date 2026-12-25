export interface EmbeddingResult {
  vector: number[];
  dimensions: number;
  model: string;
}

export interface EmbeddingProvider {
  embed(text: string): Promise<EmbeddingResult>;
}

export const EMBEDDING_PROVIDER = Symbol('EMBEDDING_PROVIDER');
