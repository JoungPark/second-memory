import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import type { RequestContext } from '@second-memory/shared-types';
import { InternalRequestContextGuard, ReqContext } from '@second-memory/nest-auth';
import {
  CreateInternalMemoryDto,
  FetchMemoriesByIdsDto,
  SearchMemoriesDto,
  SummaryBySessionDto,
} from './dto/memory.dto';
import { MemoriesService } from './memories.service';

@ApiTags('internal')
@ApiSecurity('x-tenant-id')
@ApiSecurity('x-user-id')
@Controller('internal/v1/memories')
@UseGuards(InternalRequestContextGuard)
export class InternalMemoriesController {
  constructor(private readonly memoriesService: MemoriesService) {}

  @Post()
  @ApiOperation({ summary: 'Create internal memory' })
  create(@ReqContext() context: RequestContext, @Body() body: CreateInternalMemoryDto) {
    return this.memoriesService.createInternalMemory(context, body);
  }

  @Post('summary-by-session')
  @HttpCode(200)
  @ApiOperation({ summary: 'Find a saved summary by session ID' })
  summaryBySession(@ReqContext() context: RequestContext, @Body() body: SummaryBySessionDto) {
    return this.memoriesService.summaryBySession(context, body.sessionId);
  }

  @Post('by-ids')
  @HttpCode(200)
  @ApiOperation({ summary: 'Fetch memories by IDs (internal)' })
  byIds(@ReqContext() context: RequestContext, @Body() body: FetchMemoriesByIdsDto) {
    return this.memoriesService.getMemoriesByIds(context, body);
  }

  @Post('search')
  @ApiOperation({ summary: 'Search memories (internal)' })
  search(@ReqContext() context: RequestContext, @Body() body: SearchMemoriesDto) {
    return this.memoriesService.searchMemories(context, body);
  }
}
