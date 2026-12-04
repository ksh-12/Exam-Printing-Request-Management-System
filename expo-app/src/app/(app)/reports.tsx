import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { BarChart } from '@/components/BarChart';
import { RoleGuard } from '@/components/RoleGuard';
import { ErrorBanner, Loading, Screen, StatusBadge, Title } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { useApiData } from '@/hooks/useApiData';
import { errorMessage } from '@/services/api';
import { downloadProtectedFile, escapeHtml, printHtml } from '@/services/fileTransfer';
import { printingJobService } from '@/services/printingService';
import { reportService, type DateRange } from '@/services/systemService';
import type { PrintingJob, PrintingReport } from '@/services/types';
import { colors, radius, spacing, statusColors, WIDE_BREAKPOINT } from '@/theme';
import { formatCurrency, formatDate, formatNumber, humanize, isValidDate } from '@/utils/format';

/* -------------------------------------------------------------------------- */

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function rangeFor(preset: 'today' | 'week' | 'month'): DateRange {
  const now = new Date();
  const to = iso(now);
  if (preset === 'today') return { from: to, to };
  if (preset === 'month') return { from: iso(new Date(now.getFullYear(), now.getMonth(), 1)), to };
  const monday = new Date(now);
  monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  return { from: iso(monday), to };
}

function reportHtml(report: PrintingReport, range: DateRange) {
  const rows = report.byMonth.map((m) => `<tr><td>${escapeHtml(m.month)}</td><td>${m.requests}</td><td>${m.copies}</td><td>${formatCurrency(m.cost)}</td></tr>`).join('');
  const statuses = Object.entries(report.byStatus).map(([s, c]) => `<tr><td>${escapeHtml(humanize(s))}</td><td>${c}</td></tr>`).join('');
  return `<html><head><meta charset="utf-8"><title>Printing Report</title>
  <style>body{font-family:Arial,sans-serif;padding:24px;color:#1c2430}h1{color:#0B6E3A;margin:0}table{border-collapse:collapse;width:100%;margin:12px 0}td,th{border:1px solid #ccc;padding:6px;text-align:left}th{background:#E7F4EC}</style></head>
  <body><h1>Mindoro State University – Business Center</h1><h2>Examination Printing Report</h2>
  <p>Period: ${escapeHtml(range.from || 'beginning')} to ${escapeHtml(range.to || 'today')}</p>
  <table><tr><th>Total requests</th><th>Total copies</th><th>Total pages</th><th>Estimated cost</th><th>Issues</th></tr>
  <tr><td>${report.totals.requests}</td><td>${report.totals.copies}</td><td>${report.totals.pages}</td><td>${formatCurrency(report.totals.estimatedCost)}</td><td>${report.totals.issues}</td></tr></table>
  <h3>Requests by status</h3><table><tr><th>Status</th><th>Count</th></tr>${statuses}</table>
  <h3>Monthly summary</h3><table><tr><th>Month</th><th>Requests</th><th>Copies</th><th>Cost</th></tr>${rows}</table>
  <p style="font-size:11px;color:#666">Generated ${escapeHtml(new Date().toLocaleString())}</p></body></html>`;
}

