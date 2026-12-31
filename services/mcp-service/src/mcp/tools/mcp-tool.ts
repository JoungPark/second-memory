import { ErrorCode, McpError, type Tool } from '@modelcontextprotocol/sdk/types.js';
import type { ZodType } from 'zod/v4';
import type { McpAuthContext } from '../auth/mcp-auth.types';

export type McpToolPayload = Record<string, unknown>;

export interface McpTool<TInput> {
  readonly name: string;
  readonly definition: Tool;
  readonly errorMessage: string;
  parse(input: unknown): TInput;
  run(input: TInput, context: McpAuthContext): Promise<McpToolPayload>;
}

export function parseToolArguments<T>(schema: ZodType<T>, value: unknown, toolName: string): T {
  const result = schema.safeParse(value ?? {});
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'arguments'}: ${issue.message}`)
      .join('; ');
    throw new McpError(ErrorCode.InvalidParams, `Invalid arguments for tool ${toolName}: ${details}`);
  }
  return result.data;
}
