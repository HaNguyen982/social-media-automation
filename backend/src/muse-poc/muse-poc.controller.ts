import { ArgumentsHost, BadRequestException, Body, Catch, Controller, ExceptionFilter, Get, HttpException, Param, Post, StreamableFile, UploadedFile, UseFilters, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { InternalApiKeyGuard } from '../auth/internal-api-key.guard';
import { ClaimMuseJobDto, CompleteMuseJobDto, CreateMuseJobDto, FailMuseJobDto } from './muse-poc.dto';
import { MuseAgentGuard, MusePocEnabledGuard } from './muse-agent.guard';
import { MAX_VIDEO_BYTES, MusePocService, type MuseUploadFile } from './muse-poc.service';

class UploadMuseResultDto {
  @IsString() @MinLength(36) @MaxLength(36) claimId!: string;
  @IsString() @MaxLength(200000) result!: string;
}

@Catch()
class MuseUploadExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    if (exception instanceof HttpException) {
      response.status(exception.getStatus()).json(exception.getResponse());
      return;
    }
    const code = typeof exception === 'object' && exception !== null && 'code' in exception
      ? String(exception.code) : '';
    const status = code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    response.status(status).json({ statusCode: status, message: status === 413 ? 'Upload exceeds maximum size' : 'Invalid multipart upload' });
  }
}

@Controller('api/muse')
export class MusePocController {
  constructor(private readonly service: MusePocService) {}

  @Post('jobs')
  @UseGuards(MusePocEnabledGuard, InternalApiKeyGuard)
  create(@Body() body: CreateMuseJobDto) { return this.service.create(body); }

  @Post('jobs/claim')
  @UseGuards(MusePocEnabledGuard, MuseAgentGuard)
  async claim(@Body() body: ClaimMuseJobDto) {
    const job = await this.service.claim(body.type);
    return job ? { job } : { job: null };
  }

  @Get('jobs/:jobId')
  @UseGuards(MusePocEnabledGuard, InternalApiKeyGuard)
  get(@Param('jobId') jobId: string) { return this.service.get(jobId); }

  @Get('jobs/:jobId/media')
  @UseGuards(MusePocEnabledGuard, InternalApiKeyGuard)
  async media(@Param('jobId') jobId: string) {
    const media = await this.service.media(jobId);
    return new StreamableFile(media.stream, { type: media.mimeType, length: media.size });
  }

  @Post('jobs/:jobId/result')
  @UseGuards(MusePocEnabledGuard, MuseAgentGuard)
  complete(@Param('jobId') id: string, @Body() body: CompleteMuseJobDto) { return this.service.complete(id, body.claimId, body.result); }

  @Post('jobs/:jobId/fail')
  @UseGuards(MusePocEnabledGuard, MuseAgentGuard)
  fail(@Param('jobId') id: string, @Body() body: FailMuseJobDto) { return this.service.fail(id, body.claimId, body.code, body.message); }

  @Post('jobs/:jobId/upload')
  @UseGuards(MusePocEnabledGuard, MuseAgentGuard)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_VIDEO_BYTES } }))
  @UseFilters(MuseUploadExceptionFilter)
  upload(@Param('jobId') id: string, @Body() body: UploadMuseResultDto, @UploadedFile() file: MuseUploadFile) {
    let result: Record<string, unknown>;
    try { result = JSON.parse(body.result) as Record<string, unknown>; } catch { throw new BadRequestException('result must be valid JSON'); }
    if (file?.size > MAX_VIDEO_BYTES) throw new BadRequestException('Upload exceeds maximum size');
    return this.service.upload(id, body.claimId, result, file);
  }
}
