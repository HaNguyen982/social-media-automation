import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';

export type MedicalReviewerRequest = Request & { medicalReviewerId: string };

@Injectable()
export class MedicalReviewerGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const reviewerId = this.config.get<string>('MEDICAL_REVIEWER_ID')?.trim();
    const configuredHash = this.config.get<string>('MEDICAL_REVIEWER_KEY_SHA256')?.trim();
    if (!reviewerId || !configuredHash || !/^[a-f0-9]{64}$/i.test(configuredHash)) {
      throw new ServiceUnavailableException('Chưa cấu hình người xác minh y khoa được ủy quyền.');
    }

    const request = context.switchToHttp().getRequest<MedicalReviewerRequest>();
    const key = request.header('x-medical-reviewer-key');
    if (!key || key.length < 32 || key.length > 256 ||
        key === this.config.get<string>('INTERNAL_API_KEY')?.trim() ||
        !timingSafeEqual(createHash('sha256').update(key).digest(), Buffer.from(configuredHash, 'hex'))) {
      throw new ForbiddenException('Thông tin xác thực người xác minh y khoa không hợp lệ.');
    }

    request.medicalReviewerId = reviewerId;
    return true;
  }
}
