import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Model } from 'mongoose';
import { CreateMuseJobDto } from './muse-poc.dto';
import { MuseJob, MuseJobType } from './muse-job.schema';

export const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
export interface MuseUploadFile { buffer: Buffer; size: number }

@Injectable()
export class MusePocService {
  private readonly mediaRoot: string;
  constructor(@InjectModel(MuseJob.name) private readonly jobs: Model<MuseJob>, config: ConfigService) {
    this.mediaRoot = resolve(config.get<string>('MEDIA_ROOT') || 'var/media', 'muse-poc');
  }

  async create(input: CreateMuseJobDto) {
    if (input.knowledgeContext && (input.knowledgeContext.length > 5 || input.knowledgeContext.some((x) => typeof x !== 'string' || x.length > 2000)))
      throw new BadRequestException('knowledgeContext exceeds PoC limits');
    const expectedOutput = input.type === 'ARTICLE' ? 'JSON_ARTICLE' : input.type === 'ARTICLE_WITH_IMAGE' ? 'JSON_ARTICLE_AND_IMAGE' : 'MP4_VIDEO';
    return this.jobs.create({ jobId: randomUUID(), type: input.type, topic: input.topic, prompt: input.prompt,
      knowledgeContext: input.knowledgeContext || [], expectedOutput, status: 'PENDING' });
  }

  async claim(type?: MuseJobType) {
    const claimId = randomUUID();
    const job = await this.jobs.findOneAndUpdate({ status: 'PENDING', ...(type ? { type } : {}) },
      { $set: { status: 'PROCESSING', claimId, processingAt: new Date() } },
      { sort: { createdAt: 1 }, returnDocument: 'after' }).lean().exec();
    return job;
  }

  async get(jobId: string) {
    const job = await this.jobs.findOne({ jobId }).lean().exec();
    if (!job) throw new NotFoundException('Muse job not found');
    return job;
  }

  async media(jobId: string) {
    const job = await this.jobs.findOne({ jobId, status: 'COMPLETED', media: { $exists: true } }).lean().exec();
    if (!job?.media || !/^[0-9a-f-]{36}\.(png|jpg|webp|mp4)$/.test(job.media.filename)) throw new NotFoundException('Muse media not found');
    const path = resolve(this.mediaRoot, jobId, job.media.filename);
    if (!path.startsWith(`${resolve(this.mediaRoot)}${process.platform === 'win32' ? '\\' : '/'}`)) throw new NotFoundException('Muse media not found');
    return { stream: createReadStream(path), mimeType: job.media.mimeType, size: job.media.size };
  }

  async complete(jobId: string, claimId: string, result: Record<string, unknown>) {
    const current = await this.requireClaim(jobId, claimId);
    if (!result || typeof result !== 'object' || Array.isArray(result)) throw new BadRequestException('result must be a JSON object');
    if (current.type !== 'ARTICLE' || typeof result.title !== 'string' || typeof result.body !== 'string')
      throw new BadRequestException('JSON result must contain title and body for an ARTICLE job');
    const updated = await this.jobs.findOneAndUpdate({ jobId, status: 'PROCESSING', claimId },
      { $set: { status: 'COMPLETED', result, completedAt: new Date() } }, { returnDocument: 'after' }).lean().exec();
    if (!updated) throw new ConflictException('Muse job claim is no longer valid');
    return updated;
  }

  async fail(jobId: string, claimId: string, code: string, message: string) {
    const updated = await this.jobs.findOneAndUpdate({ jobId, status: 'PROCESSING', claimId },
      { $set: { status: 'FAILED', error: { code, message: this.redact(message) }, completedAt: new Date() } }, { returnDocument: 'after' }).lean().exec();
    if (!updated) throw new ConflictException('Muse job claim is no longer valid or was already submitted');
    return updated;
  }

  async upload(jobId: string, claimId: string, result: Record<string, unknown>, file: MuseUploadFile) {
    const current = await this.requireClaim(jobId, claimId);
    if (!file) throw new BadRequestException('file is required');
    if (current.type === 'ARTICLE_WITH_IMAGE' && (typeof result?.title !== 'string' || typeof result?.body !== 'string'))
      throw new BadRequestException('ARTICLE_WITH_IMAGE result must contain title and body');
    if (current.type === 'VIDEO' && typeof result?.title !== 'string')
      throw new BadRequestException('VIDEO result must contain title');
    const mimeType = this.detectType(file.buffer);
    const limit = current.type === 'VIDEO' ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
    const matches = current.type === 'VIDEO' ? mimeType === 'video/mp4' : current.type === 'ARTICLE_WITH_IMAGE' && ['image/png', 'image/jpeg', 'image/webp'].includes(mimeType || '');
    if (!matches || file.size > limit) throw new BadRequestException('File type or size is not allowed for this job');
    const extension = mimeType === 'video/mp4' ? 'mp4' : mimeType === 'image/png' ? 'png' : mimeType === 'image/jpeg' ? 'jpg' : 'webp';
    const directory = join(this.mediaRoot, jobId);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const filename = `${randomUUID()}.${extension}`;
    const filepath = join(directory, filename);
    await writeFile(filepath, file.buffer, { flag: 'wx', mode: 0o600 });
    try {
      const updated = await this.jobs.findOneAndUpdate({ jobId, status: 'PROCESSING', claimId },
        { $set: { status: 'COMPLETED', result, media: { filename, mimeType, size: file.size }, completedAt: new Date() } },
        { returnDocument: 'after' }).lean().exec();
      if (!updated) throw new ConflictException('Muse job claim is no longer valid');
      return updated;
    } catch (error) {
      await unlink(filepath).catch(() => undefined);
      throw error;
    }
  }

  private async requireClaim(jobId: string, claimId: string) {
    const current = await this.jobs.findOne({ jobId, status: 'PROCESSING', claimId }).lean().exec();
    if (!current) throw new ConflictException('Muse job claim is no longer valid or was already submitted');
    return current;
  }

  private detectType(buffer: Buffer): string | undefined {
    if (buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
    if (buffer.subarray(0, 4).toString() === 'RIFF' && buffer.subarray(8, 12).toString() === 'WEBP') return 'image/webp';
    if (buffer.length >= 12 && buffer.subarray(4, 8).toString() === 'ftyp') return 'video/mp4';
    return undefined;
  }

  private redact(message: string) {
    return message.replace(/(bearer\s+)[^\s,;]+/gi, '$1[redacted]')
      .replace(/((?:api[_-]?key|token|secret|password)\s*[:=]\s*)[^\s,;]+/gi, '$1[redacted]')
      .slice(0, 1000);
  }
}
