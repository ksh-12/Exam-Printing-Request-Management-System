import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { DataTable } from '@/components/DataTable';
import { RequestQueueList } from '@/components/RequestQueueList';
import { RoleGuard } from '@/components/RoleGuard';
import { DropdownField, EmptyState, ErrorBanner, Loading, Pagination, Screen, Title, type Option } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { useApiData } from '@/hooks/useApiData';
import { examService } from '@/services/examService';
import { downloadTextFile } from '@/services/fileTransfer';
import { printingRequestService } from '@/services/printingRequestService';
import type { Examination, PrintingRequest } from '@/services/types';
import { colors, radius, spacing } from '@/theme';
import { formatCurrency, formatNumber } from '@/utils/format';

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

type ExamState = 'checking' | 'draft' | 'key' | 'finalized';

function examState(e: Examination): ExamState {
  if (!e.answerKeyConfigured) return 'key';
  if (e.status === 'finalized' || ((e.finalizedCount ?? 0) > 0 && (e.finalizedCount ?? 0) >= (e.paperCount ?? 0))) return 'finalized';
  if (e.status === 'draft' || (e.paperCount ?? 0) === 0) return 'draft';
  return 'checking';
}

const EXAM_BADGE: Record<ExamState, { label: string; bg: string; fg: string }> = {
  checking: { label: 'Checking', bg: colors.warningLight, fg: colors.warning },
  draft: { label: 'Draft', bg: '#ECEFF1', fg: '#455A64' },
  key: { label: 'Key not set', bg: '#FEF9E0', fg: '#92600A' },
  finalized: { label: 'Finalized', bg: colors.successLight, fg: colors.success },
};

function ExamStateChip({ state }: { state: ExamState }) {
  const badge = EXAM_BADGE[state];
  return (
    <View style={[styles.stateChip, { backgroundColor: badge.bg }]}>
      <Text style={[styles.stateChipText, { color: badge.fg }]}>{badge.label}</Text>
    </View>
  );
}

const shortDate = (iso: string | null | undefined) =>
  iso ? new Date(String(iso).slice(0, 10) + 'T00:00:00').toLocaleDateString('en-PH', { month: 'short', day: 'numeric' }) : '—';

/** Philippine academic calendar semester label, e.g. "1st Sem 2026–27". */
function semesterOf(d: Date): string {
  const m = d.getMonth();
  const y = d.getFullYear();
  if (m >= 7) return `1st Sem ${y}–${String(y + 1).slice(2)}`;
  if (m <= 4) return `2nd Sem ${y - 1}–${String(y).slice(2)}`;
  return `Midyear ${y - 1}–${String(y).slice(2)}`;
}

const ALL_SEMESTERS = '__all__';
const ALL_SUBJECTS = '__all__';

/** Link a printing request to its checking record (explicit link, then class match). */
function examFor(request: PrintingRequest, exams: Examination[]): Examination | undefined {
  return (
    exams.find((e) => e.examPrintingRequestId === request.id) ??
    exams.find((e) => e.subject === request.subject && e.section === request.section && e.examType === request.examType) ??
    exams.find((e) => e.subject === request.subject && e.section === request.section)
  );
}

function CheckingChip({ request, exams }: { request: PrintingRequest; exams: Examination[] }) {
  if (request.status === 'rejected') {
    return (
      <View style={[styles.stateChip, { backgroundColor: colors.dangerLight }]}>
        <Text style={[styles.stateChipText, { color: colors.danger }]}>Request rejected</Text>
      </View>
    );
  }
  const exam = examFor(request, exams);
  if (!exam) return <Text style={styles.mutedCell}>—</Text>;
  const state = examState(exam);
  if (state === 'finalized') {
    const mean = exam.meanScore != null ? ` · mean ${exam.meanScore}/${exam.totalPoints ?? '—'}` : '';
    return (
      <View style={[styles.stateChip, { backgroundColor: colors.successLight }]}>
        <Text style={[styles.stateChipText, { color: colors.success }]}>Finalized{mean}</Text>
      </View>
    );
  }
  if (state === 'key') {
    return (
      <View style={[styles.stateChip, { backgroundColor: colors.warningLight }]}>
        <Text style={[styles.stateChipText, { color: colors.warning }]}>Answer key not set</Text>
      </View>
    );
  }
  return (
    <View style={[styles.stateChip, { backgroundColor: colors.warningLight }]}>
      <Text style={[styles.stateChipText, { color: colors.warning }]}>
        In progress · {exam.paperCount ?? 0}/{exam.studentCount ?? '?'}
      </Text>
    </View>
  );
}

