import { fireEvent, render, screen } from '@testing-library/react';
import type { AnchorHTMLAttributes, MouseEvent, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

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

import { MoreMenu, type MoreMenuItem } from './MoreMenu';

function renderMenu(items: MoreMenuItem[]) {
  render(<MoreMenu items={items} />);
  const trigger = screen.getByRole('button', { name: 'More actions' });
  return { trigger };
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('MoreMenu', () => {
  it('opens from the More button, exposes expanded state, focuses the first item, and closes on selection', () => {
    const integrations = vi.fn();
    const settings = vi.fn();
    const signOut = vi.fn();
    const { trigger } = renderMenu([
      { key: 'integrations', label: 'Integrations', onSelect: integrations },
      { key: 'settings', label: 'Settings', onSelect: settings },
      { key: 'sign-out', label: 'Sign out', tone: 'danger', onSelect: signOut },
    ]);

    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('menu')).toBeNull();

    fireEvent.click(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('menu', { name: 'More actions' })).toBeTruthy();
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Integrations',
      'Settings',
      'Sign out',
    ]);
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Integrations' }));

    fireEvent.click(screen.getByRole('menuitem', { name: 'Settings' }));
    expect(settings).toHaveBeenCalledTimes(1);
    expect(integrations).not.toHaveBeenCalled();
    expect(screen.queryByRole('menu')).toBeNull();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Integrations' }));
    expect(integrations).toHaveBeenCalledTimes(1);

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sign out' }));
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it('closes on outside pointer down and Escape, returning focus to the trigger on Escape', () => {
    const { trigger } = renderMenu([{ key: 'settings', label: 'Settings', onSelect: vi.fn() }]);

    fireEvent.click(trigger);
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();

    fireEvent.click(trigger);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('supports ArrowDown opening and arrow, Home, End, and Tab keyboard navigation', () => {
    const { trigger } = renderMenu([
      { key: 'integrations', label: 'Integrations', onSelect: vi.fn() },
      { key: 'settings', label: 'Settings', onSelect: vi.fn() },
      { key: 'sign-out', label: 'Sign out', onSelect: vi.fn() },
    ]);

    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    const first = screen.getByRole('menuitem', { name: 'Integrations' });
    const second = screen.getByRole('menuitem', { name: 'Settings' });
    const last = screen.getByRole('menuitem', { name: 'Sign out' });
    expect(document.activeElement).toBe(first);

    fireEvent.keyDown(first, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(second);
    fireEvent.keyDown(second, { key: 'End' });
    expect(document.activeElement).toBe(last);
    fireEvent.keyDown(last, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(last);
    fireEvent.keyDown(last, { key: 'Home' });
    expect(document.activeElement).toBe(first);

    fireEvent.keyDown(first, { key: 'Tab' });
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('toggles the menu with repeated clicks on the trigger', () => {
    const { trigger } = renderMenu([{ key: 'settings', label: 'Settings', onSelect: vi.fn() }]);
    fireEvent.click(trigger);
    expect(screen.queryByRole('menu')).toBeTruthy();
    fireEvent.click(trigger);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('renders href items as links and closes the menu when selected', () => {
    const { trigger } = renderMenu([
      { key: 'settings', label: 'Settings', href: '/settings' },
      { key: 'sign-out', label: 'Sign out', onSelect: vi.fn() },
    ]);

    fireEvent.click(trigger);
    const settings = screen.getByRole('menuitem', { name: 'Settings' });
    expect(settings.tagName).toBe('A');
    expect(settings.getAttribute('href')).toBe('/settings');
    fireEvent.click(settings);
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
