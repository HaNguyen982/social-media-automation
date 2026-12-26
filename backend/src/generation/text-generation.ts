export type GenerationTier = 'STANDARD' | 'ADVANCED';

export interface TextGenerationRequest {
  topic: string;
  instructions: string;
  knowledgeContext?: string[];
  provenance?: Array<{ id: string; revision: string; source?: string }>;
}

export interface GeneratedArticle {
  title: string;
  topic: string;
  body: string;
  imagePrompt: string;
}

export interface TextGenerationResult {
  content: GeneratedArticle;
  metadata: {
    provider: 'gemini';
    model: string;
    tier: GenerationTier;
    usage?: { promptTokens?: number; completionTokens?: number; totalTokens?: number };
  };
}

export interface TextGenerationProvider {
  generate(request: TextGenerationRequest, tier?: GenerationTier): Promise<TextGenerationResult>;
}

export const TEXT_GENERATION_PROVIDER = Symbol('TEXT_GENERATION_PROVIDER');
