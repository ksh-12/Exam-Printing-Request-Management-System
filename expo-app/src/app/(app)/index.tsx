import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { AppModal } from '@/components/AppModal';
import { BarChart } from '@/components/BarChart';
import { DataTable } from '@/components/DataTable';
import { Button, Card, EmptyState, ErrorBanner, Loading, ProgressBar, Screen, SectionTitle, StatCard, StatGrid, StatusBadge, Title } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { useApiData } from '@/hooks/useApiData';
import { printingRequestService } from '@/services/printingRequestService';
import { dashboardService } from '@/services/systemService';
import { examService } from '@/services/examService';
import { StaffDashboard } from '@/components/StaffDashboard';
import type { Examination, PrintingRequest, Role } from '@/services/types';
import { colors, radius, spacing, statusColors } from '@/theme';
import { formatCurrency, formatDate, formatNumber, humanize } from '@/utils/format';
import { RequestDetails } from './requests/[id]';

const GREETING: Record<Role, { title: (n: string) => string; sub: string }> = {
  faculty: { title: (n) => `${dayGreeting()}, ${n}`, sub: '' },
  staff: { title: (n) => `${dayGreeting()}, ${n}`, sub: 'Reproduction Office' },
  admin: { title: (n) => 'Dashboard', sub: 'System overview' },
};

const ICON_BY_KEY: Record<string, keyof typeof Ionicons.glyphMap> = {
  pending_review: 'file-tray-full-outline', pending: 'hourglass-outline', revision: 'return-down-back-outline',
  in_progress: 'print-outline', printing: 'print-outline', workload: 'print-outline', issues: 'warning-outline',
  completed: 'checkmark-done-outline', total: 'documents-outline', approved: 'checkmark-circle-outline',
  copies: 'copy-outline', cost: 'cash-outline', rejected: 'close-circle-outline', active: 'print-outline',
};

const TONE_BY_KEY = (k: string) =>
  /issue|reject/i.test(k) ? 'danger' : /pending|revision|review/i.test(k) ? 'warning' : /progress|printing|workload|active/i.test(k) ? 'purple' : /copies|cost|total/i.test(k) ? 'info' : 'primary';

function dayGreeting(date = new Date()) {
  const h = date.getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

const TITLE_PREFIXES = new Set(['prof', 'prof.', 'dr', 'dr.', 'engr', 'engr.', 'mr', 'mr.', 'ms', 'ms.', 'mrs', 'mrs.', 'atty', 'atty.']);

/** "Prof. Maria Reyes" -> "Prof. Reyes"; otherwise the first name. */
function shortName(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2 && TITLE_PREFIXES.has(parts[0].toLowerCase())) return `${parts[0]} ${parts[parts.length - 1]}`;
  return parts[0] ?? name;
}

/** Philippine academic calendar: Aug–Dec 1st sem, Jan–May 2nd sem, Jun–Jul midyear. */
function semesterLabel(date = new Date()) {
  const m = date.getMonth();
  const y = date.getFullYear();
  if (m >= 7) return `1st Semester AY ${y}-${y + 1}`;
  if (m <= 4) return `2nd Semester AY ${y - 1}-${y}`;
  return `Midyear AY ${y - 1}-${y}`;
}

