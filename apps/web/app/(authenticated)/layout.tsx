import type { ReactNode } from 'react';

import { AuthenticatedLayout } from '@/components/AuthenticatedLayout';

export default function AuthenticatedRouteLayout({ children }: { children: ReactNode }) {
  return <AuthenticatedLayout>{children}</AuthenticatedLayout>;
}
