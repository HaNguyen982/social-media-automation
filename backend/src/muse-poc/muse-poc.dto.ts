import { IsArray, IsIn, IsObject, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import type { MuseJobType } from './muse-job.schema';

export class CreateMuseJobDto {
  @IsIn(['ARTICLE', 'ARTICLE_WITH_IMAGE', 'VIDEO']) type!: MuseJobType;
  @IsString() @MinLength(2) @MaxLength(200) topic!: string;
  @IsString() @MinLength(10) @MaxLength(8000) prompt!: string;
  @IsOptional() @IsArray() knowledgeContext?: string[];
}

export class ClaimMuseJobDto {
  @IsOptional() @IsIn(['ARTICLE', 'ARTICLE_WITH_IMAGE', 'VIDEO']) type?: MuseJobType;
}

export class CompleteMuseJobDto {
  @IsString() @MinLength(36) @MaxLength(36) claimId!: string;
  @IsObject() result!: Record<string, unknown>;
}

export class FailMuseJobDto {
  @IsString() @MinLength(36) @MaxLength(36) claimId!: string;
  @IsString() @MinLength(1) @MaxLength(80) code!: string;
  @IsString() @MinLength(1) @MaxLength(1000) message!: string;
}
