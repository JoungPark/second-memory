import {
  GMAIL_READONLY_SCOPE,
  GOOGLE_CALENDAR_EVENTS_OWNED_READONLY_SCOPE,
  GOOGLE_CALENDAR_LIST_READONLY_SCOPE,
  type CalendarSyncResponse,
  type ConnectionSummary,
  type SelectableCalendar,
} from '@second-memory/client-sdk';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { AnchorHTMLAttributes, MouseEvent, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  useConnections: vi.fn(),
  useCalendarConnection: vi.fn(),
  useCredits: vi.fn(),
}));

vi.mock('next/link', async () => {
  const React = await import('react');
  type LinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; children?: ReactNode };
  return {
    default: React.forwardRef<HTMLAnchorElement, LinkProps>(function Link({ href, children, onClick, ...props }, ref) {
      return React.createElement(
        'a',
        {
          ...props,
          href,
          ref,
          onClick: (event: MouseEvent<HTMLAnchorElement>) => {
            onClick?.(event);
            event.preventDefault();
          },
        },
        children,
      );
    }),
  };
});

vi.mock('@second-memory/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@second-memory/ui')>();
  return {
    ...actual,
    useConnections: mocks.useConnections,
    useCalendarConnection: mocks.useCalendarConnection,
    useCredits: mocks.useCredits,
  };
});

import { IntegrationsScreen } from './IntegrationsScreen';

const base = {
  provider: 'google' as const,
  status: 'active' as const,
  linkedAt: '2026-12-24T00:00:00.000000Z',
  updatedAt: '2026-12-24T00:00:00.000000Z',
};

const gmailOnly: ConnectionSummary = {
  ...base,
  id: '00000000-0000-4000-8000-000000000031',
  email: 'gmail@example.com',
  scopes: ['openid', 'email', GMAIL_READONLY_SCOPE],
};
const calendarOnly: ConnectionSummary = {
  ...base,
  id: '00000000-0000-4000-8000-000000000032',
  email: 'calendar@example.com',
  scopes: ['openid', 'email', GOOGLE_CALENDAR_LIST_READONLY_SCOPE, GOOGLE_CALENDAR_EVENTS_OWNED_READONLY_SCOPE],
};
const both: ConnectionSummary = {
  ...base,
  id: '00000000-0000-4000-8000-000000000033',
  email: 'both@example.com',
  scopes: [
    'openid',
    'email',
    GMAIL_READONLY_SCOPE,
    GOOGLE_CALENDAR_LIST_READONLY_SCOPE,
    GOOGLE_CALENDAR_EVENTS_OWNED_READONLY_SCOPE,
  ],
};

const primaryOption: SelectableCalendar = {
  id: 'alice@example.com',
  summary: 'alice@example.com',
  timeZone: 'Europe/Berlin',
  primary: true,
  selected: true,
};
const workOption: SelectableCalendar = {
  id: 'work@group.calendar.google.com',
  summary: 'Work',
  timeZone: 'UTC',
  primary: false,
  selected: false,
};

function connectionsState(overrides: Record<string, unknown> = {}) {
  return {
    connections: [gmailOnly, calendarOnly, both],
    loading: false,
    error: null,
    starting: false,
    disconnectingId: null,
    disconnecting: [],
    isDisconnecting: vi.fn(() => false),
    syncingId: null,
    syncError: null,
    refresh: vi.fn(),
    startConnection: vi.fn(),
    disconnectIntegration: vi.fn().mockResolvedValue(true),
    markNeedsReauth: vi.fn(),
    syncConnection: vi.fn(),
    ...overrides,
  };
}

function calendarHookState(overrides: Record<string, unknown> = {}) {
  return {
    pickerOpen: false,
    calendars: [] as SelectableCalendar[],
    selectedIds: new Set<string>(),
    loadingCalendars: false,
    saving: false,
    syncing: false,
    saved: false,
    error: null as string | null,
    openPicker: vi.fn(),
    closePicker: vi.fn(),
    toggleCalendar: vi.fn(),
    saveSelection: vi.fn().mockResolvedValue(true),
    syncNow: vi.fn().mockResolvedValue(null),
    ...overrides,
  };
}

