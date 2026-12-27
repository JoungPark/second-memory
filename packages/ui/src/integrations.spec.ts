import {
  GMAIL_READONLY_SCOPE,
  GOOGLE_CALENDAR_EVENTS_OWNED_READONLY_SCOPE,
  GOOGLE_CALENDAR_LIST_READONLY_SCOPE,
  type ConnectionSummary,
} from '@second-memory/shared-types';
import { describe, expect, it } from 'vitest';
import { connectionsForIntegration } from './integrations';

const base = {
  provider: 'google' as const,
  status: 'active' as const,
  linkedAt: '2026-12-24T00:00:00.000000Z',
  updatedAt: '2026-12-24T00:00:00.000000Z',
};

const gmailOnly: ConnectionSummary = {
  ...base,
  id: 'gmail-only',
  email: 'gmail@example.com',
  scopes: ['openid', 'email', GMAIL_READONLY_SCOPE],
};
const calendarOnly: ConnectionSummary = {
  ...base,
  id: 'calendar-only',
  email: 'calendar@example.com',
  scopes: ['openid', 'email', GOOGLE_CALENDAR_LIST_READONLY_SCOPE, GOOGLE_CALENDAR_EVENTS_OWNED_READONLY_SCOPE],
};
const both: ConnectionSummary = {
  ...base,
  id: 'both',
  email: 'both@example.com',
  scopes: [
    'openid',
    'email',
    GMAIL_READONLY_SCOPE,
    GOOGLE_CALENDAR_LIST_READONLY_SCOPE,
    GOOGLE_CALENDAR_EVENTS_OWNED_READONLY_SCOPE,
  ],
};

describe('connectionsForIntegration', () => {
  it('filters connections by the scopes required for Gmail or Calendar', () => {
    const connections = [gmailOnly, calendarOnly, both];

    expect(connectionsForIntegration(connections, 'gmail').map((connection) => connection.id)).toEqual([
      'gmail-only',
      'both',
    ]);
    expect(connectionsForIntegration(connections, 'calendar').map((connection) => connection.id)).toEqual([
      'calendar-only',
      'both',
    ]);
  });

  it('excludes connections missing any required Calendar scope', () => {
    const partialCalendar: ConnectionSummary = {
      ...base,
      id: 'partial',
      email: 'partial@example.com',
      scopes: ['openid', 'email', GOOGLE_CALENDAR_LIST_READONLY_SCOPE],
    };

    expect(connectionsForIntegration([partialCalendar], 'calendar')).toEqual([]);
  });
});
