import type { OAuthScope } from '@second-memory/client-sdk';

type ScopeDescription = {
  label: string;
  description: string;
};

const SCOPE_DESCRIPTIONS: Record<OAuthScope, ScopeDescription> = {
  'memories:read': {
    label: 'Read memories',
    description: 'Read the memories saved in your Second Memory account.',
  },
  'memories:write': {
    label: 'Save memories',
    description: 'Save new memories to your Second Memory account.',
  },
};

export function describeOAuthScope(scope: string): ScopeDescription {
  return SCOPE_DESCRIPTIONS[scope as OAuthScope] ?? { label: scope, description: scope };
}
