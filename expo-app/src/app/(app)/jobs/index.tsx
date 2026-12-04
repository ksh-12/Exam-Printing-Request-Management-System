import { useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { AppModal } from '@/components/AppModal';
import { useDialog } from '@/components/Dialog';
import { JobDetails } from './[id]';
import { RoleGuard } from '@/components/RoleGuard';
import { DropdownField, ErrorBanner, Loading, Pagination, Screen, Title, type Option } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { useApiData } from '@/hooks/useApiData';
import { errorMessage } from '@/services/api';
import { printProtectedFile } from '@/services/fileTransfer';
import { printingJobService } from '@/services/printingService';
import { printingRequestService } from '@/services/printingRequestService';
import type { PrintingJob } from '@/services/types';
import { colors, radius, spacing, WIDE_BREAKPOINT } from '@/theme';
import { formatDate } from '@/utils/format';

const PAGE_SIZE = 10;

type Tab = { key: string; label: string; match: (j: PrintingJob) => boolean };
const TABS: Tab[] = [
  { key: 'queued', label: 'Queued', match: (j) => j.status === 'queued' || j.status === 'on_hold' },
  { key: 'printing', label: 'Printing', match: (j) => j.status === 'printing' },
  { key: 'pickup', label: 'Ready for Pickup', match: (j) => j.status === 'completed' },
  { key: 'claimed', label: 'Claimed', match: (j) => j.status === 'released' },
];

function PrintingQueue() {
  const { width } = useWindowDimensions();
  const isTable = width >= WIDE_BREAKPOINT - 200;
  const { user } = useAuth();
  const { confirm } = useDialog();
  const [search, setSearch] = useState('');
  const [faculty, setFaculty] = useState('');
  const [tab, setTab] = useState('queued');
  const [sortNeeded, setSortNeeded] = useState(true);
  const [page, setPage] = useState(1);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { data, loading, error: listError, reload } = useApiData(() => printingJobService.list(), [], { key: 'jobs:list' });
  const requests = useApiData(() => printingRequestService.list({ perPage: 100 }), [], { key: 'requests:all' });
  const jobs = data?.data ?? [];

  const neededBy = useMemo(() => {
    const map = new Map<string, string>();
    (requests.data?.data ?? []).forEach((r) => { if (r.examDate) map.set(r.id, r.examDate); });
    return map;
  }, [requests.data]);
  const dateNeeded = (j: PrintingJob) => neededBy.get(j.requestId) ?? j.createdAt;

  const facultyOptions = useMemo<Option[]>(() => {
    const names = [...new Set(jobs.map((j) => j.facultyName).filter(Boolean))].sort();
    return [{ label: 'All Faculties', value: '' }, ...names.map((n) => ({ label: n, value: n }))];
  }, [jobs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const active = TABS.find((t) => t.key === tab) ?? TABS[0];
    let rows = jobs.filter((j) =>
      active.match(j) &&
      (!q || `${j.subject} ${j.examType} ${j.facultyName} ${j.requestNumber}`.toLowerCase().includes(q)) &&
      (!faculty || j.facultyName === faculty),
    );
    rows = [...rows].sort((a, b) => (sortNeeded ? dateNeeded(a).localeCompare(dateNeeded(b)) : a.createdAt.localeCompare(b.createdAt)));
    return rows;
  }, [jobs, search, faculty, tab, sortNeeded, neededBy]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const paged = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const pick = (key: string) => {
    setTab(key);
    setPage(1);
  };

  const start = async (j: PrintingJob) => {
    const ok = await confirm({
      title: 'Start printing?',
      message: `This will open the questionnaire (${j.subject}, ${j.requestNumber ?? `#${j.requestId}`}) for printing — ${j.pages} pages × ${j.copies} copies — and move the job to Printing.`,
      confirmLabel: 'Start printing',
    });
    if (!ok) return;
    setBusy(j.id);
    setError(null);
    // Open the print tab inside the click gesture — pop-up blockers reject
    // windows created after awaits.
    const printWin = Platform.OS === 'web' ? window.open('', '_blank') : null;
    try {
      // Kick off the actual print job first — fetch the questionnaire and send
      // it to the printer, then mark the job as printing.
      const req = await printingRequestService.show(j.requestId);
      const file = req.files?.find((f) => f.fileType === 'questionnaire') ?? req.files?.[0];
      if (file) {
        await printProtectedFile(printingRequestService.fileDownloadPath(j.requestId, file.id), file.originalName, printWin);
      } else {
        printWin?.close();
      }
      await printingJobService.updateStatus(j.id, 'printing');
      await reload();
    } catch (e) {
      printWin?.close();
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const actionCell = (j: PrintingJob) => (
    <View style={styles.actionCell}>
      {j.status === 'on_hold' ? <Text style={styles.holdText}>On hold</Text> : null}

      {j.status === 'queued' || j.status === 'on_hold' ? (
        <Pressable accessibilityRole="button" onPress={() => start(j)} disabled={busy === j.id} style={[styles.actionBtn, busy === j.id && { opacity: 0.6 }]}>
          <Text style={styles.actionBtnText}>{busy === j.id ? '…' : 'Start'}</Text>
        </Pressable>
      ) : null}
      {j.status === 'printing' ? (
        <Pressable accessibilityRole="button" onPress={() => setDetailId(j.id)} style={styles.actionBtn}>
          <Text style={styles.actionBtnText}>Update</Text>
        </Pressable>
      ) : null}
      {j.status === 'completed' || j.status === 'released' ? (
        <Pressable accessibilityRole="button" accessibilityLabel="View job details" onPress={() => setDetailId(j.id)} style={styles.iconBtn}>
          <Ionicons name="eye-outline" size={15} color={colors.text} />
        </Pressable>
      ) : null}
    </View>
  );

  return (
    <Screen refreshing={loading} onRefresh={reload}>
      <Title subtitle={user!.role === 'admin' ? 'Monitor printing jobs across the Business Center' : 'Manage approved printing requests.'}>
        Printing Queue
      </Title>
      <ErrorBanner message={listError ?? error} onRetry={reload} />

      <View style={styles.tabs}>
        {TABS.map((t) => {
          const count = jobs.filter(t.match).length;
          const active = t.key === tab;
          return (
            <Pressable key={t.key} accessibilityRole="button" onPress={() => pick(t.key)} style={[styles.tab, active && styles.tabActive]}>
              <Text style={[styles.tabText, active && styles.tabTextActive]}>{t.label}</Text>
              <View style={[styles.tabCount, active && styles.tabCountActive]}>
                <Text style={[styles.tabCountText, active && { color: colors.primary }]}>{count}</Text>
              </View>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.toolbar}>
        <View style={styles.searchBox}>
          <Ionicons name="search" size={14} color={colors.textMuted} />
          <TextInput
            value={search}
            onChangeText={(v) => { setSearch(v); setPage(1); }}
            placeholder="Search request code, subject, or faculty..."
            placeholderTextColor={colors.textMuted}
            style={styles.searchInput}
          />
        </View>
        <View style={styles.toolbarField}>
          <DropdownField options={facultyOptions} value={faculty} onChange={(v) => { setFaculty(v); setPage(1); }} compact />
        </View>
        <Pressable accessibilityRole="button" onPress={() => setSortNeeded((v) => !v)} style={styles.sortBtn}>
          <Ionicons name="swap-vertical-outline" size={13} color={colors.text} />
          <Text style={styles.sortBtnText}>Sort: {sortNeeded ? 'Date needed' : 'Date queued'}</Text>
        </Pressable>
      </View>

      {loading && !data ? (
        <Loading />
      ) : !isTable ? (
        filtered.length === 0 ? (
          <View style={styles.table}>
            <Text style={styles.empty}>No {TABS.find((t) => t.key === tab)?.label.toLowerCase()} jobs.</Text>
          </View>
        ) : (
          <View style={{ gap: spacing.sm }}>
            {paged.map((j) => (
              <Pressable key={j.id} onPress={() => setDetailId(j.id)} style={({ pressed }) => [styles.mCard, pressed && { backgroundColor: '#F6F9F7' }]}>
                <View style={styles.mHead}>
                  <Text style={[styles.td, styles.codeText]} numberOfLines={1}>{j.requestNumber ?? `#${j.requestId}`}</Text>
                  <Text style={styles.mDate}>{formatDate(dateNeeded(j))}</Text>
                </View>
                <Text style={styles.mTitle} numberOfLines={2}>{j.subject} · {j.examType}</Text>
                <Text style={styles.mMeta} numberOfLines={1}>{j.facultyName}  •  {j.pages} pages × {j.copies} copies</Text>
                {actionCell(j)}
              </Pressable>
            ))}
          </View>
        )
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1 }}>
          <View style={styles.table}>
            <View style={[styles.tr, styles.thead]}>
              <Text style={[styles.th, styles.colCode]}>Request Code</Text>
              <Text style={[styles.th, styles.colSubject]}>Subject / Exam</Text>
              <Text style={[styles.th, styles.colFaculty]}>Faculty</Text>
              <Text style={[styles.th, styles.colSpec]}>Pages × Copies</Text>
              <Text style={[styles.th, styles.colDate]}>Date Needed</Text>
              <Text style={[styles.th, styles.colAction]}>Action</Text>
            </View>
            {filtered.length === 0 ? (
              <Text style={styles.empty}>No {TABS.find((t) => t.key === tab)?.label.toLowerCase()} jobs.</Text>
            ) : (
              paged.map((j, i) => (
                <Pressable key={j.id} onPress={() => setDetailId(j.id)} style={({ pressed }) => [styles.tr, i === paged.length - 1 && { borderBottomWidth: 0 }, pressed && { backgroundColor: '#F6F9F7' }]}>
                  <Text style={[styles.td, styles.colCode, styles.codeText]} numberOfLines={1}>{j.requestNumber ?? `#${j.requestId}`}</Text>
                  <Text style={[styles.td, styles.colSubject]} numberOfLines={1}>{j.subject} · {j.examType}</Text>
                  <Text style={[styles.td, styles.colFaculty]} numberOfLines={1}>{j.facultyName}</Text>
                  <Text style={[styles.td, styles.colSpec]}>{j.pages} × {j.copies}</Text>
                  <Text style={[styles.td, styles.colDate]}>{formatDate(dateNeeded(j))}</Text>
                  {actionCell(j)}
                </Pressable>
              ))
            )}
          </View>
        </ScrollView>
      )}
      {filtered.length > 0 ? (
        <Pagination page={safePage} lastPage={pageCount} total={filtered.length} perPage={PAGE_SIZE} loading={loading} onChange={setPage} />
      ) : null}

      <AppModal visible={!!detailId} onClose={() => setDetailId(null)} title="Printing job details" wide>
        {detailId ? <JobDetails id={detailId} inModal onUpdated={() => { setDetailId(null); void reload(); }} /> : null}
      </AppModal>
    </Screen>
  );
}

export default function PrintingQueueScreen() {
  return (
    <RoleGuard roles={['staff']}>
      <PrintingQueue />
    </RoleGuard>
  );
}

const styles = StyleSheet.create({
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.md },
  tab: {
    flexDirection: 'row', alignItems: 'center', gap: 7,
    borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm,
    paddingHorizontal: spacing.md, paddingVertical: 7, backgroundColor: colors.surface,
  },
  tabActive: { borderColor: colors.primary, backgroundColor: colors.primaryLight ?? '#E8F5E9' },
  tabText: { fontSize: 13, fontWeight: '600', color: colors.textMuted },
  tabTextActive: { color: colors.primary, fontWeight: '700' },
  tabCount: { backgroundColor: '#E5EAED', borderRadius: 999, minWidth: 20, paddingHorizontal: 6, paddingVertical: 1, alignItems: 'center' },
  tabCountActive: { backgroundColor: '#fff' },
  tabCountText: { fontSize: 10, fontWeight: '800', color: colors.text },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.md },
  searchBox: {
    flexDirection: 'row', alignItems: 'center', gap: 6, flexGrow: 1, flexBasis: 220,
    borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: spacing.sm + 2,
    height: 34, backgroundColor: colors.surface,
  },
  searchInput: { flex: 1, fontSize: 12, color: colors.text, height: '100%', outlineStyle: 'none' } as object,
  toolbarField: { flexBasis: 190, flexGrow: 1, maxWidth: 240 },
  sortBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: colors.border,
    borderRadius: radius.sm, paddingHorizontal: spacing.sm + 4, paddingVertical: 7, backgroundColor: colors.surface,
  },
  sortBtnText: { fontSize: 12, fontWeight: '600', color: colors.text },
  table: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.surface, minWidth: 720, flexGrow: 1 },
  tr: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border, gap: spacing.sm },
  thead: { backgroundColor: '#EAF3EC' },
  th: { fontSize: 12, fontWeight: '700', color: colors.text },
  td: { fontSize: 12, color: colors.text },
  codeText: { color: colors.primary, fontWeight: '700' },
  colCode: { flex: 1.4, minWidth: 0 },
  colSubject: { flex: 2, minWidth: 0 },
  colFaculty: { flex: 1.6, minWidth: 0 },
  colSpec: { flex: 1, minWidth: 0 },
  colDate: { flex: 1, minWidth: 0 },
  colAction: { flex: 1.1, minWidth: 0, flexDirection: 'row' },
  actionCell: { flex: 1.1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6 },
  empty: { fontSize: 12, color: colors.textMuted, padding: spacing.lg },
  mCard: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: spacing.md, backgroundColor: colors.surface, gap: 4 },
  mHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm },
  mTitle: { fontSize: 13, fontWeight: '600', color: colors.text },
  mMeta: { fontSize: 11, color: colors.textMuted, marginBottom: 4 },
  mDate: { fontSize: 11, color: colors.textMuted },
  holdText: { fontSize: 11, fontWeight: '700', color: colors.danger },
  actionBtn: { backgroundColor: colors.primary, borderRadius: radius.sm, paddingHorizontal: spacing.md, paddingVertical: 6 },
  actionBtnText: { fontSize: 11, fontWeight: '700', color: '#fff' },
  iconBtn: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, padding: 5, backgroundColor: colors.surface },
});
