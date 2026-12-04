
import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { Connection } from 'mongoose';

@Controller('api/health')
export class HealthController {
  constructor(@InjectConnection() private readonly connection: Connection) {}

  @Get()
  checkHealth() {
    return {
      success: true,
      message: 'Social Media Content API is running',
      timestamp: new Date().toISOString(),
    };
  }

  @Get('ready')
  async checkReadiness() {
    if (this.connection.readyState !== 1 || !this.connection.db) throw new ServiceUnavailableException('MongoDB chưa sẵn sàng.');
    try {
      await this.connection.db.admin().ping({ timeoutMS: 2500 });
      return { success: true };
    } catch {
      throw new ServiceUnavailableException('MongoDB chưa sẵn sàng.');
    }
  }
}
