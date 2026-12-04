import { useState } from 'react';

import { AppModal } from '@/components/AppModal';
import { RequestQueueList } from '@/components/RequestQueueList';
import { RoleGuard } from '@/components/RoleGuard';
import { Screen, Title } from '@/components/ui';
import { ReviewDetails } from './[id]';

export default function PendingReviewsScreen() {
  const [detailId, setDetailId] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  return (
    <RoleGuard roles={['staff']}>
      <Screen>
        <Title subtitle="Submitted requests waiting for document review (oldest first)">Pending Request Reviews</Title>
        <RequestQueueList
          statusOptions={[
            { label: 'Awaiting review', value: 'submitted,under_review' },
            { label: 'Submitted', value: 'submitted' },
            { label: 'Under review', value: 'under_review' },
            { label: 'Returned for revision', value: 'revision_required' },
          ]}
          detailPath={(r) => `/reviews/${r.id}`}
          onSelect={(r) => setDetailId(r.id)}
          emptyTitle="No requests are waiting for review"
          refreshKey={refreshKey}
        />
      </Screen>

      <AppModal visible={!!detailId} onClose={() => setDetailId(null)} title="Request review" wide>
        {detailId ? <ReviewDetails id={detailId} onUpdated={() => { setDetailId(null); setRefreshKey((k) => k + 1); }} /> : null}
      </AppModal>
    </RoleGuard>
  );
}
