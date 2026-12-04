import { useEffect } from 'react';
import { router, type Href } from 'expo-router';

import { RoleGuard } from '@/components/RoleGuard';
import { Button, EmptyState, ErrorBanner, Loading, Screen, Title } from '@/components/ui';
import { useApiData } from '@/hooks/useApiData';
import { examService } from '@/services/examService';

/** Sidebar shortcut: open the papers page of the most recent checking record. */
function AnsweredPapersRedirect() {
  const { data, loading, error, reload } = useApiData(() => examService.list(), [], { key: 'exams:list' });

  useEffect(() => {
    const exams = data?.data;
    if (!exams?.length) return;
    const target = exams.find((e) => (e.paperCount ?? 0) > 0) ?? exams[0];
    router.replace(`/exams/${target.id}/scan` as Href);
  }, [data]);

  return (
    <Screen>
      <Title subtitle="Exam Checker / Capture & Match">Answered Papers</Title>
      <ErrorBanner message={error} onRetry={reload} />
      {loading && !data ? (
        <Loading />
      ) : data && data.data.length === 0 ? (
        <EmptyState
          title="No checking records yet"
          message="Create a checking record first, then scan or upload student answer sheets here."
          action={<Button label="New Checking Record" onPress={() => router.navigate('/exams/new' as Href)} />}
        />
      ) : null}
    </Screen>
  );
}

export default function AnsweredPapersScreen() {
  return (
    <RoleGuard roles={['faculty']}>
      <AnsweredPapersRedirect />
    </RoleGuard>
  );
}
