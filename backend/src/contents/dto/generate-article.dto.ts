import { Transform } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsEnum, IsMongoId, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import type { GenerationTier } from '../../generation/text-generation';

export class GenerateArticleDto {
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @IsNotEmpty() @MaxLength(100)
  topic!: string;

  @IsOptional() @IsEnum({ STANDARD: 'STANDARD', ADVANCED: 'ADVANCED' })
  tier?: GenerationTier;

  @IsOptional() @IsString() @MaxLength(2000)
  instructions?: string;

  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(3) @IsMongoId({ each: true })
  knowledgeIds?: string[];

  @IsOptional() @IsString() @MaxLength(300)
  visualDescription?: string;
}
