import { Injectable } from '@nestjs/common';
import type { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  CallToolRequestSchema,
  ErrorCode,
  ListToolsRequestSchema,
  McpError,
  type CallToolResult,
  type Tool,
} from '@modelcontextprotocol/sdk/types.js';
import { InternalApiResponseError } from '@second-memory/nest-internal-api';
import { CreateMemoryTool } from './create-memory.tool';
import { SearchMemoriesTool } from './search-memories.tool';
import type { McpTool, McpToolPayload } from './mcp-tool';
import type { McpAuthContext } from '../auth/mcp-auth.types';

interface RegisteredMcpTool {
  readonly definition: Tool;
  readonly errorMessage: string;
  parse(input: unknown): unknown;
  run(input: unknown, context: McpAuthContext): Promise<McpToolPayload>;
}

@Injectable()
export class McpToolsService {
  private readonly tools: RegisteredMcpTool[];
  private readonly toolsByName: Map<string, RegisteredMcpTool>;

  constructor(searchMemories: SearchMemoriesTool, createMemory: CreateMemoryTool) {
    this.tools = [bindTool(searchMemories), bindTool(createMemory)];
    this.toolsByName = new Map(this.tools.map((tool) => [tool.definition.name, tool]));
  }

  register(server: Server, context: McpAuthContext): void {
    server.setRequestHandler(ListToolsRequestSchema, () => ({
      tools: this.tools.map((tool) => tool.definition),
    }));
    server.setRequestHandler(CallToolRequestSchema, async (request): Promise<CallToolResult> => {
      const tool = this.toolsByName.get(request.params.name);
      if (!tool) {
        throw new McpError(ErrorCode.InvalidParams, `Unknown tool: ${request.params.name}`);
      }

      const input = tool.parse(request.params.arguments);
      try {
        const payload = await tool.run(input, context);
        return {
          content: [{ type: 'text', text: JSON.stringify(payload) }],
          structuredContent: payload,
        };
      } catch (error) {
        return {
          isError: true,
          content: [{ type: 'text', text: safeToolError(error, tool.errorMessage) }],
        };
      }
    });
  }
}

function bindTool<T>(tool: McpTool<T>): RegisteredMcpTool {
  return {
    definition: tool.definition,
    errorMessage: tool.errorMessage,
    parse: (input) => tool.parse(input),
    run: (input, context) => tool.run(input as T, context),
  };
}

function safeToolError(error: unknown, fallback: string): string {
  if (error instanceof InternalApiResponseError && error.status === 429 && error.code === 'INSUFFICIENT_CREDITS') {
    return 'Not enough Note credits.';
  }
  return fallback;
}
