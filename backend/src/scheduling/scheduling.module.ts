import { Body, Controller, Delete, Get, Module, Param, Post, UseGuards } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { IsDateString, IsEnum, IsMongoId, IsOptional, IsString, MaxLength } from 'class-validator';
import { InternalApiKeyGuard } from '../auth/internal-api-key.guard';
import { ContentsModule } from '../contents/contents.module';
import { PublishingLogsModule } from '../publishing-logs/publishing-logs.module';
import { JobKind, ScheduledJob, ScheduledJobSchema } from './schedule.schema';
import { SchedulingService } from './scheduling.service';

class ScheduleDto {
  @IsEnum(JobKind)
  kind!: JobKind;

  @IsDateString({ strict: true })
  runAt!: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  topic?: string;

  @IsOptional()
  @IsMongoId()
  contentId?: string;
}

@UseGuards(InternalApiKeyGuard)
@Controller('api/schedules')
export class SchedulingController {
  constructor(private readonly scheduling: SchedulingService) {}

  @Get()
  list() { return this.scheduling.list(); }

  @Post()
  schedule(@Body() body: ScheduleDto) { return this.scheduling.schedule(body); }

  @Post('run-due')
  runDue() { return this.scheduling.runDue(); }

  @Delete(':id')
  cancel(@Param('id') id: string) { return this.scheduling.cancel(id); }
}

@Module({
  imports: [ContentsModule, PublishingLogsModule,
    MongooseModule.forFeature([{ name: ScheduledJob.name, schema: ScheduledJobSchema }])],
  providers: [SchedulingService, InternalApiKeyGuard],
  controllers: [SchedulingController],
})
export class SchedulingModule {}
