import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { RoleGuard } from '@/components/RoleGuard';
import { DropdownField, EmptyState, ErrorBanner, Loading, Screen, StatusBadge, Tabs, Title } from '@/components/ui';
import { useApiData } from '@/hooks/useApiData';
import { api, errorMessage } from '@/services/api';
import { auditLogService } from '@/services/systemService';
import { printingRequestService } from '@/services/printingRequestService';
import type { AuditLog, AuditTrail } from '@/services/types';
import { colors, radius, spacing, WIDE_BREAKPOINT } from '@/theme';
import { formatDateTime, humanize } from '@/utils/format';

const CATEGORIES = [
  { label: 'All Categories', value: '' },
  { label: 'Authentication', value: 'auth' },
  { label: 'Users', value: 'user' },
  { label: 'Printing requests', value: 'print_request' },
  { label: 'Printing jobs', value: 'printing_job' },
  { label: 'Print rates', value: 'print_rate' },
  { label: 'Exam results', value: 'exam_result' },
  { label: 'Settings', value: 'setting' },
];

const PERIODS = [
  { label: 'All Dates', value: 'all' },
  { label: 'Today', value: 'today' },
  { label: 'This week', value: 'week' },
  { label: 'This month', value: 'month' },
];

const PER_PAGE_OPTIONS = [
  { label: '10', value: '10' },
  { label: '25', value: '25' },
  { label: '50', value: '50' },
];

function periodRange(p: string): { from?: string; to?: string } {
  const today = new Date();
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  if (p === 'today') return { from: iso(today), to: iso(today) };
  if (p === 'week') {
    const start = new Date(today);
    start.setDate(today.getDate() - today.getDay() + 1); // Monday
    return { from: iso(start), to: iso(today) };
  }
  if (p === 'month') return { from: iso(new Date(today.getFullYear(), today.getMonth(), 1)), to: iso(today) };
  return {};
}

function actionBadge(action: string): { bg: string; fg: string } {
  const a = action.toLowerCase();
  if (a.includes('logout') || a.includes('rejected') || a.includes('deleted') || a.includes('cancelled')) return { bg: '#FDECEA', fg: '#C0392B' };
  if (a.includes('login') || a.includes('approved') || a.includes('completed') || a.includes('released')) return { bg: '#E5F3EA', fg: '#1E7B45' };
  if (a.includes('queued') || a.includes('returned') || a.includes('hold')) return { bg: '#FFF4DB', fg: '#B07503' };
  if (a.includes('submitted') || a.includes('printing') || a.includes('review')) return { bg: '#E3EDF7', fg: '#2D5F8A' };
  return { bg: '#EEF1F4', fg: colors.textMuted };
}