const fullDate = (d: Date) => d.toLocaleDateString('en-PH', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
const shortDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' });
const daysUntil = (iso: string) => Math.round((new Date(`${iso}T00:00:00`).getTime() - new Date().setHours(0, 0, 0, 0)) / 86400000);

type UpcomingExam = { key: string; date: string; title: string; className: string; examType: string };

function upcomingFrom(requests: PrintingRequest[], exams: Examination[]): UpcomingExam[] {
  const items: UpcomingExam[] = [];
  const byKey = new Map<string, UpcomingExam>();
  const push = (date: string | null | undefined, title: string, className: string, examType: string) => {
    if (!date || daysUntil(date) < 0 || !className) return;
    const key = `${date}|${title}`;
    const existing = byKey.get(key);
    if (existing) {
      const classes = new Set(existing.className.split(', ').concat(className));
      existing.className = [...classes].join(', ');
      return;
    }
    const item = { key, date, title, className, examType };
    byKey.set(key, item);
    items.push(item);
  };
  exams.forEach((e) => push(e.examDate, `${e.subject} ${e.examType}`, `${e.program} ${e.section}`.trim(), e.examType));
  requests.forEach((r) => push(r.examDate, `${r.subject} ${r.examType}`, `${r.program} ${r.section}`.trim(), r.examType));
  return items.sort((a, b) => a.date.localeCompare(b.date)).slice(0, 4);
}

/** Mockup stat card: tinted icon on the left, big value + muted label. */
function DashStat({ icon, value, label, tone }: { icon: keyof typeof Ionicons.glyphMap; value: string | number; label: string; tone: 'warning' | 'purple' | 'success' }) {
  const palette = {
    warning: { bg: colors.warningLight, fg: colors.warning },
    purple: { bg: colors.purpleLight, fg: colors.purple },
    success: { bg: colors.successLight, fg: colors.success },
  }[tone];
  return (
    <View style={styles.dashStat}>
      <View style={[styles.dashStatIcon, { backgroundColor: palette.bg }]}>
        <Ionicons name={icon} size={20} color={palette.fg} />
      </View>
      <View>
        <Text style={styles.dashStatValue}>{value}</Text>
        <Text style={styles.dashStatLabel}>{label}</Text>
      </View>
    </View>
  );
}

export default function DashboardScreen() {
  const { user } = useAuth();
  const role = user!.role;
  const [detailId, setDetailId] = useState<string | null>(null);
  const dash = useApiData(() => dashboardService.get(), [role], { key: 'dashboard' });
  const recent = useApiData(() => printingRequestService.list({ page: 1 }), [role], { key: 'requests:page1' });
  const exams = useApiData(
    () => (role === 'faculty' ? examService.list() : Promise.resolve(null)),
    [role],
    { key: 'exams:list' },
  );

  const g = GREETING[role];
  const cardValue = (key: string) => dash.data?.cards.find((c) => c.key === key)?.value ?? 0;
  const recentRows = recent.data?.data ?? [];
  const examRows = exams.data?.data ?? [];
  const tableRows = role === 'faculty' ? recentRows.slice(0, 5) : recentRows;
  const checkerExams = examRows.slice(0, 3);
  const upcoming = useMemo(() => upcomingFrom(recentRows, examRows), [recentRows, examRows]);
  const nearest = upcoming[0];

  return (
    <Screen refreshing={dash.loading} onRefresh={dash.reload}>
      <Title
        subtitle={role === 'faculty' ? `${fullDate(new Date())} · ${semesterLabel()}` : `${g.sub} · ${formatDate(new Date().toISOString().slice(0, 10))}`}
      >
        {role === 'faculty' ? g.title(shortName(user!.name)) : g.title(user!.name)}
      </Title>
      <ErrorBanner message={dash.error} onRetry={dash.reload} />

      {dash.loading && !dash.data ? (
        <Loading />
      ) : dash.data ? (
        role === 'staff' ? (
          <StaffDashboard dash={dash.data} />
        ) : (
        <>
          {role === 'faculty' ? (
            <View style={styles.statRow}>
              <DashStat icon="hourglass-outline" tone="warning" value={formatNumber(cardValue('pending'))} label="Under review" />
              <DashStat icon="return-down-back-outline" tone="warning" value={formatNumber(cardValue('revision'))} label="Needs revision" />
              <DashStat icon="print-outline" tone="purple" value={formatNumber(cardValue('in_progress'))} label="Printing" />
              <DashStat icon="clipboard-outline" tone="success" value={formatNumber(dash.data.examSummary?.needsReview ?? 0)} label="Exams to check" />
            </View>
          ) : (
            <StatGrid>
              {dash.data.cards.map((c) => (
                <StatCard
                  key={c.key}
                  compact
                  label={c.label}
                  value={c.format === 'currency' ? formatCurrency(c.value) : formatNumber(c.value)}
                  tone={TONE_BY_KEY(c.key)}
                  icon={ICON_BY_KEY[c.key] ?? 'stats-chart'}
                />
              ))}
            </StatGrid>
          )}

          {role === 'faculty' && (
            <View style={styles.notice}>
              <Ionicons name="calendar-outline" size={16} color={colors.warning} />
              <Text style={styles.noticeText}>
                {nearest
                  ? daysUntil(nearest.date) < 0
                    ? `Next exam: ${nearest.title} (${shortDate(nearest.date)}). `
                    : daysUntil(nearest.date) === 0
                      ? `${nearest.examType} examinations start today (${shortDate(nearest.date)}). `
                      : daysUntil(nearest.date) === 1
                        ? `${nearest.examType} examinations start tomorrow (${shortDate(nearest.date)}). `
                        : `${nearest.examType} examinations start in ${daysUntil(nearest.date)} days (${shortDate(nearest.date)}). `
                  : ''}
                Submit printing requests ahead of your exam date so staff can queue them in time.
              </Text>
              <Button label="New Request" compact onPress={() => router.navigate('/requests/new' as Href)} />
            </View>
          )}

          <View style={styles.split}>
            <Card style={styles.splitMain}>
              <SectionTitle right={<Button label="View all" variant="ghost" compact onPress={() => router.navigate('/requests')} />}>
                {role === 'admin' ? 'Recent Requests' : 'Recent Printing Requests'}
              </SectionTitle>
              {recent.loading && !recent.data ? (
                <Loading />
              ) : tableRows.length === 0 ? (
                <EmptyState title="No requests yet" message="Printing requests will appear here." />
              ) : recent.data || tableRows.length ? (
                <ScrollView style={styles.recentTableScroll}>
                  <DataTable
                    rows={tableRows}
                    keyOf={(r) => r.id}
                    onRowPress={(r) => setDetailId(r.id)}
                    columns={[
                    {
                      key: 'id', title: 'Request', width: 120,
                      render: (r) => <Text style={styles.requestNumber}>{r.requestNumber ?? `#${r.id}`}</Text>,
                    },
                    { key: 'subj', title: 'Subject / Exam', render: (r) => `${r.subject} · ${r.examTitle || r.examType}` },
                    ...(role === 'faculty'
                      ? [{ key: 'cls', title: 'Class', width: 110, render: (r: PrintingRequest) => `${r.program} ${r.section}`.trim() }]
                      : [{ key: 'fac', title: 'Faculty', render: (r: { facultyName?: string | null }) => r.facultyName ?? '—' }]),
                    { key: 'pc', title: 'Copies', width: 70, render: (r) => r.copies },
                    { key: 'cost', title: 'Est. cost', width: 100, hideOnMobile: true, render: (r) => formatCurrency(r.estimatedCost) },
                    { key: 'status', title: 'Status', width: 140, render: (r) => <StatusBadge status={r.status} /> },
                  ]}
                  />
                </ScrollView>
              ) : null}
            </Card>

            <View style={styles.splitSide}>
              {role === 'faculty' && (
                <Card>
                  <SectionTitle right={<Button label="Open" variant="ghost" compact onPress={() => router.navigate('/exams')} />}>Exam Checker</SectionTitle>
                  {checkerExams.length === 0 && !exams.loading ? (
                    <Text style={styles.sideMuted}>No examinations yet.</Text>
                  ) : null}
                  {checkerExams.map((e) => {
                    const papers = e.paperCount ?? 0;
                    const total = e.studentCount ?? 0;
                    const review = e.needsReviewCount ?? 0;
                    const draft = papers === 0 || e.status === 'draft';
                    const meta = !e.answerKeyConfigured
                      ? 'Answer key not set'
                      : `${draft ? 'Draft · ' : ''}${papers} / ${total || '?'} scanned${review ? ` · ${review} need review` : ''}`;
                    const icon = !e.answerKeyConfigured ? 'key-outline' : review ? 'scan-outline' : 'document-text-outline';
                    const tone = !e.answerKeyConfigured
                      ? { bg: '#EEF2F7', fg: colors.textMuted }
                      : review
                        ? { bg: colors.warningLight, fg: colors.warning }
                        : { bg: '#E0F2F1', fg: '#0F766E' };
                    return (
                      <Pressable key={e.id} onPress={() => router.push(`/exams/${e.id}` as Href)} style={styles.examRow}>
                        <View style={styles.examHead}>
                          <View style={[styles.examIcon, { backgroundColor: tone.bg }]}>
                            <Ionicons name={icon} size={18} color={tone.fg} />
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.examTitle} numberOfLines={1}>
                              {`${e.subject} ${e.examType} · ${e.program} ${e.section}`.replace(/\s+/g, ' ').trim()}
                            </Text>
                            <Text style={styles.examMeta}>{meta}</Text>
                          </View>
                        </View>
                        <ProgressBar
                          value={papers}
                          total={Math.max(total, papers, 1)}
                          color={papers >= total && total > 0 ? colors.success : colors.accent}
                        />
                      </Pressable>
                    );
                  })}
                </Card>
              )}
              {role === 'faculty' && upcoming.length > 0 && (
                <Card>
                  <SectionTitle>Upcoming Exams</SectionTitle>
                  {upcoming.map((u) => (
                    <View key={u.key} style={styles.upcomingRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.upcomingTitle} numberOfLines={1}>
                          <Text style={styles.upcomingDate}>{shortDate(u.date)}</Text>
                          {'  ·  '}
                          {u.title}
                        </Text>
                      </View>
                      <Text style={styles.upcomingClass} numberOfLines={1}>{u.className}</Text>
                    </View>
                  ))}
                </Card>
              )}
              {role !== 'faculty' && dash.data.requestsByStatus ? (
                <Card>
                  <SectionTitle>Requests by status</SectionTitle>
                  <BarChart
                    data={Object.entries(dash.data.requestsByStatus).map(([s, v]) => ({ label: humanize(s), value: v, color: statusColors(s).fg }))}
                  />
                </Card>
              ) : null}
              {role !== 'faculty' && dash.data.monthlyRequests ? (
                <Card>
                  <SectionTitle>Jobs completed · this period</SectionTitle>
                  <BarChart
                    data={dash.data.monthlyRequests.map((m) => ({ label: m.month, value: m.requests }))}
                  />
                </Card>
              ) : null}
            </View>
          </View>
        </>
        )
      ) : null}

      <AppModal visible={!!detailId} onClose={() => setDetailId(null)} title="Printing request details" wide>
        {detailId ? <RequestDetails id={detailId} inModal /> : null}
      </AppModal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  statRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  dashStat: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    flexGrow: 1,
    flexBasis: 200,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    marginBottom: spacing.md,
  },
  dashStatIcon: { width: 40, height: 40, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  dashStatValue: { fontSize: 20, fontWeight: '800', color: colors.text },
  dashStatLabel: { fontSize: 12, color: colors.textMuted, marginTop: 1 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.warningLight, borderRadius: 8, borderWidth: 1, borderColor: '#F5DFA5', padding: 12, marginBottom: spacing.md },
  noticeText: { flex: 1, fontSize: 12, color: '#7C5A08' },
  recentTableScroll: { maxHeight: 430 },
  split: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  splitMain: { flexGrow: 1, flexBasis: 520 },
  splitSide: { flexGrow: 1, flexBasis: 300, maxWidth: 420 },
  requestNumber: { color: colors.primary, fontWeight: '700', fontSize: 13 },
  sideMuted: { color: colors.textMuted, fontSize: 13, paddingVertical: spacing.sm },
  examRow: { marginTop: spacing.sm, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border },
  examHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: 6 },
  examIcon: { width: 34, height: 34, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  examTitle: { fontWeight: '600', color: colors.text, fontSize: 13 },
  examMeta: { color: colors.textMuted, fontSize: 11, marginTop: 1 },
  upcomingRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: colors.border },
  upcomingTitle: { color: colors.text, fontSize: 13, fontWeight: '600' },
  upcomingDate: { color: colors.textMuted, fontWeight: '400' },
  upcomingClass: { color: colors.text, fontSize: 12, fontWeight: '700', flexShrink: 1 },
});
