import { Suspense } from 'react';

import { ConsentCard, ConsentScreen } from '@/components/oauth/ConsentScreen';

export default function ConsentPage() {
  return (
    <Suspense
      fallback={
        <ConsentCard>
          <p className="text-sm text-zinc-600">Loading…</p>
        </ConsentCard>
      }
    >
      <ConsentScreen />
    </Suspense>
  );
}
