import { router, useLocalSearchParams, type Href } from 'expo-router';

import { PrintingRequestForm } from '@/components/PrintingRequestForm';
import { RoleGuard } from '@/components/RoleGuard';
import { EmptyState, ErrorBanner, Loading, Screen, Title } from '@/components/ui';
import { useApiData } from '@/hooks/useApiData';
import { printingRequestService } from '@/services/printingRequestService';

const EDITABLE = ['draft', 'revision_required'];

export default function EditPrintingRequestScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, loading, error, reload } = useApiData(() => printingRequestService.show(id), [id], { key: `request:${id}` });

  return (
    <RoleGuard roles={['faculty']}>
      <Screen>
        <Title subtitle={`Request #${id}`}>Edit Printing Request</Title>
        <ErrorBanner message={error} onRetry={reload} />
        {loading && !data ? (
          <Loading />
        ) : data && !EDITABLE.includes(data.status) ? (
          <EmptyState title="This request can no longer be edited" message="Only drafts and requests returned for revision can be changed." />
        ) : data ? (
          <PrintingRequestForm existing={data} onSaved={(request) => router.replace(`/requests?open=${request.id}` as Href)} />
        ) : null}
      </Screen>
    </RoleGuard>
  );
}
