import { Module } from '@nestjs/common';
import { GeminiTextGenerationProvider } from './gemini-text-generation.provider';
import { TEXT_GENERATION_PROVIDER } from './text-generation';
import { GeminiEmbeddingProvider } from './gemini-embedding.provider';
import { EMBEDDING_PROVIDER } from './embedding';
import { CloudflareFluxImageProvider } from './cloudflare-flux-image.provider';
import { IMAGE_GENERATION_PROVIDER } from './image-generation';

@Module({
  providers: [GeminiTextGenerationProvider, { provide: TEXT_GENERATION_PROVIDER, useExisting: GeminiTextGenerationProvider }, GeminiEmbeddingProvider, { provide: EMBEDDING_PROVIDER, useExisting: GeminiEmbeddingProvider }, CloudflareFluxImageProvider, { provide: IMAGE_GENERATION_PROVIDER, useExisting: CloudflareFluxImageProvider }],
  exports: [GeminiTextGenerationProvider, TEXT_GENERATION_PROVIDER, GeminiEmbeddingProvider, EMBEDDING_PROVIDER, CloudflareFluxImageProvider, IMAGE_GENERATION_PROVIDER],
})
export class GenerationModule {}