function HistoryReports() {
  const { user } = useAuth();
  const isAdmin = user!.role === 'admin';
  const { width } = useWindowDimensions();
  const isWide = width >= WIDE_BREAKPOINT;

  const [preset, setPreset] = useState<'today' | 'week' | 'month' | 'custom'>('week');
  const [range, setRange] = useState<DateRange>(() => rangeFor('week'));
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [rangeError, setRangeError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const report = useApiData(() => reportService.printing(range), [range.from, range.to], { key: `reports:${range.from}:${range.to}` });
  const jobs = useApiData(() => printingJobService.list(), [], { key: 'jobs:list' });

  const pickPreset = (p: typeof preset) => {
    setPreset(p);
    setRangeError(null);
    if (p !== 'custom') setRange(rangeFor(p));
  };

  const applyCustom = () => {
    if ((from && !isValidDate(from)) || (to && !isValidDate(to))) {
      setRangeError('Dates must use the format YYYY-MM-DD.');
      return;
    }
    if (from && to && to < from) {
      setRangeError('The end date must be after the start date.');
      return;
    }
    setRangeError(null);
    setRange({ from: from || undefined, to: to || undefined });
  };

  const exportCsv = async () => {
    setBusy('csv');
    setActionError(null);
    try {
      await downloadProtectedFile(reportService.printingExportPath(range), `printing-report-${Date.now()}.csv`);
    } catch (e) {
      setActionError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const print = async () => {
    if (!report.data) return;
    setActionError(null);
    try {
      await printHtml(reportHtml(report.data, range));
    } catch (e) {
      setActionError(errorMessage(e));
    }
  };

  const realJobs = jobs.data?.data ?? [];
  const isDemo = false;
  const rows = realJobs;

  const stats = useMemo(() => {
    const done = rows.filter((j) => j.status === 'completed' || j.status === 'released');
    const sheets = done.reduce((sum, j) => sum + j.copies * Math.ceil(j.pages / 2), 0);
    return {
      jobsCompleted: done.length,
      sheetsPrinted: report.data?.totals.pages ?? sheets,
      requestsReviewed: report.data?.totals.requests ?? rows.length,
      issuesLogged: report.data?.totals.issues ?? 0,
    };
  }, [rows, report.data, isDemo]);

  const workload = useMemo(() => {
    const counts = new Array(7).fill(0);
    rows.forEach((j) => { if (j.completedAt) counts[(new Date(j.completedAt).getDay() + 6) % 7] += 1; });
    return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((label, i) => ({ label, value: counts[i], color: colors.leaf }));
  }, [rows, isDemo]);

  const returned = rows.filter((j) => (j.status as string) === 'returned_for_revision').length;
  const rangeLabel = range.from || range.to ? `${formatDate(range.from)} – ${formatDate(range.to)}` : 'Select a date range';

  const statCard = (icon: keyof typeof Ionicons.glyphMap, bg: string, fg: string, value: string | number, label: string) => (
    <View style={styles.stat}>
      <View style={[styles.statIcon, { backgroundColor: bg }]}><Ionicons name={icon} size={16} color={fg} /></View>
      <View style={{ flex: 1 }}>
        <Text style={styles.statValue}>{typeof value === 'number' ? formatNumber(value) : value}</Text>
        <Text style={styles.statLabel} numberOfLines={1}>{label}</Text>
      </View>
    </View>
  );

  const historyRow = (j: PrintingJob) => {
    const sheets = j.status === 'completed' || j.status === 'released' ? j.copies * Math.ceil(j.pages / 2) : null;
    return (
      <View key={j.id} style={styles.tRow}>
        <Text style={[styles.tCell, styles.reqNum]} numberOfLines={1}>{j.requestNumber ?? `#${j.requestId}`}</Text>
        <Text style={[styles.tCell, { flex: 1.3 }]} numberOfLines={2}>{j.subject} · {j.examType}</Text>
        <Text style={[styles.tCell, { flex: 1.2 }]} numberOfLines={1}>{j.facultyName}</Text>
        <Text style={styles.tCell}>{sheets ?? '—'}</Text>
        <Text style={styles.tCell}>{sheets ? formatDate(j.completedAt) : '—'}</Text>
        <View style={{ flex: 1 }}><StatusBadge status={j.status} /></View>
      </View>
    );
  };

  const r = report.data;

  return (
    <Screen refreshing={report.loading} onRefresh={report.reload}>
      <Title subtitle="Your printing history, workload and authorized reports">{isAdmin ? 'Reports and Analytics' : 'History & Reports'}</Title>

      <View style={styles.toolbar}>
        <View style={styles.pillGroup}>
          {(['today', 'week', 'month', 'custom'] as const).map((p) => (
            <Pressable key={p} accessibilityRole="button" onPress={() => pickPreset(p)} style={[styles.pill, preset === p && styles.pillActive]}>
              <Text style={[styles.pillText, preset === p && { color: '#fff' }]}>{p === 'week' ? 'This Week' : p === 'month' ? 'This Month' : p === 'today' ? 'Today' : 'Custom'}</Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.rangeLabel}>
          <Ionicons name="calendar-outline" size={13} color={colors.textMuted} />
          <Text style={styles.rangeText} numberOfLines={1}>{rangeLabel}</Text>
        </View>
        <View style={{ flex: 1 }} />
        <Pressable accessibilityRole="button" onPress={exportCsv} disabled={busy === 'csv'} style={styles.outlineBtn}>
          <Ionicons name="download-outline" size={13} color={colors.text} />
          <Text style={styles.outlineBtnText}>{busy === 'csv' ? 'Exporting…' : 'Export CSV'}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={print} disabled={!r} style={[styles.greenBtn, !r && { opacity: 0.6 }]}>
          <Ionicons name="document-outline" size={13} color="#fff" />
          <Text style={styles.greenBtnText}>Printable Report</Text>
        </Pressable>
      </View>

      {preset === 'custom' ? (
        <View style={styles.customRow}>
          <View style={{ flex: 1 }}>
            <TextInput value={from} onChangeText={setFrom} placeholder="From YYYY-MM-DD" placeholderTextColor={colors.textMuted} style={styles.customInput} />
          </View>
          <View style={{ flex: 1 }}>
            <TextInput value={to} onChangeText={setTo} placeholder="To YYYY-MM-DD" placeholderTextColor={colors.textMuted} style={styles.customInput} />
          </View>
          <Pressable accessibilityRole="button" onPress={applyCustom} style={styles.greenBtn}>
            <Text style={styles.greenBtnText}>Apply</Text>
          </Pressable>
        </View>
      ) : null}
      <ErrorBanner message={rangeError ?? report.error ?? actionError} onRetry={report.reload} />

      {report.loading && !r ? (
        <Loading />
      ) : (
        <>
          <View style={styles.statRow}>
            {statCard('checkmark-circle-outline', '#DFF3E6', colors.primary, stats.jobsCompleted, 'Jobs completed')}
            {statCard('layers-outline', '#FFF0D6', colors.warning, stats.sheetsPrinted, 'Sheets printed')}
            {statCard('document-text-outline', '#E3EDF7', colors.info, stats.requestsReviewed, 'Requests reviewed')}
            {statCard('warning-outline', '#F8DEDF', colors.danger, stats.issuesLogged, 'Issues logged')}
          </View>

          <View style={isWide ? styles.twoCol : undefined}>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Workload by Day</Text>
              <View style={styles.chartRow}>
                {workload.map((w) => {
                  const max = Math.max(1, ...workload.map((x) => x.value));
                  return (
                    <View key={w.label} style={styles.barCol}>
                      <Text style={styles.barValue}>{w.value}</Text>
                      <View style={[styles.bar, { height: `${Math.max(8, (w.value / max) * 100)}%` }]} />
                      <Text style={styles.barLabel}>{w.label}</Text>
                    </View>
                  );
                })}
              </View>
              <View style={styles.footerRow}>
                <Text style={styles.footerLabel}>Avg. turnaround</Text>
                <Text style={styles.footerValue}>{isDemo ? '1.6 days' : '—'}</Text>
              </View>
              <View style={styles.footerRow}>
                <Text style={styles.footerLabel}>Returned for correction</Text>
                <Text style={styles.footerValue}>{isDemo ? '6 (14%)' : `${returned}${rows.length ? ` (${Math.round((returned / rows.length) * 100)}%)` : ''}`}</Text>
              </View>
            </View>

            <View style={[styles.card, { flexGrow: 1 }]}>
              <Text style={styles.cardTitle}>Printing History</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={{ minWidth: 560 }}>
                  <View style={styles.tHead}>
                    {['REQUEST', 'SUBJECT', 'FACULTY', 'SHEETS', 'COMPLETED', 'STATUS'].map((h, i) => (
                      <Text key={h} style={[styles.tHeadCell, i === 1 && { flex: 1.3 }, i === 2 && { flex: 1.2 }]}>{h}</Text>
                    ))}
                  </View>
                  {rows.length === 0 ? (
                    <Text style={styles.muted}>No jobs in this period.</Text>
                  ) : (
                    <ScrollView style={styles.historyBody} nestedScrollEnabled>
                      {rows.map(historyRow)}
                    </ScrollView>
                  )}
                </View>
              </ScrollView>
            </View>
          </View>

          {r ? (
            <View style={styles.extraRow}>
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Requests by Status</Text>
                <BarChart data={Object.entries(r.byStatus).map(([s, v]) => ({ label: humanize(s), value: v, color: statusColors(s).fg }))} />
              </View>
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Copies by Paper Size</Text>
                <BarChart data={r.byPaperSize.map((p) => ({ label: p.paperSize, value: p.copies }))} formatValue={formatNumber} />
              </View>
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Issues by Type</Text>
                <BarChart data={r.issuesByType.map((i) => ({ label: humanize(i.issueType), value: i.count, color: colors.danger }))} />
              </View>
            </View>
          ) : null}

        </>
      )}
    </Screen>
  );
}

export default function HistoryReportsScreen() {
  return (
    <RoleGuard roles={['staff', 'admin']}>
      <HistoryReports />
    </RoleGuard>
  );
}

const styles = StyleSheet.create({
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.md },
  pillGroup: { flexDirection: 'row', backgroundColor: '#E5EDF0', borderRadius: 999, padding: 3 },
  pill: { borderRadius: 999, paddingHorizontal: spacing.md, paddingVertical: 6 },
  pillActive: { backgroundColor: '#3D6A8B' },
  pillText: { fontSize: 12, fontWeight: '600', color: colors.text },
  rangeLabel: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  rangeText: { fontSize: 12, color: colors.textMuted },
  outlineBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: colors.border,
    borderRadius: radius.sm, paddingHorizontal: spacing.md, paddingVertical: 8, backgroundColor: colors.surface,
  },
  outlineBtnText: { fontSize: 12, fontWeight: '600', color: colors.text },
  greenBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: colors.primary,
    borderRadius: radius.sm, paddingHorizontal: spacing.md, paddingVertical: 8,
  },
  greenBtnText: { fontSize: 12, fontWeight: '700', color: '#fff' },
  customRow: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.md },
  customInput: {
    borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: spacing.sm + 2,
    height: 34, fontSize: 12, color: colors.text, backgroundColor: colors.surface, outlineStyle: 'none',
  } as object,
  statRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  stat: {
    flexGrow: 1, flexBasis: 150, flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md,
    padding: spacing.md, marginBottom: spacing.sm,
  },
  statIcon: { width: 34, height: 34, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  statValue: { fontSize: 18, fontWeight: '800', color: colors.text },
  statLabel: { fontSize: 10.5, color: colors.textMuted },
  twoCol: { flexDirection: 'row', gap: spacing.md, alignItems: 'stretch' },
  card: {
    flexGrow: 1, flexBasis: 320, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
    borderRadius: radius.md, padding: spacing.lg, marginBottom: spacing.md,
  },
  cardTitle: { fontSize: 14, fontWeight: '700', color: colors.text, marginBottom: spacing.sm },
  chartRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.md, height: 130, marginBottom: spacing.sm },
  barCol: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', height: '100%', gap: 4 },
  barValue: { fontSize: 11, fontWeight: '700', color: colors.text },
  bar: { width: '70%', borderRadius: 4, backgroundColor: colors.leaf },
  barLabel: { fontSize: 10, color: colors.textMuted },
  footerRow: { flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: 7 },
  footerLabel: { fontSize: 12, color: colors.textMuted },
  footerValue: { fontSize: 12, fontWeight: '700', color: colors.text },
  tHead: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: colors.border, paddingBottom: 7, gap: spacing.sm },
  historyBody: { maxHeight: 340, flexGrow: 0 },
  tHeadCell: { flex: 1, fontSize: 10, fontWeight: '700', color: colors.textMuted, letterSpacing: 0.4 },
  tRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: colors.border, gap: spacing.sm },
  tCell: { flex: 1, fontSize: 12, color: colors.text },
  reqNum: { color: colors.primary, fontWeight: '700' },
  muted: { fontSize: 12, color: colors.textMuted, paddingVertical: spacing.sm },
  extraRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
});
