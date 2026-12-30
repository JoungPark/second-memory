import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { OAuthIntrospectionResponse } from '@second-memory/shared-types';
import { OAuthIntrospectionDto } from './introspection.dto';
import { OAuthIntrospectionService } from './oauth-introspection.service';

@ApiTags('internal')
@Controller('internal/v1/oauth')
export class OAuthIntrospectionController {
  constructor(private readonly introspection: OAuthIntrospectionService) {}

  @Post('introspect')
  @HttpCode(200)
  @ApiOperation({ summary: 'Introspect an opaque access token' })
  introspect(@Body() body: OAuthIntrospectionDto): Promise<OAuthIntrospectionResponse> {
    return this.introspection.introspect(body.token);
  }
}
