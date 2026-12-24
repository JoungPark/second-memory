'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';

type MoreMenuItemBase = {
  key: string;
  label: string;
  tone?: 'default' | 'danger';
};

export type MoreMenuItem = MoreMenuItemBase &
  ({ href: string; onSelect?: never } | { onSelect: () => void; href?: never });

type MoreMenuProps = {
  items: MoreMenuItem[];
};

type MenuElement = HTMLAnchorElement | HTMLButtonElement;

export function MoreMenu({ items }: MoreMenuProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<MenuElement | null>>([]);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open]);

  useEffect(() => {
    if (open) itemRefs.current[0]?.focus();
  }, [open]);

  function selectItem(item: MoreMenuItem & { onSelect: () => void }) {
    setOpen(false);
    item.onSelect();
  }

  function handleMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const enabledItems = itemRefs.current.filter((item): item is MenuElement => item !== null);
    if (enabledItems.length === 0) return;
    const currentIndex = enabledItems.indexOf(document.activeElement as MenuElement);
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      enabledItems[(currentIndex + 1) % enabledItems.length]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      enabledItems[(currentIndex - 1 + enabledItems.length) % enabledItems.length]?.focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      enabledItems[0]?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      enabledItems[enabledItems.length - 1]?.focus();
    } else if (event.key === 'Tab') {
      setOpen(false);
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-label="More actions"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            setOpen(true);
          }
        }}
        className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-900 transition hover:bg-zinc-50"
      >
        More
      </button>
      {open ? (
        <div
          id={menuId}
          role="menu"
          aria-label="More actions"
          onKeyDown={handleMenuKeyDown}
          className="absolute right-0 z-10 mt-2 flex min-w-40 flex-col rounded-lg border border-zinc-200 bg-white p-1 shadow-lg"
        >
          {items.map((item, index) => {
            const className = `rounded-md px-3 py-2 text-left text-sm font-medium transition ${
              item.tone === 'danger' ? 'text-red-700 hover:bg-red-50' : 'text-zinc-900 hover:bg-zinc-50'
            }`;
            return item.href ? (
              <Link
                key={item.key}
                ref={(element) => {
                  itemRefs.current[index] = element;
                }}
                href={item.href}
                role="menuitem"
                onClick={() => setOpen(false)}
                className={className}
              >
                {item.label}
              </Link>
            ) : (
              <button
                key={item.key}
                ref={(element) => {
                  itemRefs.current[index] = element;
                }}
                type="button"
                role="menuitem"
                onClick={() => selectItem(item as MoreMenuItem & { onSelect: () => void })}
                className={className}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
