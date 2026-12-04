import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { router, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { RoleGuard } from '@/components/RoleGuard';
import { Card, EmptyState, ErrorBanner, Loading, Pagination, ProgressBar, Screen, SearchBar, StatusBadge, Tabs, Title } from '@/components/ui';
import { useApiData } from '@/hooks/useApiData';
import { errorMessage } from '@/services/api';
import { examService } from '@/services/examService';
import { downloadProtectedFile } from '@/services/fileTransfer';
import type { Examination } from '@/services/types';
import { colors, radius, spacing, WIDE_BREAKPOINT } from '@/theme';
import { formatDate, formatNumber } from '@/utils/format';

/** Faculty "Results & Exports": finalized examinations with score stats and CSV/print actions. */
export default function ResultsExportsScreen() {
  const [tab, setTab] = useState('all');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [applied, setApplied] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const { width } = useWindowDimensions();
  const isWide = width >= WIDE_BREAKPOINT;
  const { data, loading, error, reload } = useApiData(() => examService.list({ page, search: applied }), [page, applied], { key: `exams:results:${page}:${applied}` });

  const applySearch = (q: string) => {
    setPage(1);
    setApplied(q);
  };

  const exportCsv = async (exam: Examination) => {
    setBusyId(exam.id);
    setExportError(null);
    try {
      await downloadProtectedFile(examService.resultsExportPath(exam.id), `exam-results-${exam.id}.csv`);
    } catch (e) {
      setExportError(errorMessage(e));
    } finally {
      setBusyId(null);
    }
  };

  const all = useMemo(() => data?.data ?? [], [data]);
  const exams = all.filter((e) => (tab === 'all' ? true : tab === 'finalized' ? e.finalizedCount! > 0 : e.finalizedCount === 0));

  const summary = useMemo(
    () => ({
      records: data?.meta?.total ?? all.length,
      scanned: all.reduce((n, e) => n + (e.paperCount ?? 0), 0),
      finalized: all.reduce((n, e) => n + (e.finalizedCount ?? 0), 0),
      review: all.reduce((n, e) => n + (e.needsReviewCount ?? 0), 0),
    }),
    [all, data],
  );

  const statCard = (icon: keyof typeof Ionicons.glyphMap, bg: string, fg: string, value: string | number, label: string) => (
    <View style={styles.stat}>
      <View style={[styles.statIcon, { backgroundColor: bg }]}>
        <Ionicons name={icon} size={16} color={fg} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.statValue}>{typeof value === 'number' ? formatNumber(value) : value}</Text>
        <Text style={styles.statLabel} numberOfLines={1}>{label}</Text>
      </View>
    </View>
  );

  return (
    <RoleGuard roles={['faculty']}>
      <Screen refreshing={loading} onRefresh={reload}>
        <Title subtitle="Finalized checking records ready for export" searchPlaceholder="Search records" onSearch={applySearch}>
          Results &amp; Exports
        </Title>
        <ErrorBanner message={error ?? exportError} onRetry={reload} />

        <View style={styles.statRow}>
          {statCard('folder-open-outline', '#E3EDF7', colors.info, summary.records, 'Exam records')}
          {statCard('scan-outline', '#FFF0D6', colors.warning, summary.scanned, 'Papers scanned')}
          {statCard('checkmark-done-outline', '#DFF3E6', colors.success, summary.finalized, 'Papers finalized')}
          {statCard('flag-outline', '#F8DEDF', colors.danger, summary.review, 'Needs review')}
        </View>

        <View style={styles.toolbar}>
          <Tabs
            tabs={[
              { key: 'all', label: 'All', count: all.length },
              { key: 'finalized', label: 'Finalized', count: all.filter((e) => (e.finalizedCount ?? 0) > 0).length },
              { key: 'in_progress', label: 'In progress', count: all.filter((e) => e.finalizedCount === 0).length },
            ]}
            value={tab}
            onChange={setTab}
          />
          {!isWide ? (
            <View style={{ flex: 1, minWidth: 200 }}>
              <SearchBar value={search} onChangeText={setSearch} onSubmit={() => applySearch(search)} placeholder="Search records" />
            </View>
          ) : null}
        </View>

        {loading && !data ? (
          <Loading />
        ) : exams.length === 0 ? (
          <EmptyState title="No examination records" message="Results appear here once exam papers have been scanned and finalized." />
        ) : (
          <View style={styles.grid}>
            {exams.map((exam) => {
              const finalized = exam.finalizedCount ?? 0;
              const papers = exam.paperCount ?? 0;
              const allDone = papers > 0 && finalized === papers;
              const pct = papers > 0 ? Math.round((finalized / papers) * 100) : 0;
              const tile = allDone
                ? { bg: colors.successLight, fg: colors.success }
                : papers > 0
                  ? { bg: colors.infoLight, fg: colors.info }
                  : { bg: '#ECEFF1', fg: colors.textMuted };
              return (
                <Card key={exam.id} style={styles.examCard}>
                  <View style={styles.cardHeader}>
                    <View style={[styles.examIcon, { backgroundColor: tile.bg }]}>
                      <Ionicons name="document-text-outline" size={20} color={tile.fg} />
                    </View>
                    <View style={{ flex: 1, paddingRight: spacing.sm }}>
                      <Text style={styles.examTitle} numberOfLines={1}>{exam.title}</Text>
                      <Text style={styles.examMeta} numberOfLines={1}>{exam.subject} · {exam.examType}</Text>
                    </View>
                    <StatusBadge status={allDone ? 'finalized' : papers > 0 ? 'processing' : 'draft'} />
                  </View>

                  <View style={styles.metaRow}>
                    <View style={styles.metaItem}>
                      <Ionicons name="school-outline" size={13} color={colors.textMuted} />
                      <Text style={styles.metaText}>{exam.program} {exam.section}</Text>
                    </View>
                    <View style={styles.metaItem}>
                      <Ionicons name="list-outline" size={13} color={colors.textMuted} />
                      <Text style={styles.metaText}>{exam.questionCount} items</Text>
                    </View>
                    {exam.examDate ? (
                      <View style={styles.metaItem}>
                        <Ionicons name="calendar-outline" size={13} color={colors.textMuted} />
                        <Text style={styles.metaText}>{formatDate(exam.examDate)}</Text>
                      </View>
                    ) : null}
                  </View>

                  <View style={styles.progressRow}>
                    <Text style={styles.progressLabel}>Checking progress</Text>
                    <Text style={styles.progressValue}>
                      {papers > 0 ? `${finalized}/${papers} finalized · ${pct}%` : 'No papers scanned yet'}
                    </Text>
                  </View>
                  <ProgressBar value={finalized} total={Math.max(papers, 1)} color={allDone ? colors.success : colors.primary} />

                  <View style={styles.chipsRow}>
                    <View style={styles.chip}>
                      <Ionicons name="documents-outline" size={12} color={colors.textMuted} />
                      <Text style={styles.chipText}>{papers} scanned</Text>
                    </View>
                    <View style={styles.chip}>
                      <Ionicons name="checkmark-circle-outline" size={12} color={colors.success} />
                      <Text style={[styles.chipText, { color: colors.success }]}>{finalized} finalized</Text>
                    </View>
                    {exam.needsReviewCount ? (
                      <View style={styles.chip}>
                        <Ionicons name="flag-outline" size={12} color={colors.warning} />
                        <Text style={[styles.chipText, { color: colors.warning }]}>{exam.needsReviewCount} need review</Text>
                      </View>
                    ) : null}
                    {exam.meanScore != null ? (
                      <View style={styles.chip}>
                        <Ionicons name="analytics-outline" size={12} color={colors.info} />
                        <Text style={[styles.chipText, { color: colors.info }]}>Avg {exam.meanScore}%</Text>
                      </View>
                    ) : null}
                  </View>

                  <View style={styles.divider} />

                  <View style={styles.actions}>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => router.push(`/exams/${exam.id}/results` as Href)}
                      style={styles.viewBtn}
                    >
                      <Ionicons name="eye-outline" size={13} color="#fff" />
                      <Text style={styles.viewBtnText}>View results</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      disabled={papers === 0 || busyId === exam.id}
                      onPress={() => exportCsv(exam)}
                      style={[styles.csvBtn, (papers === 0 || busyId === exam.id) && { opacity: 0.5 }]}
                    >
                      <Ionicons name="download-outline" size={13} color={colors.text} />
                      <Text style={styles.csvBtnText}>{busyId === exam.id ? 'Exporting…' : 'CSV'}</Text>
                    </Pressable>
                  </View>
                </Card>
              );
            })}
          </View>
        )}

        <Pagination page={page} lastPage={data?.meta?.last_page ?? 1} total={data?.meta?.total} loading={loading} onChange={setPage} />
      </Screen>
    </RoleGuard>
  );
}

