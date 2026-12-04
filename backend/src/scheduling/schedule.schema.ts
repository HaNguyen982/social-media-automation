import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';

export enum JobKind {
  GENERATE = 'GENERATE',
  PUBLISH = 'PUBLISH',
}

@Schema({ timestamps: true, versionKey: false })
export class ScheduledJob {
  @Prop({ type: String, required: true })
  _id!: string;

  @Prop({ type: String, enum: JobKind, required: true })
  kind!: JobKind;

  @Prop({ type: Date, required: true })
  runAt!: Date;

  @Prop({ default: 'PENDING' })
  status!: string;

  @Prop({ type: String })
  topic?: string;

  @Prop({ type: String })
  contentId?: string;

  @Prop({ type: String })
  contentRevision?: string;

  @Prop({ type: Date })
  startedAt?: Date;

  @Prop({ type: String })
  note?: string;
}

export const ScheduledJobSchema = SchemaFactory.createForClass(ScheduledJob);
ScheduledJobSchema.index({ status: 1, runAt: 1 });
