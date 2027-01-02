import {
  GMAIL_READONLY_SCOPE,
  GOOGLE_CALENDAR_EVENTS_OWNED_READONLY_SCOPE,
  GOOGLE_CALENDAR_LIST_READONLY_SCOPE,
  type ConnectionSummary,
} from '@second-memory/shared-types';
import { describe, expect, it } from 'vitest';
import { disconnectIntegrationConfirmation } from './integrationDisconnectConfirmation';

const base = {
  id: '00000000-0000-4000-8000-000000000003',
  provider: 'google' as const,
  email: 'alice@example.com',
  status: 'active' as const,
  linkedAt: '2026-12-24T00:00:00.000000Z',
  updatedAt: '2026-12-24T00:00:00.000000Z',
};
const identity = ['openid', 'email'];
const gmailScope = GMAIL_READONLY_SCOPE;
const calendarScopes = [GOOGLE_CALENDAR_LIST_READONLY_SCOPE, GOOGLE_CALENDAR_EVENTS_OWNED_READONLY_SCOPE];

function connection(scopes: string[]): ConnectionSummary {
  return { ...base, scopes: [...identity, ...scopes] };
}

describe('disconnectIntegrationConfirmation', () => {
  it('explains that another granted service stays connected', () => {
    expect(disconnectIntegrationConfirmation(connection([gmailScope, ...calendarScopes]), 'calendar')).toEqual({
      title: 'Disconnect Google Calendar?',
      message:
        'Google Calendar sync stops for alice@example.com and its settings are removed. Gmail stays connected. Captured memories are kept.',
    });

    expect(disconnectIntegrationConfirmation(connection([gmailScope, ...calendarScopes]), 'gmail')).toEqual({
      title: 'Disconnect Gmail?',
      message:
        'Gmail sync stops for alice@example.com and its settings are removed. Google Calendar stays connected. Captured memories are kept.',
    });
  });

  it('states that Google access is revoked when removing the last granted service', () => {
    expect(disconnectIntegrationConfirmation(connection([...calendarScopes]), 'calendar')).toEqual({
      title: 'Disconnect Google Calendar?',
      message:
        "This is the last connected service on alice@example.com, so Second Memory's access to this Google account will be revoked. Google Calendar sync stops and captured memories are kept.",
    });

    expect(disconnectIntegrationConfirmation(connection([gmailScope]), 'gmail')).toEqual({
      title: 'Disconnect Gmail?',
      message:
        "This is the last connected service on alice@example.com, so Second Memory's access to this Google account will be revoked. Gmail sync stops and captured memories are kept.",
    });
  });
});
