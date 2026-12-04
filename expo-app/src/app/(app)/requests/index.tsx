import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { AppModal } from '@/components/AppModal';
import { DataTable } from '@/components/DataTable';
import { PrintingRequestForm } from '@/components/PrintingRequestForm';
import { Button, EmptyState, ErrorBanner, Loading, Pagination, Screen, SearchBar, StatusBadge, Tabs, Title } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { useApiData } from '@/hooks/useApiData';
import { printingRequestService } from '@/services/printingRequestService';
import { dashboardService } from '@/services/systemService';
import type { PrintingRequest } from '@/services/types';
import { colors, spacing } from '@/theme';
import { formatCurrency, formatDate } from '@/utils/format';
import { RequestDetails } from './[id]';

const TABS = [
  { key: '', label: 'All' },
  { key: 'draft', label: 'Draft' },
  { key: 'submitted,under_review', label: 'Staff Review' },
  { key: 'revision_required', label: 'Returned' },
  { key: 'approved,recommended_for_approval', label: 'Approved' },
  { key: 'queued,printing', label: 'Printing' },
  { key: 'completed,released', label: 'Completed' },
  { key: 'rejected', label: 'Rejected' },
];

export default function RequestListScreen() {
  const { user } = useAuth();
  const isFaculty = user!.role === 'faculty';
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [detailId, setDetailId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const { open } = useLocalSearchParams<{ open?: string }>();

  useEffect(() => {
    if (open) setDetailId(open);
  }, [open]);

  const { data, loading, error, reload } = useApiData(
    () => printingRequestService.list({ page, perPage: 10, status, subject: appliedSearch }),
    [page, status, appliedSearch],
    { key: `requests:list:${page}:${status}:${appliedSearch}` },
  );
  const counts = useApiData(() => dashboardService.get(), [], { key: 'dashboard' });
  const byStatus = counts.data?.requestsByStatus ?? {};

  const tabs = useMemo(
    () =>
      TABS.map((t) => {
        const n = t.key === '' ? Object.values(byStatus).reduce((a, b) => a + Number(b || 0), 0) : t.key.split(',').reduce((a, s) => a + (Number(byStatus[s]) || 0), 0);
        return { ...t, count: n };
      }),
    [byStatus],
  );

  const actionFor = (r: PrintingRequest) => {
    if (!isFaculty) return { label: 'View', icon: 'eye-outline' as const, onPress: () => setDetailId(r.id) };
    if (r.status === 'revision_required') return { label: 'Revise', icon: 'create-outline' as const, onPress: () => router.push(`/requests/${r.id}/edit` as never), accent: true };
    if (r.status === 'draft') return { label: 'Continue', icon: 'pencil-outline' as const, onPress: () => router.push(`/requests/${r.id}/edit` as never), accent: true };
    return { label: 'View', icon: 'eye-outline' as const, onPress: () => setDetailId(r.id) };
  };

  return (
    <Screen refreshing={loading} onRefresh={reload}>
      <Title
        subtitle={isFaculty ? 'Track the status of every request you submitted' : 'All examination printing requests'}
        right={isFaculty ? <Button label="+ New Request" onPress={() => setShowCreate(true)} /> : undefined}
      >
        {isFaculty ? 'My Printing Requests' : 'Printing Requests'}
      </Title>

      <Tabs tabs={tabs} value={status} onChange={(v) => { setPage(1); setStatus(v); }} />
      <View style={styles.toolbar}>
        <View style={{ flex: 1 }}>
          <SearchBar value={search} onChangeText={setSearch} onSubmit={() => { setPage(1); setAppliedSearch(search); }} placeholder="Search subject, exam or request no." />
        </View>
      </View>

      <ErrorBanner message={error} onRetry={reload} />

      {loading && !data ? (
        <Loading />
      ) : data && data.data.length === 0 ? (
        <EmptyState
          title="No printing requests found"
          message="Try a different filter or search term."
          action={isFaculty ? <Button label="Create a request" onPress={() => setShowCreate(true)} /> : undefined}
        />
      ) : data ? (
        <>
          <DataTable<PrintingRequest>
            rows={data.data}
            keyOf={(r) => r.id}
            columns={[
              { key: 'id', title: 'Request No.', width: 140, render: (r) => <Text style={styles.reqNo} numberOfLines={1}>{r.requestNumber ?? `#${r.id}`}</Text> },
              { key: 'subject', title: 'Subject / Exam', render: (r) => (
                <View>
                  <Text style={styles.cellTitle} numberOfLines={1}>{r.subject}</Text>
                  {r.remarks && r.status === 'revision_required' ? <Text style={styles.cellNote} numberOfLines={1}>{r.remarks}</Text> : null}
                </View>
              ) },
              ...(isFaculty ? [] : [{ key: 'faculty', title: 'Faculty', render: (r: PrintingRequest) => r.facultyName ?? '—' }]),
              { key: 'type', title: 'Period', width: 90, render: (r) => r.examType },
              { key: 'class', title: 'Class', hideOnMobile: true, width: 100, render: (r) => `${r.program} ${r.section}` },
              { key: 'copies', title: 'Pages × Copies', hideOnMobile: true, width: 124, render: (r) => `${r.pages} × ${r.copies}` },
              { key: 'date', title: 'Exam Date', width: 106, hideOnMobile: true, render: (r) => formatDate(r.examDate) },
              { key: 'cost', title: 'Est. Cost', width: 90, hideOnMobile: true, render: (r) => formatCurrency(r.estimatedCost) },
              { key: 'status', title: 'Status', width: 100, render: (r) => <StatusBadge status={r.status} /> },
              { key: 'act', title: '', width: 56, render: (r) => {
                const a = actionFor(r);
                return (
                  <Pressable accessibilityRole="button" accessibilityLabel={a.label} onPress={a.onPress} style={[styles.actionBtn, a.accent ? styles.actionBtnGreen : styles.actionBtnOutline]}>
                    <Ionicons name={a.icon} size={15} color={a.accent ? '#fff' : colors.primary} />
                  </Pressable>
                );
              } },
            ]}
          />
          <Pagination page={data.meta.current_page} lastPage={data.meta.last_page} total={data.meta.total} loading={loading} onChange={setPage} />
        </>
      ) : null}

      <AppModal visible={!!detailId} onClose={() => setDetailId(null)} title="Printing request details" wide>
        {detailId ? <RequestDetails id={detailId} inModal /> : null}
      </AppModal>

      <AppModal visible={showCreate} onClose={() => setShowCreate(false)} title="New Printing Request" subtitle="Printing Requests / Create" wide>
        <PrintingRequestForm
          onSaved={(saved) => {
            setShowCreate(false);
            reload();
            setDetailId(saved.id);
          }}
        />
      </AppModal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  toolbar: { marginVertical: spacing.sm },
  reqNo: { color: colors.primary, fontWeight: '700', fontSize: 13 },
  cellTitle: { color: colors.text, fontWeight: '600', fontSize: 13 },
  cellNote: { color: colors.warning, fontSize: 11, marginTop: 1 },
  actionBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    alignSelf: 'flex-start',
  },
  actionBtnGreen: { backgroundColor: colors.primary },
  actionBtnOutline: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
});
