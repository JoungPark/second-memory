import { Body, Controller, Get, HttpCode, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { RequestContext } from '@second-memory/shared-types';
import { ReqContext, UserServiceAuthGuard } from '@second-memory/nest-auth';
import { CreateMemoryDto, ListMemoriesQueryDto, ExternalSearchMemoriesDto } from './dto/memory.dto';
import { MemoriesService } from './memories.service';

@ApiTags('memories')
@ApiBearerAuth('firebase')
@Controller('v1/memories')
@UseGuards(UserServiceAuthGuard)
export class MemoriesController {
  constructor(private readonly memoriesService: MemoriesService) {}

  @Post()
  @ApiOperation({ summary: 'Create memory' })
  create(@ReqContext() context: RequestContext, @Body() body: CreateMemoryDto) {
    return this.memoriesService.createMemory(context, body);
  }

  @Get()
  @ApiOperation({ summary: 'List memories' })
  list(@ReqContext() context: RequestContext, @Query() query: ListMemoriesQueryDto) {
    return this.memoriesService.listMemories(context, query);
  }

  @Post('search')
  @HttpCode(200)
  @ApiOperation({ summary: 'Search memories' })
  search(@ReqContext() context: RequestContext, @Body() body: ExternalSearchMemoriesDto) {
    return this.memoriesService.searchExternalMemories(context, {
      query: body.query,
      topK: body.topK ?? 20,
    });
  }
}
