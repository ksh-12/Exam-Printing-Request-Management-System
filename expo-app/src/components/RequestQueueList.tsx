import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { useApiData } from '@/hooks/useApiData';
import { useDialog } from '@/components/Dialog';
import { printingRequestService } from '@/services/printingRequestService';
import type { PrintingRequest } from '@/services/types';
import { colors } from '@/theme';
import { errorMessage } from '@/services/api';
import { formatCurrency, formatDate, formatDateTime } from '@/utils/format';
import { DataTable } from './DataTable';
import { EmptyState, ErrorBanner, FilterChips, Loading, Pagination, SearchBar, StatusBadge, type Option } from './ui';

/** Status option value that switches the list to archived requests. */
export const ARCHIVED_STATUS = 'archived';

/** Paginated, searchable list of printing requests limited to given statuses. */
export function RequestQueueList({
  statusOptions,
  detailPath,
  onSelect,
  emptyTitle,
  sort = 'createdAt',
  refreshKey = 0,
  allowDelete = false,
}: {
  statusOptions: Option[];
  detailPath: (request: PrintingRequest) => string;
  onSelect?: (request: PrintingRequest) => void;
  emptyTitle: string;
  sort?: string;
  /** Increment to force the list to refetch (e.g. after a modal action). */
  refreshKey?: number;
  /** Show a delete button per row (staff/admin). */
  allowDelete?: boolean;
}) {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState(statusOptions[0].value);
  const [search, setSearch] = useState('');
  const [applied, setApplied] = useState('');
  const [actionError, setActionError] = useState('');
  const { confirm } = useDialog();

  const archivedView = status === ARCHIVED_STATUS;

  const { data, loading, error, reload } = useApiData(
    () => printingRequestService.list({ page, perPage: 10, status: archivedView ? undefined : status, subject: applied, sort, archived: archivedView }),
    [page, status, applied, sort, refreshKey],
    { key: `requests:queue:${page}:${status}:${applied}:${sort}` },
  );

  const removeRequest = async (r: PrintingRequest) => {
    const ok = await confirm({
      title: `Delete ${r.requestNumber ?? 'this request'}?`,
      message: 'This permanently removes the request and its uploaded files. This cannot be undone.',
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (!ok) return;
    setActionError('');
    try {
      await printingRequestService.remove(r.id);
      reload();
    } catch (e) {
      setActionError(errorMessage(e));
    }
  };

  return (
    <>
      <SearchBar
        value={search}
        onChangeText={setSearch}
        onSubmit={() => {
          setPage(1);
          setApplied(search);
        }}
        placeholder="Search by subject"
      />
      {statusOptions.length > 1 ? (
        <FilterChips
          options={statusOptions}
          value={status}
          onChange={(v) => {
            setPage(1);
            setStatus(v);
          }}
        />
      ) : null}
      <ErrorBanner message={error || actionError} onRetry={reload} />
      {loading && !data ? (
        <Loading />
      ) : data && data.data.length === 0 ? (
        <EmptyState title={archivedView ? 'No archived requests' : emptyTitle} />
      ) : data ? (
        <>
          <DataTable<PrintingRequest>
            rows={data.data}
            keyOf={(r) => r.id}
            scrollable={false}
            columns={[
              { key: 'id', title: 'Request', width: 150, render: (r) => r.requestNumber ?? `#${r.id}` },
              { key: 'faculty', title: 'Faculty', flex: 0.9, render: (r) => r.facultyName ?? '—' },
              { key: 'subject', title: 'Subject', flex: 1.4, render: (r) => r.subject },
              { key: 'exam', title: 'Exam', width: 140, hideOnMobile: true, render: (r) => `${r.examType} · ${r.program} ${r.section}` },
              { key: 'examDate', title: 'Exam date', width: 96, render: (r) => formatDate(r.examDate) },
              { key: 'copies', title: 'Copies', width: 66, hideOnMobile: true, render: (r) => r.copies },
              { key: 'cost', title: 'Est. cost', width: 84, hideOnMobile: true, render: (r) => formatCurrency(r.estimatedCost) },
              { key: 'submitted', title: 'Submitted', width: 160, hideOnMobile: true, render: (r) => formatDateTime(r.submittedAt) },
              { key: 'status', title: 'Status', width: 104, render: (r) => <StatusBadge status={r.status} /> },
              { key: 'act', title: '', width: allowDelete ? 96 : 56, render: (r) => (
                <View style={styles.actions}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="View"
                    onPress={() => (onSelect ? onSelect(r) : router.navigate(detailPath(r) as Href))}
                    style={styles.viewBtn}
                  >
                    <Ionicons name="eye-outline" size={15} color={colors.primary} />
                  </Pressable>
                  {allowDelete ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Delete"
                      onPress={() => removeRequest(r)}
                      style={styles.viewBtn}
                    >
                      <Ionicons name="trash-outline" size={15} color={colors.danger} />
                    </Pressable>
                  ) : null}
                </View>
              ) },
            ]}
          />
          <Pagination page={data.meta.current_page} lastPage={data.meta.last_page} total={data.meta.total} loading={loading} onChange={setPage} />
        </>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  cellText: { color: colors.text, fontSize: 14 },
  actions: { flexDirection: 'row', gap: 6, alignSelf: 'center' },
  viewBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 6,
    backgroundColor: colors.surface,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
});
