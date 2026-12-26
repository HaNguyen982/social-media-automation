import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { createHash } from 'node:crypto';
import { Model } from 'mongoose';
import { ContentsService } from '../contents/contents.service';
import { PublishingLogsService } from '../publishing-logs/publishing-logs.service';
import { JobKind, ScheduledJob } from './schedule.schema';

export interface ScheduleInput {
  kind: JobKind;
  runAt: string;
  topic?: string;
  contentId?: string;
}

@Injectable()
export class SchedulingService {
  constructor(
    @InjectModel(ScheduledJob.name) private readonly jobs: Model<ScheduledJob>,
    private readonly contents: ContentsService,
    private readonly logs: PublishingLogsService,
    private readonly config: ConfigService,
  ) {}

  list() {
    return this.jobs.find().sort({ runAt: -1 }).limit(100).lean().exec();
  }

  async schedule({ kind, runAt, topic, contentId }: ScheduleInput) {
    const instant = new Date(runAt);
    if (!/(?:Z|[+-]\d{2}:\d{2})$/.test(runAt) || !Number.isFinite(instant.valueOf()) ||
        instant.getTime() <= Date.now()) {
      throw new BadRequestException('Chọn thời điểm tương lai có múi giờ.');
    }
    instant.setUTCSeconds(0, 0);
    if (instant.getTime() <= Date.now()) throw new BadRequestException('Chọn phút tiếp theo hoặc xa hơn.');

    const cleaned = topic?.trim().replace(/\s+/g, ' ');
    if (kind === JobKind.GENERATE && (!cleaned || contentId)) {
      throw new BadRequestException('Lịch tạo cần chủ đề.');
    }
    if (kind === JobKind.PUBLISH && (!contentId || topic)) {
      throw new BadRequestException('Lịch xuất bản cần mã bài.');
    }
    const content = contentId ? await this.contents.findOne(contentId) : undefined;
    const identity = content?._id.toString() ?? cleaned?.toLocaleLowerCase('vi');
    const _id = createHash('sha256').update(JSON.stringify([kind, identity, instant.toISOString()])).digest('hex');
    const job = {
      _id, kind, runAt: instant, status: 'PENDING',
      topic: cleaned, contentId: content?._id.toString(), contentRevision: content?.contentRevision,
    };
    try {
      return (await this.jobs.create(job)).toObject();
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
        throw new ConflictException('Đã có lịch cho cùng nội dung và phút chạy.');
      }
      throw error;
    }
  }

  async cancel(id: string) {
    const row = await this.jobs.findOneAndUpdate(
      { _id: id, status: 'PENDING' }, { $set: { status: 'CANCELLED' } }, { returnDocument: 'after' },
    ).lean();
    if (!row) throw new ConflictException('Chỉ hủy được lịch đang chờ.');
    return row;
  }

  async runDue(now = new Date()) {
    const result = [];
    for (let count = 0; count < 10; count++) {
      const job = await this.jobs.findOneAndUpdate(
        { status: 'PENDING', runAt: { $lte: now } },
        { $set: { status: 'RUNNING', startedAt: now } },
        { sort: { runAt: 1, _id: 1 }, returnDocument: 'after' },
      ).lean().exec();
      if (!job) break;

      let outcome: { status: string; note: string };
      try {
        outcome = job.kind === JobKind.GENERATE ? await this.dispatchGeneration(job.topic!) : await this.simulate(job);
      } catch {
        // An interrupted dispatch or missing response must never cause an automatic resend.
        outcome = { status: 'UNCERTAIN', note: 'Cần đối chiếu workflow hoặc nhật ký trước khi xử lý lại.' };
      }
      await this.jobs.updateOne({ _id: job._id, status: 'RUNNING' }, { $set: outcome }).exec();
      result.push({ id: job._id, ...outcome });
    }
    return result;
  }

  private async dispatchGeneration(topic: string) {
    const url = this.config.get<string>('N8N_WF01_WEBHOOK_URL');
    const secret = this.config.get<string>('N8N_WEBHOOK_SECRET')?.trim();
    if (!url || !secret) return { status: 'BLOCKED', note: 'Chưa cấu hình đích WF01 cho Backend.' };
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-webhook-secret': secret },
      body: JSON.stringify({ topic }),
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) {
      return { status: 'UNCERTAIN', note: `WF01 trả HTTP ${response.status}. Kiểm tra execution trước khi gửi lại.` };
    }
    return { status: 'DISPATCHED', note: 'WF01 đã nhận yêu cầu tạo bài. Kiểm tra bài nháp sau khi xử lý.' };
  }

  private async simulate(job: ScheduledJob) {
    const post = await this.contents.findOne(job.contentId!);
    if (post.contentRevision !== job.contentRevision) {
      return { status: 'BLOCKED', note: 'Nội dung đã đổi kể từ lúc đặt lịch.' };
    }
    if (!post.publishingEligibility.eligible) {
      return { status: 'BLOCKED', note: post.publishingEligibility.message };
    }
    await this.logs.create({
      contentId: job.contentId!, logStatus: 'SIMULATED', publishingMode: 'SIMULATION',
      logMessage: 'Lịch xuất bản đã mô phỏng. Không gửi tới provider.', loggedAt: new Date().toISOString(),
    });
    return { status: 'SIMULATED', note: 'Đã ghi nhật ký mô phỏng.' };
  }
}
