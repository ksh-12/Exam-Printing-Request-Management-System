import { RequestQueueList } from '@/components/RequestQueueList';
import { RoleGuard } from '@/components/RoleGuard';
import { Screen, Title } from '@/components/ui';

export default function RequestApprovalsScreen() {
  return (
    <RoleGuard roles={['staff']}>
      <Screen>
        <Title subtitle="Review staff recommendations and approve or reject requests">Request Approval Management</Title>
        <RequestQueueList
          statusOptions={[
            { label: 'Pending approval', value: 'submitted,under_review,recommended_for_approval' },
            { label: 'Approved', value: 'approved' },
            { label: 'Rejected', value: 'rejected' },
          ]}
          detailPath={(r) => `/reviews/${r.id}`}
          emptyTitle="No requests in this category"
        />
      </Screen>
    </RoleGuard>
  );
}
