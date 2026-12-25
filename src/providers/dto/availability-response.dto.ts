import { ApiProperty } from '@nestjs/swagger';

export class AvailabilityResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  isAvailable: boolean;
}
