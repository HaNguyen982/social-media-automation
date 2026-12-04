import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { InternalApiKeyGuard } from '../auth/internal-api-key.guard';
import { MuseJob, MuseJobSchema } from './muse-job.schema';
import { MuseAgentGuard, MusePocEnabledGuard } from './muse-agent.guard';
import { MusePocController } from './muse-poc.controller';
import { MusePocService } from './muse-poc.service';

@Module({
  imports: [MongooseModule.forFeature([{ name: MuseJob.name, schema: MuseJobSchema }])],
  controllers: [MusePocController],
  providers: [MusePocService, MusePocEnabledGuard, MuseAgentGuard, InternalApiKeyGuard],
})
export class MusePocModule {}