function HistoryStat({ icon, value, label, tone }: { icon: keyof typeof Ionicons.glyphMap; value: string | number; label: string; tone: 'success' | 'purple' | 'warning' }) {
  const palette = {
    success: { bg: colors.successLight, fg: colors.success },
    purple: { bg: colors.purpleLight, fg: colors.purple },
    warning: { bg: colors.warningLight, fg: colors.warning },
  }[tone];
  return (
    <View style={styles.stat}>
      <View style={[styles.statIcon, { backgroundColor: palette.bg }]}>
        <Ionicons name={icon} size={20} color={palette.fg} />
      </View>
      <View>
        <Text style={styles.statValue}>{value}</Text>
        <Text style={styles.statLabel}>{label}</Text>
      </View>
    </View>
  );
}

const csvCell = (v: string | number | null | undefined) => `"${String(v ?? '').replace(/"/g, '""')}"`;

/* ------------------------------------------------------------------ */
/* Faculty history (mockup)                                            */
/* ------------------------------------------------------------------ */

const PAGE_SIZE = 10;

function FacultyHistory() {
  const [tab, setTab] = useState<'requests' | 'checking'>('requests');
  const [semester, setSemester] = useState(ALL_SEMESTERS);
  const [semesterSet, setSemesterSet] = useState(false);
  const [subject, setSubject] = useState(ALL_SUBJECTS);
  const [page, setPage] = useState(1);
  const requests = useApiData(() => printingRequestService.list({ sort: '-createdAt' }), [], { key: 'requests:history' });
  const exams = useApiData(() => examService.list(), [], { key: 'exams:list' });

  const allRequests = useMemo(
    () => (requests.data?.data ?? []).filter((r) => r.status !== 'draft'),
    [requests.data],
  );
  const allExams = useMemo(() => exams.data?.data ?? [], [exams.data]);



  // Semester options built from the data's own dates.
  const semesterOptions: Option[] = useMemo(() => {
    const seen = new Map<string, number>();
    allRequests.forEach((r) => {
      const d = new Date(r.createdAt);
      if (!Number.isNaN(d.getTime())) seen.set(semesterOf(d), d.getTime());
    });
    allExams.forEach((e) => {
      if (e.examDate) seen.set(semesterOf(new Date(`${e.examDate}T00:00:00`)), new Date(`${e.examDate}T00:00:00`).getTime());
    });
    const sorted = [...seen.entries()].sort((a, b) => b[1] - a[1]).map(([label]) => ({ label, value: label }));
    return [{ label: 'All semesters', value: ALL_SEMESTERS }, ...sorted];
  }, [allRequests, allExams]);

  // Default to the current semester once options are known.
  if (!semesterSet && semesterOptions.length > 1) {
    const current = semesterOf(new Date());
    setSemester(semesterOptions.some((o) => o.value === current) ? current : ALL_SEMESTERS);
    setSemesterSet(true);
  }

  const subjectOptions: Option[] = useMemo(() => {
    const subjects = [...new Set(tab === 'requests' ? allRequests.map((r) => r.subject) : allExams.map((e) => e.subject))].sort();
    return [{ label: 'All subjects', value: ALL_SUBJECTS }, ...subjects.map((s) => ({ label: s, value: s }))];
  }, [allRequests, allExams, tab]);

  const inSemester = (iso: string | null | undefined) =>
    semester === ALL_SEMESTERS || (iso ? semesterOf(new Date(String(iso).slice(0, 10) + 'T00:00:00')) === semester : false);

  const filteredRequests = useMemo(
    () => allRequests.filter((r) => inSemester(r.createdAt) && (subject === ALL_SUBJECTS || r.subject === subject)),
    [allRequests, semester, subject],
  );
  const filteredExams = useMemo(
    () => allExams.filter((e) => inSemester(e.examDate) && (subject === ALL_SUBJECTS || e.subject === subject)),
    [allExams, semester, subject],
  );

  useEffect(() => setPage(1), [tab, semester, subject]);
  const activeRows = tab === 'requests' ? filteredRequests.length : filteredExams.length;
  const lastPage = Math.max(1, Math.ceil(activeRows / PAGE_SIZE));
  const pagedRequests = filteredRequests.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const pagedExams = filteredExams.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const stats = useMemo(() => {
    return {
      requests: filteredRequests.length,
      cost: filteredRequests.reduce((sum, r) => sum + (Number(r.estimatedCost) || 0), 0),
      examsChecked: filteredExams.length,
      papersChecked: filteredExams.reduce((sum, e) => sum + (e.paperCount ?? 0), 0),
    };
  }, [filteredRequests, filteredExams]);

  const exportCsv = () => {
    const lines =
      tab === 'requests'
        ? [
            ['Request No.', 'Subject / Exam', 'Class', 'Copies', 'Completed', 'Cost', 'Checking record'],
            ...filteredRequests.map((r) => {
              const e = examFor(r, allExams);
              const record =
                r.status === 'rejected'
                  ? 'Request rejected'
                  : e
                    ? examState(e) === 'finalized'
                      ? `Finalized${e.meanScore != null ? ` · mean ${e.meanScore}/${e.totalPoints ?? '—'}` : ''}`
                      : `In progress · ${e.paperCount ?? 0}/${e.studentCount ?? '?'}`
                    : '';
              return [
                r.requestNumber ?? `#${r.id}`,
                `${r.subject} · ${r.examTitle || r.examType}`,
                `${r.program} ${r.section}`.trim(),
                r.copies,
                r.status === 'rejected' ? '' : shortDate(r.completedAt ?? r.releasedAt),
                r.status === 'rejected' ? '' : r.estimatedCost ?? '',
                record,
              ];
            }),
          ]
        : [
            ['Examination', 'Class', 'Exam date', 'Papers', 'Mean', 'Status'],
            ...filteredExams.map((e) => [
              `${e.subject} · ${e.title || e.examType}`,
              `${e.program} ${e.section}`.trim(),
              shortDate(e.examDate),
              `${e.paperCount ?? 0}/${e.studentCount ?? '?'}`,
              e.meanScore != null ? `${e.meanScore}/${e.totalPoints ?? '—'}` : '',
              EXAM_BADGE[examState(e)].label,
            ]),
          ];
    void downloadTextFile(
      tab === 'requests' ? 'printing-history.csv' : 'checking-history.csv',
      lines.map((cols) => cols.map(csvCell).join(',')).join('\n'),
    );
  };

  const loading = tab === 'requests' ? requests.loading : exams.loading;
  const error = tab === 'requests' ? requests.error : exams.error;
  const reload = tab === 'requests' ? requests.reload : exams.reload;

  return (
    <>
      <View style={styles.statRow}>
        <HistoryStat icon="documents-outline" tone="success" value={formatNumber(stats.requests)} label="Requests this semester" />
        <HistoryStat icon="receipt-outline" tone="success" value={`₱${formatNumber(Math.round(stats.cost))}`} label="Total estimated cost" />
        <HistoryStat icon="clipboard-outline" tone="purple" value={formatNumber(stats.examsChecked)} label="Exams checked" />
        <HistoryStat icon="people-outline" tone="warning" value={formatNumber(stats.papersChecked)} label="Papers checked" />
      </View>

      <View style={styles.tableCard}>
        <View style={styles.toolbar}>
          <View style={styles.segmented}>
            {(
              [
                { key: 'requests', label: 'Printing Requests' },
                { key: 'checking', label: 'Exam Checking' },
              ] as const
            ).map((t) => (
              <Pressable
                key={t.key}
                accessibilityRole="button"
                onPress={() => setTab(t.key)}
                style={[styles.segment, tab === t.key && styles.segmentActive]}
              >
                <Text style={[styles.segmentText, tab === t.key && styles.segmentTextActive]}>{t.label}</Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.toolbarRight}>
            <DropdownField compact options={semesterOptions} value={semester} onChange={setSemester} />
            <DropdownField compact options={subjectOptions} value={subject} onChange={setSubject} />
            <Pressable accessibilityRole="button" onPress={exportCsv} style={({ pressed }) => [styles.exportBtn, pressed && { opacity: 0.75 }]}>
              <Ionicons name="download-outline" size={14} color={colors.text} />
              <Text style={styles.exportBtnText}>Export CSV</Text>
            </Pressable>
          </View>
        </View>

        <ErrorBanner message={error} onRetry={reload} />
        {loading && !requests.data && !exams.data ? (
          <Loading />
        ) : tab === 'requests' ? (
          filteredRequests.length === 0 ? (
            <EmptyState title="No history yet" message="Printing requests will appear here." />
          ) : (
            <>
              <DataTable<PrintingRequest>
                rows={pagedRequests}
                keyOf={(r) => r.id}
                columns={[
                  {
                    key: 'id', title: 'Request No.', width: 120,
                    render: (r) => <Text style={styles.requestNumber}>{r.requestNumber ?? `#${r.id}`}</Text>,
                  },
                  { key: 'subj', title: 'Subject / Exam', render: (r) => `${r.subject} · ${r.examTitle || r.examType}` },
                  { key: 'cls', title: 'Class', width: 110, render: (r) => `${r.program} ${r.section}`.trim() },
                  { key: 'copies', title: 'Copies', width: 80, render: (r) => r.copies },
                  {
                    key: 'done', title: 'Completed', width: 100, hideOnMobile: true,
                    render: (r) => (r.status === 'rejected' ? '—' : shortDate(r.completedAt ?? r.releasedAt)),
                  },
                  {
                    key: 'cost', title: 'Cost', width: 100, hideOnMobile: true,
                    render: (r) => (r.status === 'rejected' ? '—' : formatCurrency(r.estimatedCost)),
                  },
                  { key: 'record', title: 'Checking record', width: 190, render: (r) => <CheckingChip request={r} exams={allExams} /> },
                ]}
              />
              <Pagination page={page} lastPage={lastPage} total={filteredRequests.length} loading={loading} onChange={setPage} />
            </>
          )
        ) : filteredExams.length === 0 ? (
          <EmptyState title="No checking records" message="Examination checking records will appear here." />
        ) : (
          <>
            <DataTable<Examination>
              rows={pagedExams}
              keyOf={(e) => e.id}
              columns={[
                { key: 'exam', title: 'Examination', render: (e) => `${e.subject} · ${e.title || e.examType}` },
                { key: 'cls', title: 'Class', width: 110, render: (e) => `${e.program} ${e.section}`.trim() },
                { key: 'date', title: 'Exam date', width: 100, render: (e) => shortDate(e.examDate) },
                { key: 'papers', title: 'Papers', width: 90, render: (e) => `${e.paperCount ?? 0}/${e.studentCount ?? '?'}` },
                {
                  key: 'mean', title: 'Mean', width: 100, hideOnMobile: true,
                  render: (e) => (e.meanScore != null ? `${e.meanScore}/${e.totalPoints ?? '—'}` : '—'),
                },
                { key: 'status', title: 'Status', width: 130, render: (e) => <ExamStateChip state={examState(e)} /> },
              ]}
            />
            <Pagination page={page} lastPage={lastPage} total={filteredExams.length} loading={loading} onChange={setPage} />
          </>
        )}
      </View>
    </>
  );
}

export default function PrintingHistoryScreen() {
  const { user } = useAuth();
  const isFaculty = user?.role === 'faculty';

  return (
    <RoleGuard roles={['faculty', 'staff', 'admin']}>
      <Screen>
        <Title
          subtitle={isFaculty ? 'Previous printing requests and examination checking records' : 'Completed and released examination printing requests'}
        >
          History
        </Title>
        {isFaculty ? (
          <FacultyHistory />
        ) : (
          <RequestQueueList
            statusOptions={[
              { label: 'Completed & released', value: 'completed,released' },
              { label: 'Completed', value: 'completed' },
              { label: 'Released', value: 'released' },
              { label: 'Rejected', value: 'rejected' },
            ]}
            detailPath={(r) => `/requests/${r.id}`}
            emptyTitle="No printing history yet"
            sort="-updatedAt"
          />
        )}
      </Screen>
    </RoleGuard>
  );
}

const styles = StyleSheet.create({
  statRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  stat: {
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
  statIcon: { width: 40, height: 40, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  statValue: { fontSize: 20, fontWeight: '800', color: colors.text },
  statLabel: { fontSize: 12, color: colors.textMuted, marginTop: 1 },
  tableCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
  },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.md, marginBottom: spacing.md },
  segmented: { flexDirection: 'row', backgroundColor: colors.background, borderRadius: radius.sm, padding: 3, gap: 2 },
  segment: { borderRadius: radius.sm - 2, paddingHorizontal: spacing.md, paddingVertical: 6 },
  segmentActive: { backgroundColor: colors.successLight },
  segmentText: { fontSize: 13, fontWeight: '600', color: colors.textMuted },
  segmentTextActive: { color: colors.primaryDark, fontWeight: '700' },
  toolbarRight: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginLeft: 'auto', flexWrap: 'wrap' },
  exportBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 4,
  },
  exportBtnText: { fontSize: 13, fontWeight: '600', color: colors.text },
  requestNumber: { color: colors.primary, fontWeight: '700', fontSize: 13 },
  mutedCell: { color: colors.textMuted },
  stateChip: { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
  stateChipText: { fontSize: 11, fontWeight: '600' },
});
