import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { requestStatus, RequestStatus } from '../../database/schema';
import { CoordinatesDto } from '../../common/dto/coordinates.dto';

export class RequestResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  /** Not shown to providers for open requests. */
  @ApiPropertyOptional({ format: 'uuid' })
  customerId?: string;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  providerId: string | null;

  pickup: CoordinatesDto;
  destination: CoordinatesDto;

  @ApiProperty({ enum: requestStatus.enumValues })
  status: RequestStatus;

  createdAt: Date;
  updatedAt: Date;
}
