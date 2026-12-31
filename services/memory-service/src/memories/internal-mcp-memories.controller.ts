import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import type { CreateMcpMemoryRequest, SearchMcpMemoriesRequest, RequestContext } from '@second-memory/shared-types';
import { InternalRequestContextGuard, ReqContext } from '@second-memory/nest-auth';
import { CreateMcpMemoryDto, SearchMcpMemoriesDto } from './dto/mcp-memory.dto';
import { MemoriesService } from './memories.service';

@ApiTags('internal')
@ApiSecurity('x-tenant-id')
@ApiSecurity('x-user-id')
@Controller('internal/v1/mcp/memories')
@UseGuards(InternalRequestContextGuard)
export class InternalMcpMemoriesController {
  constructor(private readonly memoriesService: MemoriesService) {}

  @Post()
  @ApiOperation({ summary: 'Create a note for an MCP client' })
  create(@ReqContext() context: RequestContext, @Body() body: CreateMcpMemoryDto) {
    const request: CreateMcpMemoryRequest = body;
    return this.memoriesService.createMcpMemory(context, request);
  }

  @Post('search')
  @HttpCode(200)
  @ApiOperation({ summary: 'Search memories for an MCP client' })
  search(@ReqContext() context: RequestContext, @Body() body: SearchMcpMemoriesDto) {
    const request: SearchMcpMemoriesRequest = body;
    return this.memoriesService.searchMcpMemories(context, request);
  }
}
