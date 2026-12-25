import { Controller, Get, Inject, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { sql } from 'drizzle-orm';
import { ApiErrors } from '../common/decorators/api-errors.decorator';
import { describeError } from '../common/db-errors';
import { Public } from '../common/decorators/public.decorator';
import { Database, DRIZZLE } from '../database/database.module';
import { HealthResponseDto } from './health-response.dto';

@ApiTags('health')
@Controller('health')
export class HealthController {
  private readonly logger = new Logger(HealthController.name);

  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  @Public()
  @Get()
  @ApiOkResponse({ type: HealthResponseDto })
  @ApiErrors(503)
  async check(): Promise<HealthResponseDto> {
    try {
      await this.db.execute(sql`SELECT 1`);
    } catch (error) {
      this.logger.error({ ...describeError(error), msg: 'Health check failed' });
      throw new ServiceUnavailableException('Database unavailable');
    }
    return { status: 'ok' };
  }
}
