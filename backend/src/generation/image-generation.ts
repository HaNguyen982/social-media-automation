export interface ImageGenerationRequest {
  prompt: string;
}

export interface GeneratedImage {
  buffer: Buffer;
  mimeType: 'image/jpeg' | 'image/png';
  byteSize: number;
  width: number;
  height: number;
  provider: 'cloudflare';
  model: string;
}

export interface ImageGenerationProvider {
  generate(request: ImageGenerationRequest): Promise<GeneratedImage>;
}

export const IMAGE_GENERATION_PROVIDER = Symbol('IMAGE_GENERATION_PROVIDER');
