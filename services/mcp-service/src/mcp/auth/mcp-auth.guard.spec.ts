import type { ExecutionContext } from '@nestjs/common';
import type { McpAuthService } from './mcp-auth.service';
import { McpAuthGuard } from './mcp-auth.guard';
import type { AuthenticatedMcpRequest, McpAuthContext } from './mcp-auth.types';
import type { McpSettings } from '../settings/mcp-settings';

describe('McpAuthGuard', () => {
  it('attaches identity from the validated token and ignores identity fields in tool input', async () => {
    const context: McpAuthContext = {
      userId: 'user-a',
      tenantId: 'tenant-a',
      clientId: 'client-a',
      scopes: ['memories:read'],
      resource: 'https://mcp.example.test/mcp',
      expiresAt: '2027-01-01T00:00:00.000Z',
    };
    const authenticate = jest.fn().mockResolvedValue(context);
    const guard = new McpAuthGuard(
      { authenticate } as unknown as McpAuthService,
      { resourceMetadataUrl: 'https://mcp.example.test/.well-known/oauth-protected-resource/mcp' } as McpSettings,
    );
    const request = {
      headers: { authorization: 'Bearer valid-token' },
      body: {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'search_memories', arguments: { userId: 'attacker', tenantId: 'attacker' } },
      },
    } as unknown as AuthenticatedMcpRequest;
    const response = { setHeader: jest.fn() };
    const executionContext = {
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => response,
      }),
    } as unknown as ExecutionContext;

    await expect(guard.canActivate(executionContext)).resolves.toBe(true);
    expect(authenticate).toHaveBeenCalledWith('valid-token');
    expect(request.mcpAuth).toEqual(context);
    expect(response.setHeader).not.toHaveBeenCalled();
  });
});
