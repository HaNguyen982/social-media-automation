
import {
  Body,
  Controller,
  Post,
  UseGuards,
} from '@nestjs/common';

import { PublishingLogsService } from './publishing-logs.service';
import { CreatePublishingLogDto } from './dto/create-publishing-log.dto';
import { InternalApiKeyGuard } from '../auth/internal-api-key.guard';

@Controller('api/publishing-logs')
export class PublishingLogsController {
  constructor(
    private readonly publishingLogsService: PublishingLogsService,
  ) {}

  @UseGuards(InternalApiKeyGuard)
  @Post()
  async create(@Body() dto: CreatePublishingLogDto) {
    return this.publishingLogsService.create(dto);
  }
}
