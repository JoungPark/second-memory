import { Controller, Delete, Get, HttpCode, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { McpAuthGuard } from './auth/mcp-auth.guard';
import type { AuthenticatedMcpRequest } from './auth/mcp-auth.types';
import { McpService } from './mcp.service';

@Controller('mcp')
export class McpController {
  constructor(private readonly mcp: McpService) {}

  @Post()
  @UseGuards(McpAuthGuard)
  async handle(@Req() request: Request, @Res() response: Response): Promise<void> {
    await this.mcp.handleRequest(request as AuthenticatedMcpRequest, response);
  }

  @Get()
  @HttpCode(405)
  rejectGet(@Res({ passthrough: true }) response: Response) {
    return methodNotAllowed(response);
  }

  @Delete()
  @HttpCode(405)
  rejectDelete(@Res({ passthrough: true }) response: Response) {
    return methodNotAllowed(response);
  }
}

function methodNotAllowed(response: Response) {
  response.setHeader('Allow', 'POST');
  return {
    jsonrpc: '2.0',
    error: { code: -32000, message: 'Method not allowed' },
    id: null,
  };
}
