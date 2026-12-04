import { useMemo, useState, type ReactNode } from 'react';
import { Modal, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { router, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { RoleGuard } from '@/components/RoleGuard';
import { EmptyState, ErrorBanner, Loading, Screen, Title } from '@/components/ui';
import { useApiData } from '@/hooks/useApiData';
import { examService } from '@/services/examService';
import { downloadProtectedFile } from '@/services/fileTransfer';
import type { Examination } from '@/services/types';
import { colors, radius, spacing, WIDE_BREAKPOINT } from '@/theme';

type ExamState = 'checking' | 'draft' | 'key' | 'finalized';
type TabKey = 'all' | 'draft' | 'progress' | 'finalized';
type IconName = keyof typeof Ionicons.glyphMap;

const PAGE_SIZE = 8;

function examState(e: Examination): ExamState {
  if (!e.answerKeyConfigured) return 'key';
  if (e.status === 'finalized' || ((e.finalizedCount ?? 0) > 0 && (e.finalizedCount ?? 0) >= (e.paperCount ?? 0))) return 'finalized';
  if (e.status === 'draft' || (e.paperCount ?? 0) === 0) return 'draft';
  return 'checking';
}

/** Tab bucket: key-not-set counts toward "In Progress". */
const tabOf = (s: ExamState): Exclude<TabKey, 'all'> => (s === 'key' || s === 'checking' ? 'progress' : s === 'draft' ? 'draft' : 'finalized');

const BADGE: Record<ExamState, { label: string; bg: string; fg: string }> = {
  checking: { label: 'In Progress', bg: colors.infoLight, fg: colors.info },
  draft: { label: 'Draft', bg: '#ECEFF1', fg: '#455A64' },
  key: { label: 'Key not set', bg: colors.warningLight, fg: colors.warning },
  finalized: { label: 'Finalized', bg: colors.successLight, fg: colors.success },
};

const shortDate = (iso: string | null) =>
  iso ? new Date(`${String(iso).slice(0, 10)}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—';

function progressOf(e: Examination) {
  const papers = e.paperCount ?? 0;
  const students = e.studentCount ?? 0;
  return students > 0 ? Math.min(100, Math.round((papers / students) * 100)) : papers > 0 ? 100 : 0;
}

function StatusBadge({ state }: { state: ExamState }) {
  const b = BADGE[state];
  return (
    <View style={[styles.badge, { backgroundColor: b.bg }]}>
      <Text style={[styles.badgeText, { color: b.fg }]}>{b.label}</Text>
    </View>
  );
}

function Progress({ pct }: { pct: number }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.pct}>{pct}%</Text>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${pct}%` }]} />
      </View>
    </View>
  );
}

function ViewButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.viewBtn, pressed && { opacity: 0.7 }]}>
      <Ionicons name="eye-outline" size={15} color={colors.primary} />
      <Text style={styles.viewBtnText}>View</Text>
    </Pressable>
  );
}

function MoreButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="More actions" onPress={onPress} hitSlop={8} style={styles.kebab}>
      <Ionicons name="ellipsis-vertical" size={18} color={colors.text} />
    </Pressable>
  );
}

function ExamTitle({ exam }: { exam: Examination }) {
  return (
    <View style={styles.examCell}>
      <Ionicons name="document-text-outline" size={22} color={colors.text} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.examTitle} numberOfLines={1}>
          {exam.subject} – {exam.title || `${exam.examType} Examination`}
        </Text>
        <View style={styles.examMeta}>
          <Ionicons name="calendar-outline" size={12} color={colors.textMuted} />
          <Text style={styles.examMetaText}>
            {shortDate(exam.examDate)}  •  {exam.examType}
          </Text>
        </View>
      </View>
    </View>
  );
}

