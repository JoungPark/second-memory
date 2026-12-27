'use client';

import { CalendarSyncConflictError, IntegrationNeedsReauthError } from '@second-memory/client-sdk';
import type { CalendarSyncResponse, SelectableCalendar } from '@second-memory/shared-types';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useIntegrationsApi } from './IntegrationsApiProvider';

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function needsReauth(error: unknown): boolean {
  return (
    error instanceof IntegrationNeedsReauthError ||
    (error instanceof CalendarSyncConflictError && error.code === 'NEEDS_REAUTH')
  );
}

export function useCalendarConnection(connectionId: string, onNeedsReauth?: (connectionId: string) => void) {
  const integrationsApi = useIntegrationsApi();
  const active = useRef(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [calendars, setCalendars] = useState<SelectableCalendar[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [loadingCalendars, setLoadingCalendars] = useState(false);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  const openPicker = useCallback(async () => {
    setError(null);
    setSaved(false);
    setPickerOpen(true);
    setLoadingCalendars(true);
    try {
      const response = await integrationsApi.listCalendars(connectionId);
      if (active.current) {
        setCalendars(response.calendars);
        setSelectedIds(
          new Set(response.calendars.filter((calendar) => calendar.selected).map((calendar) => calendar.id)),
        );
      }
    } catch (loadError) {
      if (active.current) {
        if (needsReauth(loadError)) {
          onNeedsReauth?.(connectionId);
          setError('Google Calendar needs to be reconnected. Choose Reconnect, then try again.');
        } else {
          setError(errorMessage(loadError, 'Failed to load calendars'));
        }
        setPickerOpen(false);
      }
    } finally {
      if (active.current) setLoadingCalendars(false);
    }
  }, [integrationsApi, connectionId, onNeedsReauth]);

  const closePicker = useCallback(() => {
    if (saving) return;
    setPickerOpen(false);
    setError(null);
    setSaved(false);
  }, [saving]);

  const toggleCalendar = useCallback((calendarId: string) => {
    setSaved(false);
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(calendarId)) next.delete(calendarId);
      else next.add(calendarId);
      return next;
    });
  }, []);

  const saveSelection = useCallback(async (): Promise<boolean> => {
    setError(null);
    setSaved(false);
    setSaving(true);
    try {
      const response = await integrationsApi.updateCalendarSelection(connectionId, [...selectedIds]);
      if (active.current) {
        setCalendars(response.calendars);
        setSelectedIds(
          new Set(response.calendars.filter((calendar) => calendar.selected).map((calendar) => calendar.id)),
        );
        setPickerOpen(false);
        setSaved(true);
      }
      return true;
    } catch (saveError) {
      if (active.current) {
        if (needsReauth(saveError)) {
          onNeedsReauth?.(connectionId);
          setError('Google Calendar needs to be reconnected. Choose Reconnect, then try again.');
        } else {
          setError(errorMessage(saveError, 'Failed to save calendar selection'));
        }
      }
      return false;
    } finally {
      if (active.current) setSaving(false);
    }
  }, [integrationsApi, connectionId, selectedIds, onNeedsReauth]);

  const syncNow = useCallback(async (): Promise<CalendarSyncResponse | null> => {
    setError(null);
    setSyncing(true);
    try {
      return await integrationsApi.syncCalendarConnection(connectionId);
    } catch (syncFailure) {
      if (active.current) {
        if (needsReauth(syncFailure)) {
          onNeedsReauth?.(connectionId);
          setError('Google Calendar needs to be reconnected. Choose Reconnect, then sync again.');
        } else if (syncFailure instanceof CalendarSyncConflictError && syncFailure.code === 'SYNC_IN_PROGRESS') {
          setError('A Calendar sync is already in progress. Try again when it finishes.');
        } else {
          setError(errorMessage(syncFailure, 'Failed to sync Calendar'));
        }
      }
      return null;
    } finally {
      if (active.current) setSyncing(false);
    }
  }, [integrationsApi, connectionId, onNeedsReauth]);

  return {
    pickerOpen,
    calendars,
    selectedIds,
    loadingCalendars,
    saving,
    syncing,
    saved,
    error,
    openPicker,
    closePicker,
    toggleCalendar,
    saveSelection,
    syncNow,
  };
}
