
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';

import {
  PublishingLog,
  PublishingLogSchema,
} from './schemas/publishing-log.schema';

import { PublishingLogsService } from './publishing-logs.service';
import { PublishingLogsController } from './publishing-logs.controller';
import { InternalApiKeyGuard } from '../auth/internal-api-key.guard';

@Module({
  imports: [
    MongooseModule.forFeature([
      {
        name: PublishingLog.name,
        schema: PublishingLogSchema,
      },
    ]),
  ],
  controllers: [PublishingLogsController],
  providers: [PublishingLogsService, InternalApiKeyGuard],
  exports: [PublishingLogsService],
})
export class PublishingLogsModule {}