/** Row actions shown in a small sheet so they are never clipped by the table. */
function ActionSheet({ exam, onClose }: { exam: Examination | null; onClose: () => void }) {
  if (!exam) return null;
  const go = (path: string) => router.navigate(path as Href);
  const exportCsv = () =>
    void downloadProtectedFile(examService.resultsExportPath(exam.id), `${exam.subject.replace(/\s+/g, '')}-${exam.section}-results.csv`);
  const items: { icon: IconName; label: string; onPress: () => void }[] = [
    { icon: 'scan-outline', label: 'Scan papers', onPress: () => go(`/exams/${exam.id}/scan`) },
    { icon: 'people-outline', label: 'Manage students', onPress: () => go(`/exams/${exam.id}/students`) },
    { icon: 'key-outline', label: exam.answerKeyConfigured ? 'Edit answer key' : 'Set answer key', onPress: () => go(`/exams/${exam.id}/answer-key`) },
    { icon: 'bar-chart-outline', label: 'Results & reports', onPress: () => go(`/exams/${exam.id}/results`) },
    { icon: 'download-outline', label: 'Export results (CSV)', onPress: exportCsv },
  ];
  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={() => undefined}>
          <Text style={styles.sheetTitle} numberOfLines={1}>{exam.subject} – {exam.title || exam.examType}</Text>
          <Text style={styles.sheetSub}>{exam.program} {exam.section}</Text>
          {items.map((item) => (
            <Pressable
              key={item.label}
              accessibilityRole="menuitem"
              onPress={() => {
                onClose();
                item.onPress();
              }}
              style={({ pressed }) => [styles.sheetItem, pressed && { backgroundColor: colors.background }]}
            >
              <Ionicons name={item.icon} size={18} color={colors.primaryDark} />
              <Text style={styles.sheetItemText}>{item.label}</Text>
            </Pressable>
          ))}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function Pagination({ page, pages, onChange }: { page: number; pages: number; onChange: (p: number) => void }) {
  if (pages <= 1) return null;
  const nums = pages <= 5 ? [...Array(pages)].map((_, i) => i + 1) : [...new Set([1, Math.max(1, page - 1), page, Math.min(pages, page + 1), pages])].sort((a, b) => a - b);
  const PageBtn = ({ label, target, active, disabled }: { label: ReactNode; target: number; active?: boolean; disabled?: boolean }) => (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={() => onChange(target)}
      style={[styles.pageBtn, active && styles.pageBtnActive, disabled && { opacity: 0.4 }]}
    >
      {typeof label === 'string' || typeof label === 'number' ? <Text style={[styles.pageText, active && { color: '#fff' }]}>{label}</Text> : label}
    </Pressable>
  );
  return (
    <View style={styles.pages}>
      <PageBtn label={<Ionicons name="chevron-back" size={16} color={colors.text} />} target={page - 1} disabled={page === 1} />
      {nums.map((n, i) => (
        <View key={n} style={{ flexDirection: 'row', gap: 6 }}>
          {i > 0 && n - nums[i - 1] > 1 ? <Text style={styles.pageEllipsis}>…</Text> : null}
          <PageBtn label={n} target={n} active={n === page} />
        </View>
      ))}
      <PageBtn label={<Ionicons name="chevron-forward" size={16} color={colors.text} />} target={page + 1} disabled={page === pages} />
    </View>
  );
}

function CheckingRecords() {
  const { width } = useWindowDimensions();
  const isTable = width >= WIDE_BREAKPOINT - 100;
  const [tab, setTab] = useState<TabKey>('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [menuExam, setMenuExam] = useState<Examination | null>(null);
  const { data, loading, error, reload } = useApiData(() => examService.list(), [], { key: 'exams:list' });

  const exams = useMemo(() => data?.data ?? [], [data]);

  const counts = useMemo(() => {
    const c = { all: exams.length, progress: 0, draft: 0, finalized: 0 };
    exams.forEach((e) => {
      c[tabOf(examState(e))] += 1;
    });
    return c;
  }, [exams]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return exams.filter((e) => {
      if (tab !== 'all' && tabOf(examState(e)) !== tab) return false;
      if (!q) return true;
      return `${e.subject} ${e.title} ${e.examType} ${e.program} ${e.section}`.toLowerCase().includes(q);
    });
  }, [exams, tab, search]);

  const pages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  const rows = visible.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const open = (e: Examination) => router.navigate(`/exams/${e.id}` as Href);

  const tabs: { key: TabKey; label: string }[] = [
    { key: 'all', label: `All Records (${counts.all})` },
    { key: 'draft', label: `Draft (${counts.draft})` },
    { key: 'progress', label: `In Progress (${counts.progress})` },
    { key: 'finalized', label: `Finalized (${counts.finalized})` },
  ];

  return (
    <Screen refreshing={loading} onRefresh={reload}>
      <Title subtitle="Checking records for your assigned subjects and classes">Exam Checker</Title>

      <View style={styles.panel}>
        <View style={styles.panelHead}>
          <View style={styles.panelTitleRow}>
            <View style={styles.panelIcon}>
              <Ionicons name="list-outline" size={18} color={colors.primary} />
            </View>
            <Text style={styles.panelTitle}>Checking Records</Text>
          </View>
          <Pressable accessibilityRole="button" onPress={() => router.navigate('/exams/new' as Href)} style={({ pressed }) => [styles.newBtn, pressed && { opacity: 0.85 }]}>
            <Ionicons name="add" size={18} color="#fff" />
            <Text style={styles.newBtnText}>New Checking Record</Text>
          </Pressable>
        </View>

        <View style={styles.tabs}>
          {tabs.map((t) => {
            const active = t.key === tab;
            return (
              <Pressable
                key={t.key}
                onPress={() => {
                  setTab(t.key);
                  setPage(1);
                }}
                style={[styles.tab, active && styles.tabActive]}
              >
                <Text style={[styles.tabText, active && styles.tabTextActive]}>{t.label}</Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.searchBox}>
          <Ionicons name="search" size={16} color={colors.textMuted} />
          <TextInput
            value={search}
            onChangeText={(v) => {
              setSearch(v);
              setPage(1);
            }}
            placeholder="Search exam, subject, or section..."
            placeholderTextColor={colors.textMuted}
            style={styles.searchInput}
          />
        </View>

        <ErrorBanner message={error} onRetry={reload} />

        {loading && !data ? (
          <Loading />
        ) : rows.length === 0 ? (
          <EmptyState
            title="No checking records"
            message={search ? 'No records match your search.' : 'Create a checking record to start scanning answer sheets.'}
          />
        ) : isTable ? (
          <View style={styles.table}>
            <View style={[styles.tr, styles.thead]}>
              <Text style={[styles.th, styles.colExam]}>Examination</Text>
              <Text style={[styles.th, styles.colClass]}>Section / Class</Text>
              <Text style={[styles.th, styles.colQ]}>Questions</Text>
              <Text style={[styles.th, styles.colProgress]}>Progress</Text>
              <Text style={[styles.th, styles.colStatus]}>Status</Text>
              <Text style={[styles.th, styles.colActions]}>Actions</Text>
            </View>
            {rows.map((e, i) => (
              <View key={e.id} style={[styles.tr, i === rows.length - 1 && { borderBottomWidth: 0 }]}>
                <View style={styles.colExam}>
                  <ExamTitle exam={e} />
                </View>
                <Text style={[styles.td, styles.colClass]} numberOfLines={1}>{e.program} {e.section}</Text>
                <Text style={[styles.td, styles.colQ]}>{e.questionCount}</Text>
                <View style={[styles.colProgress, { paddingRight: spacing.xl }]}>
                  <Progress pct={progressOf(e)} />
                </View>
                <View style={[styles.colStatus, { alignItems: 'flex-start' }]}>
                  <StatusBadge state={examState(e)} />
                </View>
                <View style={[styles.colActions, styles.actions]}>
                  <ViewButton onPress={() => open(e)} />
                  <MoreButton onPress={() => setMenuExam(e)} />
                </View>
              </View>
            ))}
          </View>
        ) : (
          <View style={{ gap: spacing.md }}>
            {rows.map((e) => (
              <Pressable key={e.id} onPress={() => open(e)} style={styles.mCard}>
                <View style={styles.mHead}>
                  <ExamTitle exam={e} />
                  <MoreButton onPress={() => setMenuExam(e)} />
                </View>
                <View style={styles.mInfo}>
                  <Text style={styles.mInfoText}>{e.program} {e.section}</Text>
                  <Text style={styles.mInfoText}>{e.questionCount} questions</Text>
                  <StatusBadge state={examState(e)} />
                </View>
                <Progress pct={progressOf(e)} />
              </Pressable>
            ))}
          </View>
        )}

        {visible.length ? (
          <View style={styles.footer}>
            <Text style={styles.footerText}>
              Showing {(current - 1) * PAGE_SIZE + 1}–{(current - 1) * PAGE_SIZE + rows.length} of {visible.length} records
            </Text>
            <Pagination page={current} pages={pages} onChange={setPage} />
          </View>
        ) : null}
      </View>

      <ActionSheet exam={menuExam} onClose={() => setMenuExam(null)} />
    </Screen>
  );
}

export default function ExamCheckerScreen() {
  return (
    <RoleGuard roles={['faculty']}>
      <CheckingRecords />
    </RoleGuard>
  );
}

const shadow = {
  shadowColor: '#0B5C34',
  shadowOpacity: 0.06,
  shadowRadius: 12,
  shadowOffset: { width: 0, height: 4 },
  elevation: 2,
};

const styles = StyleSheet.create({
  panel: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.lg, ...shadow },
  panelHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  panelTitleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  panelIcon: { width: 34, height: 34, borderRadius: radius.sm, backgroundColor: colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
  panelTitle: { fontSize: 18, fontWeight: '700', color: colors.text },
  newBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.primary, borderRadius: radius.sm, paddingHorizontal: spacing.md, height: 34 },
  newBtnText: { color: '#fff', fontWeight: '700', fontSize: 13 },

  tabs: { flexDirection: 'row', flexWrap: 'wrap', borderBottomWidth: 1, borderBottomColor: colors.border, marginTop: spacing.lg },
  tab: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderBottomWidth: 3, borderBottomColor: 'transparent', marginBottom: -1 },
  tabActive: { borderBottomColor: colors.primary, backgroundColor: colors.primaryLight, borderTopLeftRadius: radius.sm, borderTopRightRadius: radius.sm },
  tabText: { fontSize: 13, color: colors.textMuted, fontWeight: '500' },
  tabTextActive: { color: colors.primaryDark, fontWeight: '700' },

  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    height: 42,
    marginVertical: spacing.lg,
    maxWidth: 480,
  },
  searchInput: { flex: 1, fontSize: 13, color: colors.text, height: '100%', outlineStyle: 'none' } as object,

  table: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, overflow: 'hidden' },
  tr: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border },
  thead: { backgroundColor: '#F4F6F8', paddingVertical: spacing.md },
  th: { fontSize: 12, fontWeight: '700', color: colors.text },
  td: { fontSize: 13, color: colors.text },
  colExam: { flex: 3.2, paddingRight: spacing.md },
  colClass: { flex: 1.3 },
  colQ: { flex: 0.9 },
  colProgress: { flex: 1.5 },
  colStatus: { flex: 1.1 },
  colActions: { flex: 1.2 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },

  examCell: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  examTitle: { fontSize: 14, fontWeight: '700', color: colors.text },
  examMeta: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 3 },
  examMetaText: { fontSize: 12, color: colors.textMuted },

  pct: { fontSize: 12, fontWeight: '700', color: colors.text },
  track: { height: 6, borderRadius: 999, backgroundColor: '#E5E9EC', overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 999, backgroundColor: colors.primary },

  badge: { borderRadius: radius.sm, paddingHorizontal: 10, paddingVertical: 4 },
  badgeText: { fontSize: 12, fontWeight: '700' },

  viewBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: colors.primary, borderRadius: radius.sm, paddingHorizontal: spacing.md, paddingVertical: 6 },
  viewBtnText: { fontSize: 13, fontWeight: '700', color: colors.primary },
  kebab: { padding: 4 },

  mCard: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: spacing.md, gap: spacing.md },
  mHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  mInfo: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.md },
  mInfoText: { fontSize: 12, color: colors.textMuted },

  footer: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, marginTop: spacing.lg },
  footerText: { fontSize: 13, color: colors.textMuted },
  pages: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  pageBtn: { minWidth: 34, height: 34, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  pageBtnActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  pageText: { fontSize: 13, fontWeight: '600', color: colors.text },
  pageEllipsis: { alignSelf: 'center', color: colors.textMuted },

  backdrop: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.35)', alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  sheet: { width: '100%', maxWidth: 360, backgroundColor: colors.surface, borderRadius: radius.lg, paddingVertical: spacing.md, ...shadow },
  sheetTitle: { fontSize: 15, fontWeight: '700', color: colors.text, paddingHorizontal: spacing.lg },
  sheetSub: { fontSize: 12, color: colors.textMuted, paddingHorizontal: spacing.lg, marginBottom: spacing.sm },
  sheetItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: 12 },
  sheetItemText: { fontSize: 14, color: colors.text },
});
