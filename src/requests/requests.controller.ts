import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../common/auth-user';
import { ApiErrors } from '../common/decorators/api-errors.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { NearbyProviderDto, NearbyQueryDto } from '../providers/dto/nearby-providers.dto';
import { CreateRequestDto } from './dto/create-request.dto';
import { ListRequestsDto } from './dto/list-requests.dto';
import { RequestResponseDto } from './dto/request-response.dto';
import { toRequestView } from './request.view';
import { RequestsService } from './requests.service';

@ApiTags('requests')
@ApiBearerAuth()
@Controller('requests')
export class RequestsController {
  constructor(private readonly requests: RequestsService) {}

  @Roles('CUSTOMER')
  @Post()
  @ApiCreatedResponse({ type: RequestResponseDto })
  @ApiErrors(400, 401, 403)
  async create(@CurrentUser() user: AuthUser, @Body() dto: CreateRequestDto) {
    return toRequestView(await this.requests.create(user.id, dto), user);
  }

  @Get()
  @ApiOkResponse({ type: [RequestResponseDto] })
  @ApiErrors(400, 401)
  async list(@CurrentUser() user: AuthUser, @Query() query: ListRequestsDto) {
    const requests = await this.requests.list(user, query);
    return requests.map((request) => toRequestView(request, user));
  }

  @Get(':id')
  @ApiOkResponse({ type: RequestResponseDto })
  @ApiErrors(400, 401, 404)
  async findOne(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return toRequestView(await this.requests.findOne(user, id), user);
  }

  @Roles('CUSTOMER')
  @Get(':id/nearby-providers')
  @ApiOkResponse({ type: [NearbyProviderDto] })
  @ApiErrors(400, 401, 403, 404, 409)
  nearbyProviders(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: NearbyQueryDto,
  ) {
    return this.requests.findNearbyProviders(user, id, query);
  }

  @Roles('PROVIDER')
  @Post(':id/accept')
  @ApiOkResponse({ type: RequestResponseDto })
  @ApiErrors(400, 401, 403, 404, 409)
  @HttpCode(HttpStatus.OK)
  async accept(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return toRequestView(await this.requests.accept(user.id, id), user);
  }

  @Roles('PROVIDER')
  @Post(':id/complete')
  @ApiOkResponse({ type: RequestResponseDto })
  @ApiErrors(400, 401, 403, 404, 409)
  @HttpCode(HttpStatus.OK)
  async complete(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return toRequestView(await this.requests.complete(user, id), user);
  }

  @Roles('CUSTOMER')
  @Post(':id/cancel')
  @ApiOkResponse({ type: RequestResponseDto })
  @ApiErrors(400, 401, 403, 404, 409)
  @HttpCode(HttpStatus.OK)
  async cancel(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return toRequestView(await this.requests.cancel(user, id), user);
  }
}
