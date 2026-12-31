import { Injectable, Logger } from '@nestjs/common';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Response } from 'express';
import type { AuthenticatedMcpRequest } from './auth/mcp-auth.types';
import { McpToolsService } from './tools/mcp-tools.service';

@Injectable()
export class McpService {
  private readonly logger = new Logger(McpService.name);

  constructor(private readonly tools: McpToolsService) {}

  async handleRequest(request: AuthenticatedMcpRequest, response: Response): Promise<void> {
    if (!request.mcpAuth) {
      response.status(500).json(internalError());
      return;
    }

    const server = new Server({ name: 'second-memory', version: '0.1.0' }, { capabilities: { tools: {} } });
    this.tools.register(server, request.mcpAuth);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

    let closed = false;
    const close = async () => {
      if (closed) return;
      closed = true;
      await server.close();
    };
    response.once('close', () => {
      void close().catch(() => undefined);
    });

    try {
      await server.connect(transport);
      await transport.handleRequest(request, response, request.body);
    } catch {
      this.logger.error('MCP request failed');
      if (!response.headersSent) {
        response.status(500).json(internalError());
      }
    } finally {
      await close();
    }
  }
}

function internalError() {
  return {
    jsonrpc: '2.0',
    error: { code: -32603, message: 'Internal server error' },
    id: null,
  };
}
