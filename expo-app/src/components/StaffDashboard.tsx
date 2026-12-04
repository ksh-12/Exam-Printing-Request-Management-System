import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { router, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { ColumnChart } from '@/components/BarChart';
import { ErrorBanner, Loading, ProgressBar, StatusBadge } from '@/components/ui';
import { useApiData } from '@/hooks/useApiData';
import { printingJobService } from '@/services/printingService';
import { printingRequestService } from '@/services/printingRequestService';
import type { DashboardData, PrintingJob } from '@/services/types';
import { colors, radius, spacing, WIDE_BREAKPOINT } from '@/theme';
import { formatDate } from '@/utils/format';

const OPEN_STATUSES = new Set(['submitted', 'under_review', 'recommended_for_approval', 'approved', 'queued', 'printing']);
const DONE_STATUSES = new Set(['completed', 'released']);


function dueLabel(d: string | null): string {
  if (!d) return '—';
  const date = new Date(`${d}T00:00:00`);
  const today = new Date();
  return date.toDateString() === today.toDateString() ? 'Today' : formatDate(d);
}

/** Staff "Reproduction Office" dashboard matching the mockup. */
export function StaffDashboard({ dash }: { dash: DashboardData | undefined }) {
  const { width } = useWindowDimensions();
  const isWide = width >= WIDE_BREAKPOINT;
  const requests = useApiData(() => printingRequestService.list({ perPage: 100 }), [], { key: 'requests:all' });
  const jobs = useApiData(() => printingJobService.list(), [], { key: 'jobs:list' });

  const dueRows = useMemo(() => {
    const live = (requests.data?.data ?? [])
      .filter((r) => OPEN_STATUSES.has(r.status))
      .sort((a, b) => (a.examDate ?? '9999').localeCompare(b.examDate ?? '9999'))
      .slice(0, 5)
      .map((r) => ({
        num: r.requestNumber ?? `#${r.id}`,
        faculty: r.facultyName ?? '—',
        exam: `${r.subject} · ${r.examTitle || r.examType}`,
        spec: `${r.pages} × ${r.copies}`,
        needed: dueLabel(r.examDate),
        status: r.status,
      }));
    return live;
  }, [requests.data]);

  const cardNum = (...keys: string[]) => {
    const card = dash?.cards?.find((c) => keys.some((k) => c.key.toLowerCase().includes(k)));
    return card ? Number(card.value) || 0 : null;
  };
  const stats = [
    { label: 'Requests to review', value: cardNum('review', 'pending') ?? 0, icon: 'file-tray-full-outline' as const, bg: colors.warningLight, fg: colors.warning },
    { label: 'Approved · in queue', value: cardNum('approv', 'queue') ?? 0, icon: 'checkmark-circle-outline' as const, bg: colors.successLight, fg: colors.primary },
    { label: 'Printing now', value: cardNum('print', 'progress', 'active') ?? 0, icon: 'print-outline' as const, bg: colors.purpleLight, fg: colors.purple },
    { label: 'Open printing issue', value: cardNum('issue') ?? 0, icon: 'warning-outline' as const, bg: colors.dangerLight, fg: colors.danger },
  ];

  const jobList: PrintingJob[] = jobs.data?.data ?? [];
  // Today's Workload counts only sheets from real faculty requests (Sir PJ and
  // Sir Uriel) — jobs not linked to a faculty submission are excluded.
  const facultyNames = useMemo(
    () => new Set((requests.data?.data ?? []).map((r) => (r.facultyName ?? '').trim().toLowerCase()).filter(Boolean)),
    [requests.data],
  );
  const facultyJobs = facultyNames.size ? jobList.filter((j) => facultyNames.has((j.facultyName ?? '').trim().toLowerCase())) : jobList;
  const sheetsDone = facultyJobs.filter((j) => DONE_STATUSES.has(j.status)).reduce((s, j) => s + j.pages * j.copies, 0);
  const sheetsTotal = facultyJobs.reduce((s, j) => s + j.pages * j.copies, 0);
  const jobsDone = facultyJobs.filter((j) => DONE_STATUSES.has(j.status)).length;
  const workload = {
    sheets: [sheetsDone, Math.max(sheetsTotal, 1)],
    jobs: [jobsDone, Math.max(facultyJobs.length, 1)],
  };

  const printers = jobList.length
    ? jobList.slice(0, 3).map((j) => ({
        key: j.id,
        name: j.assignedTo || `Printer #${j.queuePosition ?? j.id}`,
        note: j.status === 'printing' ? `Printing ${j.requestNumber ?? j.requestId}` : j.status === 'on_hold' ? 'On hold' : 'Idle',
        issue: j.status === 'on_hold',
      }))
    : [];

  const weekly = dash?.monthlyRequests?.length
    ? dash.monthlyRequests.map((m) => ({ label: m.month, value: m.requests, color: colors.leaf }))
    : [];

  const activityRows = (dash?.recentNotifications ?? [])
    .slice(0, 3)
    .map((n) => ({ icon: 'checkmark-circle' as const, color: colors.primary, text: n.data.title ?? n.data.message ?? 'Notification', time: formatDate(n.createdAt) }));

  return (
    <View>
      <ErrorBanner message={requests.error} onRetry={requests.reload} />
      <View style={styles.statRow}>
        {stats.map((s) => (
          <View key={s.label} style={styles.stat}>
            <View style={[styles.statIcon, { backgroundColor: s.bg }]}>
              <Ionicons name={s.icon} size={18} color={s.fg} />
            </View>
            <View>
              <Text style={styles.statValue}>{s.value}</Text>
              <Text style={styles.statLabel} numberOfLines={1}>{s.label}</Text>
            </View>
          </View>
        ))}
      </View>

      <View style={isWide ? styles.twoCol : undefined}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={styles.card}>
            <View style={styles.cardHead}>
              <Text style={styles.cardTitle}>Due Soon</Text>
              <Pressable accessibilityRole="link" onPress={() => router.navigate('/queue' as Href)}>
                <Text style={styles.linkText}>Open queue</Text>
              </Pressable>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={{ minWidth: 640 }}>
                <View style={styles.tHead}>
                  {['REQUEST', 'FACULTY', 'SUBJECT / EXAM', 'PAGES × COPIES', 'NEEDED', 'STATUS'].map((h, i) => (
                    <Text key={h} style={[styles.tHeadCell, i === 2 && { flex: 1.4 }]}>{h}</Text>
                  ))}
                </View>
                {dueRows.length === 0 ? (
                  <Text style={[styles.tCell, { color: colors.textMuted, paddingVertical: 14 }]}>No requests due soon.</Text>
                ) : null}
                {dueRows.map((r) => (
                  <View key={r.num} style={styles.tRow}>
                    <Text style={[styles.tCell, styles.reqNum]} numberOfLines={1}>{r.num}</Text>
                    <Text style={styles.tCell} numberOfLines={1}>{r.faculty}</Text>
                    <Text style={[styles.tCell, { flex: 1.4 }]} numberOfLines={1}>{r.exam}</Text>
                    <Text style={styles.tCell}>{r.spec}</Text>
                    <Text style={[styles.tCell, r.needed === 'Today' && { color: colors.danger, fontWeight: '700' }]}>{r.needed}</Text>
                    <View style={{ flex: 1 }}><StatusBadge status={r.status} /></View>
                  </View>
                ))}
              </View>
            </ScrollView>
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Jobs Completed · This Week</Text>
            <ColumnChart data={weekly} height={120} />
          </View>
        </View>

        <View style={isWide ? styles.sideCol : undefined}>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Today's Workload</Text>
            <View style={styles.workRow}>
              <Text style={styles.workLabel}>Sheets printed</Text>
              <Text style={styles.workValue}>{workload.sheets[0].toLocaleString()} / {workload.sheets[1].toLocaleString()}</Text>
            </View>
            <ProgressBar value={workload.sheets[0]} total={workload.sheets[1]} color={colors.leaf} />
            <View style={[styles.workRow, { marginTop: spacing.md }]}>
              <Text style={styles.workLabel}>Jobs completed</Text>
              <Text style={styles.workValue}>{workload.jobs[0]} / {workload.jobs[1]}</Text>
            </View>
            <ProgressBar value={workload.jobs[0]} total={workload.jobs[1]} color={colors.leaf} />
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Printers</Text>
            {printers.length === 0 ? <Text style={styles.printerNote}>No active print jobs yet.</Text> : null}
            {printers.map((p) => (
              <View key={p.key} style={styles.printerRow}>
                <View style={[styles.printerIcon, { backgroundColor: p.issue ? colors.dangerLight : colors.successLight }]}>
                  <Ionicons name="print-outline" size={16} color={p.issue ? colors.danger : colors.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.printerName} numberOfLines={1}>{p.name}</Text>
                  <Text style={styles.printerNote} numberOfLines={1}>{p.note}</Text>
                </View>
                <View style={[styles.statusChip, { backgroundColor: p.issue ? colors.dangerLight : colors.successLight }]}>
                  <Text style={[styles.statusChipText, { color: p.issue ? colors.danger : colors.primary }]}>{p.issue ? 'Issue' : 'Online'}</Text>
                </View>
              </View>
            ))}
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Recent Activity</Text>
            {activityRows.length === 0 ? <Text style={styles.activityTime}>No recent activity.</Text> : null}
            {activityRows.map((a, i) => (
              <View key={i} style={styles.activityRow}>
                <Ionicons name={a.icon} size={18} color={a.color} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.activityText} numberOfLines={1}>{a.text}</Text>
                  <Text style={styles.activityTime}>{a.time}</Text>
                </View>
              </View>
            ))}
          </View>
        </View>
      </View>
      {jobs.loading && !jobs.data ? <Loading /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  statRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginBottom: spacing.md },
  stat: {
    flexGrow: 1,
    flexBasis: 170,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.lg,
  },
  statIcon: { width: 40, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  statValue: { fontSize: 20, fontWeight: '800', color: colors.text },
  statLabel: { fontSize: 11, color: colors.textMuted },
  twoCol: { flexDirection: 'row', gap: spacing.lg, alignItems: 'flex-start' },
  sideCol: { width: 300, flexShrink: 0 },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.lg,
    marginBottom: spacing.md,
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.sm },
  cardTitle: { fontSize: 14, fontWeight: '700', color: colors.text, marginBottom: spacing.sm },
  linkText: { fontSize: 12, color: colors.primary, fontWeight: '600' },
  tHead: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: colors.border, paddingBottom: 7, gap: spacing.sm },
  tHeadCell: { flex: 1, fontSize: 10, fontWeight: '700', color: colors.textMuted, letterSpacing: 0.4 },
  tRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border, gap: spacing.sm },
  tCell: { flex: 1, fontSize: 12, color: colors.text },
  reqNum: { color: colors.primary, fontWeight: '600' },
  workRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 },
  workLabel: { fontSize: 12, fontWeight: '600', color: colors.text },
  workValue: { fontSize: 12, fontWeight: '700', color: colors.textMuted },
  printerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm },
  printerIcon: { width: 34, height: 34, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  printerName: { fontSize: 12, fontWeight: '700', color: colors.text },
  printerNote: { fontSize: 11, color: colors.textMuted, marginTop: 1 },
  statusChip: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  statusChipText: { fontSize: 11, fontWeight: '700' },
  activityRow: { flexDirection: 'row', gap: spacing.sm, paddingVertical: 8, alignItems: 'flex-start' },
  activityText: { fontSize: 12, color: colors.text, fontWeight: '600' },
  activityTime: { fontSize: 11, color: colors.textMuted, marginTop: 1 },
});
