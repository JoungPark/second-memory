import type { OAuthScope } from '@second-memory/shared-types';

export const SEARCH_MEMORIES_TOOL = { name: 'search_memories', scope: 'memories:read' } as const;
export const CREATE_MEMORY_TOOL = { name: 'create_memory', scope: 'memories:write' } as const;

export const MCP_TOOL_SCOPES = {
  [SEARCH_MEMORIES_TOOL.name]: SEARCH_MEMORIES_TOOL.scope,
  [CREATE_MEMORY_TOOL.name]: CREATE_MEMORY_TOOL.scope,
} as const satisfies Record<string, OAuthScope>;

export function requiredScopesForBody(body: unknown): OAuthScope[] {
  const messages = Array.isArray(body) ? body : [body];
  const scopes = new Set<OAuthScope>();
  for (const message of messages) {
    if (!message || typeof message !== 'object') continue;
    const { method, params } = message as { method?: unknown; params?: unknown };
    if (method !== 'tools/call' || !params || typeof params !== 'object') continue;
    const name = (params as { name?: unknown }).name;
    if (typeof name !== 'string') continue;
    const scope = MCP_TOOL_SCOPES[name as keyof typeof MCP_TOOL_SCOPES];
    if (scope) scopes.add(scope);
  }
  return [...scopes];
}
