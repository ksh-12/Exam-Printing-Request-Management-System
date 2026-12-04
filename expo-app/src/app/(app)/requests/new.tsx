import { router, type Href } from 'expo-router';

import { PrintingRequestForm } from '@/components/PrintingRequestForm';
import { RoleGuard } from '@/components/RoleGuard';
import { Screen, Title } from '@/components/ui';

export default function CreatePrintingRequestScreen() {
  return (
    <RoleGuard roles={['faculty']}>
      <Screen>
        <Title subtitle="Printing Requests / Create">New Printing Request</Title>
        <PrintingRequestForm onSaved={(request) => router.replace(`/requests?open=${request.id}` as Href)} />
      </Screen>
    </RoleGuard>
  );
}
