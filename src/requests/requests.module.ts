import { Module } from '@nestjs/common';
import { ProvidersModule } from '../providers/providers.module';
import { RequestsController } from './requests.controller';
import { RequestsService } from './requests.service';

@Module({
  imports: [ProvidersModule],
  controllers: [RequestsController],
  providers: [RequestsService],
})
export class RequestsModule {}
