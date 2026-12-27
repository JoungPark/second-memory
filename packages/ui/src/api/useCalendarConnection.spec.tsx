import { CalendarSyncConflictError, IntegrationNeedsReauthError } from '@second-memory/client-sdk';
import type { CalendarSyncResponse, SelectableCalendar } from '@second-memory/shared-types';
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useCalendarConnection } from './useCalendarConnection';

const mocks = vi.hoisted(() => ({
  integrationsApi: {
    listCalendars: vi.fn(),
    updateCalendarSelection: vi.fn(),
    syncCalendarConnection: vi.fn(),
  },
}));

vi.mock('./IntegrationsApiProvider', () => ({ useIntegrationsApi: () => mocks.integrationsApi }));

const connectionId = '00000000-0000-4000-8000-000000000003';

const primary: SelectableCalendar = {
  id: 'alice@example.com',
  summary: 'alice@example.com',
  timeZone: 'Europe/Berlin',
  primary: true,
  selected: true,
};
const work: SelectableCalendar = {
  id: 'work@group.calendar.google.com',
  summary: 'Work',
  timeZone: 'UTC',
  primary: false,
  selected: false,
};

const syncResponse: CalendarSyncResponse = {
  connectionId,
  calendars: [
    {
      calendarId: primary.id,
      summary: primary.summary,
      status: 'completed',
      created: 1,
      updated: 0,
      removed: 0,
      unchanged: 0,
      remaining: 0,
      captured: [],
    },
  ],
};

