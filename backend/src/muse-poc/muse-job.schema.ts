import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';

export type MuseJobType = 'ARTICLE' | 'ARTICLE_WITH_IMAGE' | 'VIDEO';
export type MuseJobStatus = 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';

@Schema({ timestamps: true, versionKey: false, collection: 'muse_poc_jobs' })
export class MuseJob {
  @Prop({ required: true, unique: true }) jobId!: string;
  @Prop({ required: true, enum: ['ARTICLE', 'ARTICLE_WITH_IMAGE', 'VIDEO'] }) type!: MuseJobType;
  @Prop({ required: true }) topic!: string;
  @Prop({ required: true }) prompt!: string;
  @Prop({ type: [String], default: [] }) knowledgeContext!: string[];
  @Prop({ required: true, enum: ['JSON_ARTICLE', 'JSON_ARTICLE_AND_IMAGE', 'MP4_VIDEO'] }) expectedOutput!: string;
  @Prop({ required: true, enum: ['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED'], default: 'PENDING', index: true }) status!: MuseJobStatus;
  @Prop() claimId?: string;
  @Prop({ type: Date }) processingAt?: Date;
  @Prop({ type: Date }) completedAt?: Date;
  @Prop({ type: Object }) result?: Record<string, unknown>;
  @Prop({ type: Object }) media?: { filename: string; mimeType: string; size: number };
  @Prop({ type: Object }) error?: { code: string; message: string };
}

export const MuseJobSchema = SchemaFactory.createForClass(MuseJob);
MuseJobSchema.index({ status: 1, createdAt: 1 });
