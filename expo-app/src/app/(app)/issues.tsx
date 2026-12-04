import { useState } from 'react';
import { router, type Href } from 'expo-router';

import { DataTable } from '@/components/DataTable';
import { useDialog } from '@/components/Dialog';
import { RoleGuard } from '@/components/RoleGuard';
import { Button, EmptyState, ErrorBanner, FilterChips, Loading, Pagination, Screen, StatusBadge, SuccessBanner, Title } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { useApiData } from '@/hooks/useApiData';
import { errorMessage } from '@/services/api';
import { printingIssueService } from '@/services/printingService';
import type { PrintingIssue } from '@/services/types';
import { formatDateTime, humanize } from '@/utils/format';

function PrintingIssues() {
  const { user } = useAuth();
  const { prompt } = useDialog();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('open');
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const { data, loading, error, reload } = useApiData(() => printingIssueService.list({ page, status }), [page, status], { key: `issues:${page}:${status}` });

  const resolve = async (issue: PrintingIssue) => {
    const resolution = await prompt({
      title: `Resolve ${humanize(issue.issueType)}`,
      message: issue.description,
      confirmLabel: 'Mark resolved',
      input: { label: 'Resolution', required: true, multiline: true },
    });
    if (resolution === null) return;
    setBusy(issue.id);
    setActionError(null);
    try {
      await printingIssueService.resolve(issue.id, resolution);
      setSuccess('Issue resolved.');
      await reload();
    } catch (e) {
      setActionError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Screen refreshing={loading} onRefresh={reload}>
      <Title subtitle="Problems recorded during printing and their resolutions">Printing Issues</Title>
      <FilterChips
        options={[
          { label: 'Open', value: 'open' },
          { label: 'Resolved', value: 'resolved' },
          { label: 'All', value: '' },
        ]}
        value={status}
        onChange={(v) => {
          setPage(1);
          setStatus(v);
        }}
      />
      <ErrorBanner message={error ?? actionError} onRetry={reload} />
      <SuccessBanner message={success} />
      {loading && !data ? (
        <Loading />
      ) : data && data.data.length === 0 ? (
        <EmptyState title="No printing issues" />
      ) : data ? (
        <>
          <DataTable<PrintingIssue>
            rows={data.data}
            keyOf={(i) => i.id}
            onRowPress={(i) => router.navigate(`/jobs/${i.printingJobId}` as Href)}
            columns={[
              { key: 'type', title: 'Issue', render: (i) => humanize(i.issueType) },
              { key: 'subject', title: 'Job', render: (i) => i.subject ?? `Job #${i.printingJobId}` },
              { key: 'desc', title: 'Description', render: (i) => i.description },
              { key: 'reported', title: 'Reported', hideOnMobile: true, render: (i) => `${formatDateTime(i.createdAt)}${i.reportedBy ? ` · ${i.reportedBy}` : ''}` },
              { key: 'resolution', title: 'Resolution', hideOnMobile: true, render: (i) => i.resolution ?? '—' },
              { key: 'status', title: 'Status', width: 120, render: (i) => <StatusBadge status={i.status} /> },
              ...(user!.role === 'staff'
                ? [
                    {
                      key: 'action',
                      title: '',
                      width: 120,
                      render: (i: PrintingIssue) =>
                        i.status === 'open' ? <Button label="Resolve" compact loading={busy === i.id} onPress={() => resolve(i)} /> : null,
                    },
                  ]
                : []),
            ]}
          />
          <Pagination page={data.meta.current_page} lastPage={data.meta.last_page} total={data.meta.total} loading={loading} onChange={setPage} />
        </>
      ) : null}
    </Screen>
  );
}

export default function PrintingIssuesScreen() {
  return (
    <RoleGuard roles={['staff']}>
      <PrintingIssues />
    </RoleGuard>
  );
}
