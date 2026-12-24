'use client';

import { AuthenticatedLayout } from '@/components/AuthenticatedLayout';
import { AuthenticatedView } from '@/components/AuthenticatedView';

export function AppContent() {
  return <AuthenticatedLayout>{(user) => <AuthenticatedView user={user} />}</AuthenticatedLayout>;
}