describe('useCalendarConnection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.integrationsApi.listCalendars.mockResolvedValue({
      connectionId,
      calendars: [primary, work],
    });
    mocks.integrationsApi.updateCalendarSelection.mockResolvedValue({
      connectionId,
      calendars: [
        { ...primary, selected: false },
        { ...work, selected: true },
      ],
    });
    mocks.integrationsApi.syncCalendarConnection.mockResolvedValue(syncResponse);
  });

  it('loads calendars when the picker opens and initializes the selected IDs', async () => {
    let resolveList!: (value: { connectionId: string; calendars: SelectableCalendar[] }) => void;
    mocks.integrationsApi.listCalendars.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveList = resolve;
      }),
    );
    const { result } = renderHook(() => useCalendarConnection(connectionId));

    let pending!: Promise<void>;
    act(() => {
      pending = result.current.openPicker();
    });
    expect(result.current.pickerOpen).toBe(true);
    expect(result.current.loadingCalendars).toBe(true);

    await act(async () => {
      resolveList({ connectionId, calendars: [primary, work] });
      await pending;
    });

    expect(mocks.integrationsApi.listCalendars).toHaveBeenCalledWith(connectionId);
    expect(result.current.loadingCalendars).toBe(false);
    expect(result.current.calendars).toEqual([primary, work]);
    expect([...result.current.selectedIds]).toEqual([primary.id]);
    expect(result.current.error).toBeNull();
  });

  it('toggles calendars, saves the selection, and closes the picker', async () => {
    let resolveSave!: (value: { connectionId: string; calendars: SelectableCalendar[] }) => void;
    mocks.integrationsApi.updateCalendarSelection.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveSave = resolve;
      }),
    );
    const { result } = renderHook(() => useCalendarConnection(connectionId));
    await act(async () => {
      await result.current.openPicker();
    });

    act(() => {
      result.current.toggleCalendar(work.id);
      result.current.toggleCalendar(primary.id);
    });
    expect([...result.current.selectedIds]).toEqual([work.id]);

    let pending!: Promise<boolean>;
    act(() => {
      pending = result.current.saveSelection();
    });
    expect(result.current.saving).toBe(true);

    await act(async () => {
      resolveSave({
        connectionId,
        calendars: [
          { ...primary, selected: false },
          { ...work, selected: true },
        ],
      });
      expect(await pending).toBe(true);
    });

    expect(mocks.integrationsApi.updateCalendarSelection).toHaveBeenCalledWith(connectionId, [work.id]);
    expect(result.current.saving).toBe(false);
    expect(result.current.pickerOpen).toBe(false);
    expect(result.current.saved).toBe(true);
    expect([...result.current.selectedIds]).toEqual([work.id]);

    await act(async () => {
      await result.current.openPicker();
    });
    expect(result.current.saved).toBe(false);
  });

  it('cancels and clears picker status without saving', async () => {
    const { result } = renderHook(() => useCalendarConnection(connectionId));
    await act(async () => {
      await result.current.openPicker();
    });

    act(() => result.current.closePicker());

    expect(result.current.pickerOpen).toBe(false);
    expect(result.current.saved).toBe(false);
    expect(result.current.error).toBeNull();
    expect(mocks.integrationsApi.updateCalendarSelection).not.toHaveBeenCalled();
  });

  it('syncs calendars, exposes busy state, and returns the response', async () => {
    let resolveSync!: (value: CalendarSyncResponse) => void;
    mocks.integrationsApi.syncCalendarConnection.mockReturnValueOnce(
      new Promise<CalendarSyncResponse>((resolve) => {
        resolveSync = resolve;
      }),
    );
    const { result } = renderHook(() => useCalendarConnection(connectionId));

    let pending!: Promise<CalendarSyncResponse | null>;
    act(() => {
      pending = result.current.syncNow();
    });
    expect(result.current.syncing).toBe(true);

    await act(async () => {
      resolveSync(syncResponse);
      expect(await pending).toEqual(syncResponse);
    });
    expect(mocks.integrationsApi.syncCalendarConnection).toHaveBeenCalledWith(connectionId);
    expect(result.current.syncing).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it('maps sync conflicts and reconnect requirements', async () => {
    const onNeedsReauth = vi.fn();
    const { result } = renderHook(() => useCalendarConnection(connectionId, onNeedsReauth));

    mocks.integrationsApi.syncCalendarConnection.mockRejectedValueOnce(new CalendarSyncConflictError('NEEDS_REAUTH'));
    await act(async () => {
      expect(await result.current.syncNow()).toBeNull();
    });
    expect(onNeedsReauth).toHaveBeenCalledWith(connectionId);
    expect(result.current.error).toBe('Google Calendar needs to be reconnected. Choose Reconnect, then sync again.');

    onNeedsReauth.mockClear();
    mocks.integrationsApi.syncCalendarConnection.mockRejectedValueOnce(
      new CalendarSyncConflictError('SYNC_IN_PROGRESS'),
    );
    await act(async () => {
      expect(await result.current.syncNow()).toBeNull();
    });
    expect(onNeedsReauth).not.toHaveBeenCalled();
    expect(result.current.error).toBe('A Calendar sync is already in progress. Try again when it finishes.');

    mocks.integrationsApi.syncCalendarConnection.mockRejectedValueOnce(new Error('Calendar service unavailable'));
    await act(async () => {
      expect(await result.current.syncNow()).toBeNull();
    });
    expect(result.current.error).toBe('Calendar service unavailable');
    expect(result.current.syncing).toBe(false);
  });

  it('reports picker load failures and marks the connection for reconnect', async () => {
    const onNeedsReauth = vi.fn();
    mocks.integrationsApi.listCalendars.mockRejectedValueOnce(new Error('List unavailable'));
    const first = renderHook(() => useCalendarConnection(connectionId, onNeedsReauth));

    await act(async () => {
      await first.result.current.openPicker();
    });
    expect(first.result.current.error).toBe('List unavailable');
    expect(first.result.current.pickerOpen).toBe(false);
    expect(first.result.current.loadingCalendars).toBe(false);
    expect(onNeedsReauth).not.toHaveBeenCalled();

    mocks.integrationsApi.listCalendars.mockRejectedValueOnce(new IntegrationNeedsReauthError());
    await act(async () => {
      await first.result.current.openPicker();
    });
    expect(onNeedsReauth).toHaveBeenCalledWith(connectionId);
    expect(first.result.current.error).toBe(
      'Google Calendar needs to be reconnected. Choose Reconnect, then try again.',
    );
  });

  it('keeps the picker open when saving fails and maps reconnect requirements', async () => {
    const onNeedsReauth = vi.fn();
    const { result } = renderHook(() => useCalendarConnection(connectionId, onNeedsReauth));
    await act(async () => {
      await result.current.openPicker();
    });

    mocks.integrationsApi.updateCalendarSelection.mockRejectedValueOnce(new Error('Save unavailable'));
    await act(async () => {
      expect(await result.current.saveSelection()).toBe(false);
    });
    expect(result.current.pickerOpen).toBe(true);
    expect(result.current.error).toBe('Save unavailable');
    expect(result.current.saving).toBe(false);

    mocks.integrationsApi.updateCalendarSelection.mockRejectedValueOnce(new IntegrationNeedsReauthError());
    await act(async () => {
      expect(await result.current.saveSelection()).toBe(false);
    });
    expect(onNeedsReauth).toHaveBeenCalledWith(connectionId);
    expect(result.current.error).toBe('Google Calendar needs to be reconnected. Choose Reconnect, then try again.');
  });
});
