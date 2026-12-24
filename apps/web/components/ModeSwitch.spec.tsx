import { render, screen } from '@testing-library/react';
import type { AnchorHTMLAttributes, MouseEvent, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ pathname: '/' }));

vi.mock('next/navigation', () => ({ usePathname: () => mocks.pathname }));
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

import { ModeSwitch } from './ModeSwitch';

afterEach(() => {
  mocks.pathname = '/';
  document.body.innerHTML = '';
});

describe('ModeSwitch', () => {
  it('renders links for the four main routes and marks the current route', () => {
    mocks.pathname = '/ask';
    render(<ModeSwitch />);

    const links = screen.getAllByRole('link');
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['Self-talk', '/'],
      ['Ask', '/ask'],
      ['Search', '/search'],
      ['Recent', '/recent'],
    ]);
    expect(screen.getByRole('link', { name: 'Ask' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'Ask' }).className).toContain('bg-white');
    for (const name of ['Self-talk', 'Search', 'Recent']) {
      expect(screen.getByRole('link', { name }).getAttribute('aria-current')).toBeNull();
    }
  });

  it.each([
    ['/', 'Self-talk'],
    ['/search', 'Search'],
    ['/recent', 'Recent'],
  ])('marks $1 as current', (pathname, label) => {
    mocks.pathname = pathname;
    render(<ModeSwitch />);
    expect(screen.getByRole('link', { name: label }).getAttribute('aria-current')).toBe('page');
  });
});
