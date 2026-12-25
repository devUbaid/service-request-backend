import { Body, Controller, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../common/auth-user';
import { ApiErrors } from '../common/decorators/api-errors.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { CoordinatesDto } from '../common/dto/coordinates.dto';
import { AvailabilityResponseDto } from './dto/availability-response.dto';
import { UpdateAvailabilityDto } from './dto/update-availability.dto';
import { ProvidersService } from './providers.service';

@ApiTags('providers')
@ApiBearerAuth()
@Controller('providers')
export class ProvidersController {
  constructor(private readonly providers: ProvidersService) {}

  @Roles('PROVIDER')
  @Patch('me/availability')
  @ApiOkResponse({ type: AvailabilityResponseDto })
  @ApiErrors(400, 401, 403)
  setAvailability(@CurrentUser() user: AuthUser, @Body() dto: UpdateAvailabilityDto) {
    return this.providers.setAvailability(user.id, dto.isAvailable);
  }

  @Roles('PROVIDER')
  @Patch('me/location')
  @ApiOkResponse({ type: CoordinatesDto })
  @ApiErrors(400, 401, 403)
  setLocation(@CurrentUser() user: AuthUser, @Body() dto: CoordinatesDto) {
    return this.providers.setLocation(user.id, dto);
  }
}