const styles = StyleSheet.create({
  statRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginBottom: spacing.sm },
  stat: {
    flexGrow: 1, flexBasis: 150, flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md,
    padding: spacing.md, marginBottom: spacing.sm,
  },
  statIcon: { width: 34, height: 34, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  statValue: { fontSize: 18, fontWeight: '800', color: colors.text },
  statLabel: { fontSize: 10.5, color: colors.textMuted },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.md, marginBottom: spacing.md },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  examCard: { flexGrow: 1, flexBasis: 340, marginBottom: 0 },
  cardHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  examIcon: { width: 40, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  examTitle: { fontWeight: '700', fontSize: 15, color: colors.text },
  examMeta: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginTop: spacing.md },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  metaText: { fontSize: 12, color: colors.textMuted },
  progressRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: spacing.md, marginBottom: 6 },
  progressLabel: { fontSize: 10, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase', letterSpacing: 0.5 },
  progressValue: { fontSize: 11, fontWeight: '700', color: colors.text },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.md },
  chip: {
    flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.background,
    borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm,
    paddingHorizontal: spacing.sm, paddingVertical: 4,
  },
  chipText: { fontSize: 11, fontWeight: '600', color: colors.textMuted },
  divider: { height: 1, backgroundColor: colors.border, marginTop: spacing.md },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm, marginTop: spacing.md },
  viewBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: colors.primary,
    borderRadius: radius.sm, paddingHorizontal: spacing.md, paddingVertical: 8,
  },
  viewBtnText: { fontSize: 12, fontWeight: '700', color: '#fff' },
  csvBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: colors.border,
    borderRadius: radius.sm, paddingHorizontal: spacing.md, paddingVertical: 8, backgroundColor: colors.surface,
  },
  csvBtnText: { fontSize: 12, fontWeight: '600', color: colors.text },
});
