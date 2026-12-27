import { Body, Controller, Delete, HttpCode, Param, ParseUUIDPipe, Post, Put, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import type {
  RequestContext,
  UpdateInternalMemoryRequest,
  UpdateInternalMemoryResponse,
} from '@second-memory/shared-types';
import { InternalRequestContextGuard, ReqContext } from '@second-memory/nest-auth';
import {
  CreateInternalMemoryDto,
  FetchMemoriesByIdsDto,
  SearchMemoriesDto,
  SummaryBySessionDto,
  UpdateInternalMemoryDto,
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

  @Put(':memoryId')
  @ApiOperation({ summary: 'Update internal memory' })
  update(
    @ReqContext() context: RequestContext,
    @Param('memoryId', ParseUUIDPipe) memoryId: string,
    @Body() body: UpdateInternalMemoryDto,
  ): Promise<UpdateInternalMemoryResponse> {
    const request: UpdateInternalMemoryRequest = body;
    return this.memoriesService.updateInternalMemory(context, memoryId, request);
  }

  @Delete(':memoryId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete internal memory' })
  async remove(
    @ReqContext() context: RequestContext,
    @Param('memoryId', ParseUUIDPipe) memoryId: string,
  ): Promise<void> {
    await this.memoriesService.deleteInternalMemory(context, memoryId);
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
