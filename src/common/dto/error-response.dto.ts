import { ApiProperty } from '@nestjs/swagger';

export class ErrorResponseDto {
  statusCode: number;

  /** @example Conflict */
  error: string;

  /** One message, or a list of validation errors. */
  @ApiProperty({ oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] })
  message: string | string[];

  path: string;
  timestamp: string;
}
