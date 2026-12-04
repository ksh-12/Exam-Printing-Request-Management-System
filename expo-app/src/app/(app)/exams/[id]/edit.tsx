import { router, useLocalSearchParams, type Href } from 'expo-router';

import { ExamForm } from '@/components/ExamForm';
import { RoleGuard } from '@/components/RoleGuard';
import { ErrorBanner, Loading, Screen, Title } from '@/components/ui';
import { useApiData } from '@/hooks/useApiData';
import { examService } from '@/services/examService';

export default function EditExaminationScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, loading, error, reload } = useApiData(() => examService.show(id), [id], { key: `exam:${id}` });
  return (
    <RoleGuard roles={['faculty']}>
      <Screen>
        <Title subtitle={data?.title}>Edit Examination Setup</Title>
        <ErrorBanner message={error} onRetry={reload} />
        {loading && !data ? <Loading /> : data ? <ExamForm existing={data} onSaved={(exam) => router.replace(`/exams/${exam.id}` as Href)} /> : null}
      </Screen>
    </RoleGuard>
  );
}