function section(name: 'Gmail' | 'Google Calendar'): HTMLElement {
  return screen.getByRole('heading', { name }).closest('section') as HTMLElement;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.useConnections.mockReturnValue(connectionsState());
  mocks.useCalendarConnection.mockImplementation(() => calendarHookState());
  mocks.useCredits.mockReturnValue({ refresh: vi.fn() });
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

describe('IntegrationsScreen', () => {
  it('filters Gmail and Calendar connections by scope and starts the matching Google flow', () => {
    const state = connectionsState();
    mocks.useConnections.mockReturnValue(state);
    const calendar = calendarHookState();
    mocks.useCalendarConnection.mockReturnValue(calendar);
    render(<IntegrationsScreen result={null} />);

    const gmail = section('Gmail');
    const calendarSection = section('Google Calendar');
    expect(within(gmail).getByText('gmail@example.com')).toBeTruthy();
    expect(within(gmail).getByText('both@example.com')).toBeTruthy();
    expect(within(gmail).queryByText('calendar@example.com')).toBeNull();
    expect(within(calendarSection).getByText('calendar@example.com')).toBeTruthy();
    expect(within(calendarSection).getByText('both@example.com')).toBeTruthy();
    expect(within(calendarSection).queryByText('gmail@example.com')).toBeNull();
    expect(screen.getByText(/Each service can be disconnected on its own/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Connect Gmail' }));
    expect(state.startConnection).toHaveBeenNthCalledWith(1, undefined, 'gmail');
    fireEvent.click(screen.getByRole('button', { name: 'Connect Google Calendar' }));
    expect(state.startConnection).toHaveBeenNthCalledWith(2, undefined, 'calendar');
    expect(mocks.useCalendarConnection).toHaveBeenCalledWith(calendarOnly.id, state.markNeedsReauth);

    fireEvent.click(within(calendarSection).getAllByRole('button', { name: 'Choose calendars' })[0]!);
    expect(calendar.openPicker).toHaveBeenCalledTimes(1);
  });

  it('confirms per-service disconnect, names the remaining service, and calls disconnectIntegration', async () => {
    const state = connectionsState();
    mocks.useConnections.mockReturnValue(state);
    render(<IntegrationsScreen result={null} />);

    const gmail = section('Gmail');
    fireEvent.click(within(gmail).getByRole('button', { name: 'Disconnect Gmail for both@example.com' }));
    let dialog = screen.getByRole('dialog', { name: 'Disconnect Gmail?' });
    expect(
      within(dialog).getByText(
        'Gmail sync stops for both@example.com and its settings are removed. Google Calendar stays connected. Captured memories are kept.',
      ),
    ).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(state.disconnectIntegration).not.toHaveBeenCalled();

    const calendarSection = section('Google Calendar');
    fireEvent.click(
      within(calendarSection).getByRole('button', { name: 'Disconnect Google Calendar for both@example.com' }),
    );
    dialog = screen.getByRole('dialog', { name: 'Disconnect Google Calendar?' });
    expect(
      within(dialog).getByText(
        'Google Calendar sync stops for both@example.com and its settings are removed. Gmail stays connected. Captured memories are kept.',
      ),
    ).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Disconnect' }));
    await waitFor(() => expect(state.disconnectIntegration).toHaveBeenCalledWith(both.id, 'calendar'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('states that Google access is revoked when disconnecting the last service', async () => {
    const state = connectionsState({ connections: [calendarOnly] });
    mocks.useConnections.mockReturnValue(state);
    render(<IntegrationsScreen result={null} />);

    const calendarSection = section('Google Calendar');
    fireEvent.click(
      within(calendarSection).getByRole('button', { name: 'Disconnect Google Calendar for calendar@example.com' }),
    );
    const dialog = screen.getByRole('dialog', { name: 'Disconnect Google Calendar?' });
    expect(
      within(dialog).getByText(
        "This is the last connected service on calendar@example.com, so Second Memory's access to this Google account will be revoked. Google Calendar sync stops and captured memories are kept.",
      ),
    ).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Disconnect' }));
    await waitFor(() => expect(state.disconnectIntegration).toHaveBeenCalledWith(calendarOnly.id, 'calendar'));
  });

  it('shows the disconnecting state in the confirmation while a per-service disconnect is pending', () => {
    mocks.useConnections.mockReturnValue(connectionsState());
    const { rerender } = render(<IntegrationsScreen result={null} />);

    const calendarSection = section('Google Calendar');
    fireEvent.click(
      within(calendarSection).getByRole('button', { name: 'Disconnect Google Calendar for both@example.com' }),
    );
    expect(screen.getByRole('dialog', { name: 'Disconnect Google Calendar?' })).toBeTruthy();

    mocks.useConnections.mockReturnValue(
      connectionsState({
        disconnecting: [{ connectionId: both.id, integration: 'calendar' }],
        isDisconnecting: vi.fn(
          (connectionId: string, integration: string) => connectionId === both.id && integration === 'calendar',
        ),
      }),
    );
    rerender(<IntegrationsScreen result={null} />);

    const dialog = screen.getByRole('dialog', { name: 'Disconnect Google Calendar?' });
    expect((within(dialog).getByRole('button', { name: 'Disconnecting…' }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(dialog).getByRole('button', { name: 'Cancel' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('shows integration-aware OAuth callback notices', () => {
    const { rerender } = render(<IntegrationsScreen result="connected" integration="calendar" />);
    expect(screen.getByText('Google Calendar connected.')).toBeTruthy();

    rerender(<IntegrationsScreen result="missing_scope" integration="calendar" />);
    expect(screen.getByRole('alert').textContent).toContain('Google Calendar permissions were not granted');

    rerender(<IntegrationsScreen result="reconnected" integration={null} />);
    expect(screen.getByText('Gmail reconnected.')).toBeTruthy();
  });

  it('renders the calendar picker, toggles and saves selections, and reports saved state', () => {
    const calendar = calendarHookState({
      pickerOpen: true,
      calendars: [primaryOption, workOption],
      selectedIds: new Set([primaryOption.id]),
    });
    mocks.useConnections.mockReturnValue(connectionsState({ connections: [calendarOnly] }));
    mocks.useCalendarConnection.mockReturnValue(calendar);
    const { rerender } = render(<IntegrationsScreen result={null} />);

    const calendarSection = section('Google Calendar');
    const primaryChecked = within(calendarSection).getByRole('checkbox', {
      name: /alice@example.com/,
    }) as HTMLInputElement;
    const workChecked = within(calendarSection).getByRole('checkbox', { name: /Work/ }) as HTMLInputElement;
    expect(primaryChecked.checked).toBe(true);
    expect(workChecked.checked).toBe(false);
    expect(within(calendarSection).getByText('Primary')).toBeTruthy();

    fireEvent.click(workChecked);
    expect(calendar.toggleCalendar).toHaveBeenCalledWith(workOption.id);
    fireEvent.click(within(calendarSection).getByRole('button', { name: 'Save selection' }));
    expect(calendar.saveSelection).toHaveBeenCalledTimes(1);
    fireEvent.click(within(calendarSection).getByRole('button', { name: 'Cancel' }));
    expect(calendar.closePicker).toHaveBeenCalledTimes(1);

    mocks.useCalendarConnection.mockReturnValue(calendarHookState({ saved: true }));
    rerender(<IntegrationsScreen result={null} />);
    expect(screen.getByText('Calendar selection saved.')).toBeTruthy();
  });

  it('disables calendar actions while loading calendars or saving', () => {
    const loading = calendarHookState({ pickerOpen: true, loadingCalendars: true });
    mocks.useConnections.mockReturnValue(connectionsState({ connections: [calendarOnly] }));
    mocks.useCalendarConnection.mockReturnValue(loading);
    const { rerender } = render(<IntegrationsScreen result={null} />);

    let calendarSection = section('Google Calendar');
    expect(within(calendarSection).getByText('Loading calendars…')).toBeTruthy();
    expect((within(calendarSection).getByRole('button', { name: 'Loading…' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect((within(calendarSection).getByRole('button', { name: 'Sync now' }) as HTMLButtonElement).disabled).toBe(
      true,
    );

    mocks.useCalendarConnection.mockReturnValue(
      calendarHookState({
        pickerOpen: true,
        calendars: [primaryOption],
        selectedIds: new Set([primaryOption.id]),
        saving: true,
      }),
    );
    rerender(<IntegrationsScreen result={null} />);
    calendarSection = section('Google Calendar');
    expect(
      (within(calendarSection).getByRole('checkbox', { name: /alice@example.com/ }) as HTMLInputElement).disabled,
    ).toBe(true);
    expect((within(calendarSection).getByRole('button', { name: 'Saving…' }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(calendarSection).getByRole('button', { name: 'Cancel' }) as HTMLButtonElement).disabled).toBe(true);
    expect(
      (
        within(calendarSection).getByRole('button', {
          name: 'Disconnect Google Calendar for calendar@example.com',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);

    mocks.useCalendarConnection.mockReturnValue(calendarHookState({ syncing: true }));
    rerender(<IntegrationsScreen result={null} />);
    calendarSection = section('Google Calendar');
    expect((within(calendarSection).getByRole('button', { name: 'Syncing…' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(
      (within(calendarSection).getByRole('button', { name: 'Choose calendars' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('shows calendar sync notices, per-calendar results, remaining work, and new memory links', async () => {
    const response: CalendarSyncResponse = {
      connectionId: calendarOnly.id,
      calendars: [
        {
          calendarId: primaryOption.id,
          summary: primaryOption.summary,
          status: 'completed',
          created: 1,
          updated: 0,
          removed: 0,
          unchanged: 2,
          remaining: 0,
          captured: [
            {
              memoryId: 'memory-1',
              title: 'Project review',
              startAt: '2026-12-29T09:00:00.000Z',
              preview: 'Project review preview',
              sourceUrl: 'https://calendar.google.com/event?eid=event-1',
            },
          ],
        },
        {
          calendarId: workOption.id,
          summary: workOption.summary,
          status: 'remaining',
          created: 0,
          updated: 1,
          removed: 0,
          unchanged: 0,
          remaining: 2,
          captured: [],
        },
      ],
    };
    const calendar = calendarHookState({ syncNow: vi.fn().mockResolvedValue(response) });
    mocks.useConnections.mockReturnValue(connectionsState({ connections: [calendarOnly] }));
    mocks.useCalendarConnection.mockReturnValue(calendar);
    render(<IntegrationsScreen result={null} />);

    const calendarSection = section('Google Calendar');
    fireEvent.click(within(calendarSection).getByRole('button', { name: 'Sync now' }));

    await waitFor(() =>
      expect(
        within(calendarSection).getByText(
          'Calendar sync is not finished. 2 changes remaining. Choose Sync now again to continue.',
        ),
      ).toBeTruthy(),
    );
    expect(calendar.syncNow).toHaveBeenCalledTimes(1);
    expect(within(calendarSection).getByRole('heading', { name: 'Sync results' })).toBeTruthy();
    expect(within(calendarSection).getByText('Completed')).toBeTruthy();
    expect(within(calendarSection).getByText('More work remaining')).toBeTruthy();
    expect(
      within(calendarSection).getByText('Created 1 · Updated 0 · Removed 0 · Unchanged 2 · Remaining 0'),
    ).toBeTruthy();
    expect(within(calendarSection).getByText('Project review')).toBeTruthy();
    expect(within(calendarSection).getByText('Project review preview')).toBeTruthy();
    const sourceLink = within(calendarSection).getByRole('link', { name: 'Open in Google Calendar' });
    expect(sourceLink.getAttribute('href')).toBe('https://calendar.google.com/event?eid=event-1');
  });

  it('shows reconnect actions only for inactive connections and starts calendar or Gmail reconnects', () => {
    const inactiveGmail = { ...gmailOnly, status: 'needs_reauth' as const };
    const inactiveCalendar = { ...calendarOnly, status: 'needs_reauth' as const };
    const state = connectionsState({ connections: [inactiveGmail, inactiveCalendar] });
    mocks.useConnections.mockReturnValue(state);
    render(<IntegrationsScreen result={null} />);

    const gmail = section('Gmail');
    const calendarSection = section('Google Calendar');
    expect(within(gmail).queryByRole('button', { name: 'Sync now' })).toBeNull();
    expect(within(calendarSection).queryByRole('button', { name: 'Sync now' })).toBeNull();
    expect(within(calendarSection).queryByRole('button', { name: 'Choose calendars' })).toBeNull();

    fireEvent.click(within(gmail).getByRole('button', { name: 'Reconnect' }));
    expect(state.startConnection).toHaveBeenNthCalledWith(1, inactiveGmail.id, 'gmail');
    fireEvent.click(within(calendarSection).getByRole('button', { name: 'Reconnect' }));
    expect(state.startConnection).toHaveBeenNthCalledWith(2, inactiveCalendar.id, 'calendar');
  });

  it('shows calendar reconnect errors reported by the hook', () => {
    const calendar = calendarHookState({
      error: 'Google Calendar needs to be reconnected. Choose Reconnect, then sync again.',
    });
    mocks.useConnections.mockReturnValue(
      connectionsState({ connections: [{ ...calendarOnly, status: 'needs_reauth' }] }),
    );
    mocks.useCalendarConnection.mockReturnValue(calendar);
    render(<IntegrationsScreen result={null} />);

    const calendarSection = section('Google Calendar');
    expect(within(calendarSection).getByRole('alert').textContent).toBe(
      'Google Calendar needs to be reconnected. Choose Reconnect, then sync again.',
    );
    expect(within(calendarSection).getByRole('button', { name: 'Reconnect' })).toBeTruthy();
  });
});
