
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import {
  ContentStatus,
  MedicalReviewDecision,
  MedicalVerificationDecision,
} from '../schemas/content.schema';

export class MedicalReviewDto {
  @IsEnum(MedicalReviewDecision)
  decision!: MedicalReviewDecision;

  @IsArray()
  @IsString({ each: true })
  medicalIssues!: string[];

  @IsString()
  explanation!: string;

}

class KnowledgeReferenceDto {
  @IsMongoId()
  id!: string;

  @IsUUID()
  revision!: string;
}

export class CreateContentDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  topic!: string;

  @IsString()
  @IsNotEmpty()
  body!: string;

  @IsOptional()
  @IsArray()
  @IsUrl({}, { each: true })
  sourceUrls?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(3)
  @ValidateNested({ each: true })
  @Type(() => KnowledgeReferenceDto)
  knowledgeRefs?: KnowledgeReferenceDto[];

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => MedicalReviewDto)
  medicalReview?: MedicalReviewDto;

  @IsOptional()
  @IsString()
  reviewStatus?: string;

  @IsOptional()
  @IsBoolean()
  requiresHumanReview?: boolean;

  @IsOptional()
  @IsString()
  reviewMessage?: string;

  @IsOptional()
  @IsEnum(ContentStatus)
  status?: ContentStatus;
}

export class ReviewContentDto {
  @IsOptional()
  @IsString()
  reviewer?: string;

  @IsOptional()
  @IsString()
  reviewMessage?: string;
}

export class ContentRevisionDto {
  @Matches(/^[a-f0-9]{64}$/)
  contentRevision!: string;
}

export class VerifyMedicalContentDto extends ContentRevisionDto {
  @IsEnum(MedicalVerificationDecision)
  decision!: MedicalVerificationDecision;

  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  notes!: string;

  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(10)
  @MaxLength(2000, { each: true })
  @IsUrl({ protocols: ['https', 'http'], require_protocol: true, require_valid_protocol: true }, { each: true })
  references!: string[];
}

class PublishingAttemptDto {
  @IsOptional()
  @IsUUID('4')
  publishingAttemptId?: string;
}

export class PublishContentDto extends PublishingAttemptDto {
  @IsString()
  @IsNotEmpty()
  facebookPostId!: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  bufferPostId?: string;

  @IsOptional()
  @IsUrl({
    protocols: ['https'],
    require_protocol: true,
    require_tld: true,
    require_valid_protocol: true,
    host_whitelist: ['facebook.com', 'www.facebook.com', 'm.facebook.com'],
  })
  facebookPostUrl?: string;
}

export class MarkReconciliationDto extends PublishingAttemptDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  reconciliationNote!: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  bufferPostId?: string;
}
