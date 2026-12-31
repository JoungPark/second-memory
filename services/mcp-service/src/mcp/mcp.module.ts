import { Module } from '@nestjs/common';
import { InternalApiModule } from '@second-memory/nest-internal-api';
import { McpAuthGuard } from './auth/mcp-auth.guard';
import { McpAuthService } from './auth/mcp-auth.service';
import { McpIntrospectionClient } from './auth/mcp-introspection.client';
import { McpController } from './mcp.controller';
import { McpService } from './mcp.service';
import { McpMetadataController } from './metadata/mcp-metadata.controller';
import { McpSettings } from './settings/mcp-settings';
import { CreateMemoryTool } from './tools/create-memory.tool';
import { McpMemoryClient } from './tools/mcp-memory.client';
import { McpToolsService } from './tools/mcp-tools.service';
import { SearchMemoriesTool } from './tools/search-memories.tool';

@Module({
  imports: [InternalApiModule],
  controllers: [McpController, McpMetadataController],
  providers: [
    McpSettings,
    McpIntrospectionClient,
    McpAuthService,
    McpAuthGuard,
    McpService,
    McpMemoryClient,
    McpToolsService,
    SearchMemoriesTool,
    CreateMemoryTool,
  ],
})
export class McpModule {}
