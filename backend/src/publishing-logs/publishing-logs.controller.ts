
import {
  Body,
  Controller,
  Get,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';

import { PublishingLogsService } from './publishing-logs.service';
import { CreatePublishingLogDto } from './dto/create-publishing-log.dto';
import { InternalApiKeyGuard } from '../auth/internal-api-key.guard';

@UseGuards(InternalApiKeyGuard)
@Controller('api')
export class PublishingLogsController {
  constructor(
    private readonly publishingLogsService: PublishingLogsService,
  ) {}

  @Post('publishing-logs')
  async create(@Body() dto: CreatePublishingLogDto) {
    return this.publishingLogsService.create(dto);
  }

  @Get('publishing-history')
  history(@Query('mode') mode?: string) {
    return this.publishingLogsService.history(mode);
  }
}