function AuditLogs() {
  const { width } = useWindowDimensions();
  const isTable = width >= WIDE_BREAKPOINT - 300;
  const params = useLocalSearchParams<{ search?: string; tab?: string }>();
  const router = useRouter();
  const [tab, setTabState] = useState<'logs' | 'trail'>(params.tab === 'trail' ? 'trail' : 'logs');
  const setTab = (v: 'logs' | 'trail') => {
    setTabState(v);
    router.setParams({ tab: v === 'trail' ? 'trail' : '' });
  };

  // Keep the view in sync when the sidebar links switch the ?tab= param.
  useEffect(() => {
    setTabState(params.tab === 'trail' ? 'trail' : 'logs');
  }, [params.tab]);

  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState('10');
  const [action, setAction] = useState('');
  const [period, setPeriod] = useState('all');
  const [search, setSearch] = useState(params.search ?? '');
  const [applied, setApplied] = useState(params.search ?? '');
  const [expanded, setExpanded] = useState<string | null>(null);

  const range = periodRange(period);
  const { data, loading, error, reload } = useApiData(
    () => auditLogService.list({ page, perPage: Number(perPage), action, search: applied, ...range }),
    [page, perPage, action, applied, period],
    { key: `audit:${page}:${perPage}:${action}:${applied}:${period}` },
  );

  const [trailCode, setTrailCode] = useState('');
  const [trail, setTrail] = useState<AuditTrail | null>(null);
  const [trailError, setTrailError] = useState<string | null>(null);
  const [trailLoading, setTrailLoading] = useState(false);
  const [trailPage, setTrailPage] = useState(1);

  // Unconditional loads — the shared cache prefetches these even on the Logs
  // tab, so switching to Audit Trail is instant. (Conditional loaders would
  // cache `null` under the same key and stall the table.)
  const trailList = useApiData(
    () => auditLogService.trailList({ page: trailPage, perPage: 10 }),
    [trailPage],
    { key: `audit:trails:${trailPage}` },
  );

  const recentRequests = useApiData(
    () => printingRequestService.list({ perPage: 50 }),
    [],
    { key: 'audit:trail:requests' },
  );
  const codeOptions = useMemo(
    () => [
      { label: 'All requests', value: '' },
      ...(recentRequests.data?.data ?? []).map((r) => ({ label: `${r.requestNumber ?? `#${r.id}`} — ${r.subject ?? ''}`, value: r.requestNumber ?? String(r.id) })),
    ],
    [recentRequests.data],
  );

  const runTrail = async (codeArg?: string) => {
    const code = (codeArg ?? trailCode).trim();
    if (!code) {
      setTrailCode('');
      setTrail(null);
      setTrailError(null);
      return;
    }
    setTrailCode(code);
    setTrailLoading(true);
    setTrailError(null);
    try {
      setTrail(await auditLogService.trail(code));
    } catch (e) {
      setTrail(null);
      setTrailError(errorMessage(e));
    } finally {
      setTrailLoading(false);
    }
  };

  const total = data?.meta.total ?? 0;
  const lastPage = data?.meta.last_page ?? 1;
  const pp = Number(perPage);
  const showing = data ? `Showing ${total === 0 ? 0 : (page - 1) * pp + 1}–${Math.min(total, page * pp)} of ${total} logs` : '';

  return (
    <Screen refreshing={loading} onRefresh={reload}>
      <Title subtitle="Monitor user activities and view the history of specific records.">Audit Logs & Audit Trail</Title>

      <Tabs
        tabs={[
          { key: 'logs', label: 'Audit Logs' },
          { key: 'trail', label: 'Audit Trail' },
        ]}
        value={tab}
        onChange={(v) => setTab(v as typeof tab)}
      />

      {tab === 'logs' ? (
        <View style={styles.panel}>
          <View style={styles.filterRow}>
            <TextInput
              value={search}
              onChangeText={setSearch}
              onSubmitEditing={() => { setPage(1); setApplied(search); }}
              placeholder="Search by user, action, or record no..."
              placeholderTextColor={colors.textMuted}
              style={styles.searchInput}
            />
            <View style={{ width: 170 }}>
              <DropdownField compact options={CATEGORIES} value={action} onChange={(v) => { setPage(1); setAction(v); }} displayValue={action ? CATEGORIES.find((o) => o.value === action)?.label : ''} placeholder="All Categories" />
            </View>
            <View style={{ width: 170 }}>
              <DropdownField compact icon="calendar-outline" options={PERIODS} value={period} onChange={(v) => { setPage(1); setPeriod(v); }} displayValue={period === 'all' ? '' : PERIODS.find((o) => o.value === period)?.label} placeholder="Select date range" />
            </View>
            <Pressable accessibilityRole="button" onPress={() => { setPage(1); setApplied(search); }} style={styles.searchBtn}>
              <Text style={styles.searchBtnText}>Search</Text>
            </Pressable>
          </View>

          <ErrorBanner message={error} onRetry={reload} />

          {loading && !data ? (
            <Loading />
          ) : data && data.data.length === 0 ? (
            <EmptyState title="No audit entries found" />
          ) : data ? (
            <>
              {isTable ? (
                <View style={styles.tHead}>
                  <Text style={[styles.tHeadCell, { flex: 1.4 }]}>Date & Time</Text>
                  <Text style={[styles.tHeadCell, { flex: 1.6 }]}>User</Text>
                  <Text style={[styles.tHeadCell, { flex: 1.2 }]}>Action</Text>
                  <Text style={[styles.tHeadCell, { flex: 3 }]}>Description</Text>
                </View>
              ) : null}
              {data.data.map((log: AuditLog) => {
                const badge = actionBadge(log.action);
                const open = expanded === log.id;
                const pill = (
                  <View style={[styles.actionPill, { backgroundColor: badge.bg }]}>
                    <Text style={{ fontSize: 11, fontWeight: '700', color: badge.fg }} numberOfLines={1}>{humanize(log.action.split('.').pop() ?? log.action)}</Text>
                  </View>
                );
                const changes = open ? (
                  <View style={styles.changeBox}>
                    <Text style={styles.changeMeta}>{log.action}{log.auditableType ? ` · ${log.auditableType} #${log.auditableId}` : ''}{log.ipAddress ? ` · ${log.ipAddress}` : ''}</Text>
                    {[...new Set([...Object.keys(log.oldValues ?? {}), ...Object.keys(log.newValues ?? {})])].map((key) => (
                      <Text key={key} style={styles.changeLine}>
                        <Text style={{ fontWeight: '700' }}>{key}: </Text>
                        <Text style={{ color: colors.danger }}>{JSON.stringify(log.oldValues?.[key] ?? null)}</Text>
                        {' → '}
                        <Text style={{ color: colors.success }}>{JSON.stringify(log.newValues?.[key] ?? null)}</Text>
                      </Text>
                    ))}
                  </View>
                ) : null;
                return isTable ? (
                  <Pressable key={log.id} onPress={() => setExpanded(open ? null : log.id)} style={styles.tRow}>
                    <Text style={[styles.tCell, { flex: 1.4 }]} numberOfLines={2}>{formatDateTime(log.createdAt)}</Text>
                    <Text style={[styles.tCell, { flex: 1.6 }]} numberOfLines={1}>{log.user ?? 'System'}</Text>
                    <View style={{ flex: 1.2 }}>{pill}</View>
                    <View style={{ flex: 3 }}>
                      <Text style={styles.tCell}>{log.description ?? '—'}</Text>
                      {changes}
                    </View>
                  </Pressable>
                ) : (
                  <Pressable key={log.id} onPress={() => setExpanded(open ? null : log.id)} style={styles.mCard}>
                    <View style={styles.mCardHead}>
                      <Text style={styles.mUser} numberOfLines={1}>{log.user ?? 'System'}</Text>
                      {pill}
                    </View>
                    <Text style={styles.mDate}>{formatDateTime(log.createdAt)}</Text>
                    <Text style={styles.tCell}>{log.description ?? '—'}</Text>
                    {changes}
                  </Pressable>
                );
              })}

              <View style={styles.pagerRow}>
                <Text style={styles.muted}>{showing}</Text>
                <View style={styles.pagerRight}>
                  <Text style={styles.muted}>Rows per page:</Text>
                  <View style={{ width: 80 }}>
                    <DropdownField compact options={PER_PAGE_OPTIONS} value={perPage} onChange={(v) => { setPage(1); setPerPage(v); }} />
                  </View>
                  <Pressable accessibilityRole="button" disabled={page <= 1 || loading} onPress={() => setPage(page - 1)} style={[styles.navBtn, (page <= 1 || loading) && { opacity: 0.4 }]}>
                    <Ionicons name="chevron-back" size={13} color={colors.text} />
                    <Text style={styles.navBtnText}>Previous</Text>
                  </Pressable>
                  <Pressable accessibilityRole="button" disabled={page >= lastPage || loading} onPress={() => setPage(page + 1)} style={[styles.navBtn, (page >= lastPage || loading) && { opacity: 0.4 }]}>
                    <Text style={styles.navBtnText}>Next</Text>
                    <Ionicons name="chevron-forward" size={13} color={colors.text} />
                  </Pressable>
                </View>
              </View>
            </>
          ) : null}
        </View>
      ) : (
        <View style={styles.panel}>
          <View style={styles.filterRow}>
            <TextInput
              value={trailCode}
              onChangeText={setTrailCode}
              onSubmitEditing={() => runTrail()}
              placeholder="Enter request code (e.g., EPR-2026-000261)"
              placeholderTextColor={colors.textMuted}
              style={styles.searchInput}
            />
            <View style={{ width: 260 }}>
              <DropdownField compact icon="document-text-outline" options={codeOptions} value={trailCode} onChange={(v) => runTrail(v)} displayValue={trailCode || undefined} placeholder={recentRequests.loading ? 'Loading requests…' : 'Recent requests'} />
            </View>
            <Pressable accessibilityRole="button" onPress={() => runTrail()} disabled={trailLoading} style={[styles.searchBtn, trailLoading && { opacity: 0.6 }]}>
              <Text style={styles.searchBtnText}>{trailLoading ? 'Searching…' : 'Search'}</Text>
            </Pressable>
          </View>

          <ErrorBanner message={trailError ?? trailList.error} onRetry={trailList.reload} />
          {trailLoading ? <Loading /> : null}

          {trail ? (
            <View style={styles.trailCard}>
              <View style={styles.trailHeader}>
                <Text style={styles.trailTitle}>Audit Trail – {trail.requestNumber}</Text>
                <Text style={styles.trailMeta}>{[trail.subject, trail.examType, trail.facultyName].filter(Boolean).join(' · ')}</Text>
              </View>
              <View style={[styles.tHead, { paddingHorizontal: spacing.md }]}>
                <Text style={[styles.tHeadCell, { flex: 1.4 }]}>Date & Time</Text>
                <Text style={[styles.tHeadCell, { flex: 1.8 }]}>Action</Text>
                <Text style={[styles.tHeadCell, { flex: 2 }]}>Performed By</Text>
                <Text style={[styles.tHeadCell, { flex: 1.8 }]}>From → To</Text>
                <Text style={[styles.tHeadCell, { flex: 1 }]}>Status</Text>
              </View>
              {trail.history.length === 0 ? (
                <Text style={[styles.muted, { padding: spacing.md }]}>No status changes recorded yet.</Text>
              ) : (
                trail.history.map((h) => (
                  <View key={h.id} style={[styles.tRow, { paddingHorizontal: spacing.md }]}>
                    <Text style={[styles.tCell, { flex: 1.4 }]} numberOfLines={2}>{formatDateTime(h.createdAt)}</Text>
                    <Text style={[styles.tCell, { flex: 1.8, fontWeight: '600' }]} numberOfLines={2}>{h.action}</Text>
                    <Text style={[styles.tCell, { flex: 2 }]} numberOfLines={1}>
                      {h.performedBy}{h.performedByRole ? ` (${humanize(h.performedByRole)})` : ''}
                    </Text>
                    <Text style={[styles.tCell, { flex: 1.8 }]} numberOfLines={2}>
                      {h.fromStatus ? humanize(h.fromStatus) : '—'} → {humanize(h.toStatus)}
                    </Text>
                    <View style={{ flex: 1 }}><StatusBadge status={h.toStatus} /></View>
                  </View>
                ))
              )}
            </View>
          ) : trailList.data ? (
            <View style={styles.trailCard}>
              <View style={styles.trailHeader}>
                <Text style={styles.trailTitle}>Audit Trail – All Requests</Text>
                <Text style={styles.trailMeta}>Complete status-change history of every printing request — pick a code above to trace just one.</Text>
              </View>
              <View style={[styles.tHead, { paddingHorizontal: spacing.md }]}>
                <Text style={[styles.tHeadCell, { flex: 1.4 }]}>Date & Time</Text>
                <Text style={[styles.tHeadCell, { flex: 1.4 }]}>Request</Text>
                <Text style={[styles.tHeadCell, { flex: 1.6 }]}>Action</Text>
                <Text style={[styles.tHeadCell, { flex: 2 }]}>Performed By</Text>
                <Text style={[styles.tHeadCell, { flex: 1.8 }]}>From → To</Text>
              </View>
              {trailList.data.data.length === 0 ? (
                <Text style={[styles.muted, { padding: spacing.md }]}>No status changes recorded yet.</Text>
              ) : (
                trailList.data.data.map((h) => (
                  <Pressable key={h.id} onPress={() => h.requestNumber && runTrail(h.requestNumber)} style={[styles.tRow, { paddingHorizontal: spacing.md }]}>
                    <Text style={[styles.tCell, { flex: 1.4 }]} numberOfLines={2}>{formatDateTime(h.createdAt)}</Text>
                    <View style={{ flex: 1.4 }}>
                      <Text style={[styles.tCell, { color: colors.primary, fontWeight: '700' }]} numberOfLines={1}>{h.requestNumber ?? '—'}</Text>
                      <Text style={{ fontSize: 10, color: colors.textMuted }} numberOfLines={1}>{h.subject ?? ''}</Text>
                    </View>
                    <Text style={[styles.tCell, { flex: 1.6, fontWeight: '600' }]} numberOfLines={2}>{h.action}</Text>
                    <Text style={[styles.tCell, { flex: 2 }]} numberOfLines={1}>
                      {h.performedBy}{h.performedByRole ? ` (${humanize(h.performedByRole)})` : ''}
                    </Text>
                    <Text style={[styles.tCell, { flex: 1.8 }]} numberOfLines={2}>
                      {h.fromStatus ? humanize(h.fromStatus) : '—'} → {humanize(h.toStatus)}
                    </Text>
                  </Pressable>
                ))
              )}
              <View style={[styles.pagerRow, { paddingHorizontal: spacing.md, paddingBottom: spacing.sm }]}>
                <Text style={styles.muted}>
                  {`Showing ${trailList.data.meta.total === 0 ? 0 : (trailList.data.meta.current_page - 1) * trailList.data.meta.per_page + 1}–${Math.min(trailList.data.meta.total, trailList.data.meta.current_page * trailList.data.meta.per_page)} of ${trailList.data.meta.total} logs`}
                </Text>
                <View style={styles.pagerRight}>
                  <Pressable accessibilityRole="button" disabled={trailList.data.meta.current_page <= 1 || trailList.loading} onPress={() => setTrailPage(trailList.data!.meta.current_page - 1)} style={[styles.navBtn, (trailList.data.meta.current_page <= 1 || trailList.loading) && { opacity: 0.4 }]}>
                    <Ionicons name="chevron-back" size={13} color={colors.text} />
                    <Text style={styles.navBtnText}>Previous</Text>
                  </Pressable>
                  <Pressable accessibilityRole="button" disabled={trailList.data.meta.current_page >= trailList.data.meta.last_page || trailList.loading} onPress={() => setTrailPage(trailList.data!.meta.current_page + 1)} style={[styles.navBtn, (trailList.data.meta.current_page >= trailList.data.meta.last_page || trailList.loading) && { opacity: 0.4 }]}>
                    <Text style={styles.navBtnText}>Next</Text>
                    <Ionicons name="chevron-forward" size={13} color={colors.text} />
                  </Pressable>
                </View>
              </View>
            </View>
          ) : !trailLoading && !trailError ? (
            <Loading />
          ) : null}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  panel: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: spacing.md, backgroundColor: colors.surface },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, alignItems: 'center', marginBottom: spacing.sm },
  searchInput: {
    flex: 1, minWidth: 220, height: 34, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm,
    paddingHorizontal: spacing.sm + 2, fontSize: 12, color: colors.text, backgroundColor: colors.surface, outlineStyle: 'none',
  } as object,
  searchBtn: { backgroundColor: colors.primary, borderRadius: radius.sm, paddingHorizontal: spacing.lg, paddingVertical: 8, justifyContent: 'center' },
  searchBtnText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  tHead: { flexDirection: 'row', backgroundColor: '#E9F3EC', borderRadius: 6, paddingHorizontal: spacing.sm, paddingVertical: 9, gap: spacing.sm, marginTop: spacing.xs },
  tHeadCell: { fontSize: 11, fontWeight: '700', color: colors.text },
  tRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.sm, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border },
  tCell: { fontSize: 12, color: colors.text },
  actionPill: { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
  mCard: { borderBottomWidth: 1, borderBottomColor: colors.border, paddingVertical: 10, paddingHorizontal: spacing.sm, gap: 4 },
  mCardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  mUser: { fontSize: 12.5, fontWeight: '700', color: colors.text, flexShrink: 1 },
  mDate: { fontSize: 11, color: colors.textMuted },
  changeBox: { marginTop: 6, backgroundColor: colors.background, borderRadius: 6, padding: spacing.sm },
  changeMeta: { fontSize: 11, color: colors.textMuted, marginBottom: 4 },
  changeLine: { fontSize: 12, color: colors.text },
  muted: { fontSize: 12, color: colors.textMuted },
  pagerRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, marginTop: spacing.md },
  pagerRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  navBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderColor: colors.border, borderRadius: 6, backgroundColor: colors.surface, paddingHorizontal: 10, paddingVertical: 5 },
  navBtnText: { fontSize: 12, fontWeight: '600', color: colors.text },
  trailCard: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, overflow: 'hidden', marginTop: spacing.xs },
  trailHeader: { backgroundColor: '#DFF0E4', paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  trailTitle: { fontSize: 14, fontWeight: '800', color: colors.text },
  trailMeta: { fontSize: 12, color: colors.textMuted, marginTop: 2 },
});

export default function AuditLogsScreen() {
  return (
    <RoleGuard roles={['admin']}>
      <AuditLogs />
    </RoleGuard>
  );
}
