import { IsNumber, Max, Min } from 'class-validator';

export class CoordinatesDto {
  /** @example 17.3297 */
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(-90)
  @Max(90)
  lat: number;

  /** @example 76.8343 */
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(-180)
  @Max(180)
  lng: number;
}
