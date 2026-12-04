import { CanActivate, ExecutionContext, Injectable, InternalServerErrorException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';

@Injectable()
export class MusePocEnabledGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}
  canActivate(): boolean {
    if (this.config.get<string>('MUSE_POC_ENABLED') !== 'true') throw new UnauthorizedException('Muse PoC is disabled');
    return true;
  }
}

@Injectable()
export class MuseAgentGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}
  canActivate(context: ExecutionContext): boolean {
    const expected = this.config.get<string>('MUSE_AGENT_TOKEN_SHA256') || '';
    if (!/^[a-f0-9]{64}$/i.test(expected)) throw new InternalServerErrorException('Muse agent authentication is not configured');
    const request = context.switchToHttp().getRequest<Request>();
    const bearer = request.header('authorization') || '';
    const match = /^Bearer ([^\s]{32,512})$/.exec(bearer);
    if (!match) throw new UnauthorizedException('Invalid Muse agent authorization');
    const actualHash = createHash('sha256').update(match[1], 'utf8').digest();
    const expectedHash = Buffer.from(expected, 'hex');
    if (!timingSafeEqual(actualHash, expectedHash)) throw new UnauthorizedException('Invalid Muse agent authorization');
    return true;
  }
}
