import { describe, expect, it } from 'vitest';
import { connectionStatusClassName, connectionStatusLabel, noticeClassName, resultNotice } from './notices';

describe('resultNotice', () => {
  it('describes Gmail callback results by default and for Gmail', () => {
    expect(resultNotice('connected', null)).toEqual({ message: 'Gmail connected.', tone: 'success' });
    expect(resultNotice('reconnected', 'gmail')).toEqual({ message: 'Gmail reconnected.', tone: 'success' });
    expect(resultNotice('denied', 'gmail')).toEqual({
      message: 'Google access was denied. Gmail was not connected.',
      tone: 'error',
    });
    expect(resultNotice('missing_scope', 'gmail')).toMatchObject({ tone: 'error' });
    expect(resultNotice('missing_refresh_token', 'gmail')).toMatchObject({ tone: 'error' });
    expect(resultNotice('invalid_state', 'gmail')).toMatchObject({ tone: 'error' });
    expect(resultNotice('unexpected', 'gmail')).toEqual({
      message: 'Could not connect Gmail. Try again.',
      tone: 'error',
    });
  });

  it('describes Calendar callback results with Calendar-specific notices', () => {
    expect(resultNotice('connected', 'calendar')).toEqual({
      message: 'Google Calendar connected.',
      tone: 'success',
    });
    expect(resultNotice('reconnected', 'calendar')).toEqual({
      message: 'Google Calendar reconnected.',
      tone: 'success',
    });
    expect(resultNotice('denied', 'calendar')).toEqual({
      message: 'Google access was denied. Google Calendar was not connected.',
      tone: 'error',
    });
    expect(resultNotice('missing_scope', 'calendar')).toEqual({
      message: 'Google Calendar permissions were not granted. Allow the required Google access and try again.',
      tone: 'error',
    });
    expect(resultNotice('unexpected', 'calendar')).toEqual({
      message: 'Could not connect Google Calendar. Try again.',
      tone: 'error',
    });
  });

  it('maps connection statuses and notice tones to labels and classes', () => {
    expect(connectionStatusLabel('active')).toBe('Connected');
    expect(connectionStatusLabel('needs_reauth')).toBe('Reconnect needed');
    expect(connectionStatusLabel('revoked')).toBe('Revoked');
    expect(connectionStatusClassName('active')).toContain('emerald');
    expect(connectionStatusClassName('needs_reauth')).toContain('amber');
    expect(connectionStatusClassName('revoked')).toContain('red');
    expect(noticeClassName('success')).toContain('emerald');
    expect(noticeClassName('warning')).toContain('amber');
    expect(noticeClassName('error')).toContain('red');
  });
});
