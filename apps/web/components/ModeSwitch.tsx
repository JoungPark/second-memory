'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const TABS = [
  { href: '/', label: 'Self-talk' },
  { href: '/ask', label: 'Ask' },
  { href: '/search', label: 'Search' },
  { href: '/recent', label: 'Recent' },
] as const;

function isActiveTab(pathname: string | null, href: string): boolean {
  if (!pathname) {
    return false;
  }

  return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);
}

export function ModeSwitch() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Main navigation"
      className="inline-flex self-start rounded-lg border border-zinc-200 bg-zinc-100 p-1"
    >
      {TABS.map((tab) => {
        const active = isActiveTab(pathname, tab.href);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? 'page' : undefined}
            className={`rounded-md px-4 py-1.5 text-sm font-medium transition ${
              active ? 'bg-white text-zinc-900 shadow-sm' : 'text-zinc-600 hover:text-zinc-900'
            }`}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
