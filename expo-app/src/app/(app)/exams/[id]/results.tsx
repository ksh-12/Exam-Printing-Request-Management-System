import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { ColumnChart } from '@/components/BarChart';
import { RoleGuard } from '@/components/RoleGuard';
import { EmptyState, ErrorBanner, Loading, Screen, Title } from '@/components/ui';
import { useApiData } from '@/hooks/useApiData';
import { errorMessage } from '@/services/api';
import { examService, paperService } from '@/services/examService';
import { downloadProtectedFile, escapeHtml, printHtml } from '@/services/fileTransfer';
import type { ClassResultRow, Student } from '@/services/types';
import { colors, radius, spacing, WIDE_BREAKPOINT } from '@/theme';
import { humanize } from '@/utils/format';

/* ------------------------------------------------------------------ */
/* Row model: roster students merged with checked results.             */
/* ------------------------------------------------------------------ */

type Row = {
  key: string;
  paperId: string | null;
  studentNumber: string;
  studentName: string;
  score: number | null;
  totalPoints: number;
  reviewStatus: string | null; // null = not scanned
  overrides?: number;
};

const DIFFICULTY_TONE: Record<string, { bg: string; fg: string }> = {
  Easy: { bg: colors.successLight, fg: colors.success },
  Average: { bg: '#FEF9E0', fg: '#92600A' },
  Difficult: { bg: colors.dangerLight, fg: colors.danger },
};

function VerificationChip({ row }: { row: Row }) {
  const map = (): { label: string; bg: string; fg: string } => {
    if (row.reviewStatus === null) return { label: 'Not scanned', bg: '#ECEFF1', fg: '#607D8B' };
    if (row.reviewStatus === 'finalized')
      return {
        label: `Verified${row.overrides ? ` · ${row.overrides} override` : ''}`,
        bg: colors.successLight,
        fg: colors.success,
      };
    if (row.reviewStatus === 'needs_review') return { label: 'Needs review', bg: colors.warningLight, fg: colors.warning };
    if (row.reviewStatus === 'draft') return { label: 'Draft', bg: '#ECEFF1', fg: '#455A64' };
    return { label: humanize(row.reviewStatus), bg: colors.infoLight, fg: colors.info };
  };
  const c = map();
  return (
    <View style={[styles.chip, { backgroundColor: c.bg }]}>
      <Text style={[styles.chipText, { color: c.fg }]}>{c.label}</Text>
    </View>
  );
}

function ChecklistStep({ done, partial, title, sub }: { done: boolean; partial?: boolean; title: string; sub: string }) {
  const icon = done ? 'checkmark-circle' : partial ? 'contrast-outline' : 'ellipse-outline';
  const iconColor = done ? colors.primary : partial ? colors.warning : '#C4CDD5';
  return (
    <View style={styles.stepRow}>
      <Ionicons name={icon} size={20} color={iconColor} />
      <View style={{ flex: 1 }}>
        <Text style={[styles.stepTitle, done && { color: colors.primaryDark }]}>{title}</Text>
        <Text style={styles.stepSub}>{sub}</Text>
      </View>
    </View>
  );
}

function ExportRow({ icon, iconBg, iconFg, title, sub, onPress, busy }: {
  icon: keyof typeof Ionicons.glyphMap;
  iconBg: string;
  iconFg: string;
  title: string;
  sub: string;
  onPress: () => void;
  busy?: boolean;
}) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} disabled={busy} style={({ pressed }) => [styles.exportRow, (pressed || busy) && { opacity: 0.7 }]}>
      <View style={[styles.exportIcon, { backgroundColor: iconBg }]}>
        <Ionicons name={icon} size={18} color={iconFg} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.exportTitle}>{busy ? 'Working…' : title}</Text>
        <Text style={styles.exportSub}>{sub}</Text>
      </View>
      <Ionicons name="chevron-forward" size={15} color={colors.textMuted} />
    </Pressable>
  );
}

/* ------------------------------------------------------------------ */
/* Printable HTML                                                      */
/* ------------------------------------------------------------------ */

type ExamMetaLite = { subject: string; title: string; program: string; section: string; examDate: string | null };

function reportHtml(meta: ExamMetaLite, summary: { mean: number; high: number; low: number; passPct: number; verified: string }, rows: Row[], items: { item: number; correct: number; difficulty: string; note: string }[], distribution: { range: string; count: number }[]) {
  const head = `${escapeHtml(meta.subject)} ${escapeHtml(meta.title)} – ${escapeHtml(meta.program)} ${escapeHtml(meta.section)} · Class Summary`;
  const statRows = `<tr><th>Mean</th><th>Highest</th><th>Lowest</th><th>Passing rate</th><th>Papers</th></tr>
    <tr><td>${summary.mean}</td><td>${summary.high}</td><td>${summary.low}</td><td>${summary.passPct}%</td><td>${summary.verified}</td></tr>`;
  const distRows = distribution.map((d) => `<tr><td>${escapeHtml(d.range)}</td><td>${d.count}</td></tr>`).join('');
  const itemRows = items.length
    ? `<h3>Item analysis</h3><table><tr><th>Item</th><th>% correct</th><th>Difficulty</th><th>Note</th></tr>${items
        .map((i) => `<tr><td>#${i.item}</td><td>${i.correct}%</td><td>${escapeHtml(i.difficulty)}</td><td>${escapeHtml(i.note)}</td></tr>`)
        .join('')}</table>`
    : '';
  const studentRows = rows
    .map(
      (r) =>
        `<tr><td>${escapeHtml(r.studentName)}</td><td>${escapeHtml(r.studentNumber)}</td><td>${r.score ?? '—'} / ${r.totalPoints}</td><td>${r.score != null ? Math.round((r.score / r.totalPoints) * 100) + '%' : '—'}</td><td>${r.reviewStatus ? escapeHtml(humanize(r.reviewStatus)) : 'Not scanned'}</td></tr>`,
    )
    .join('');
  return `<html><head><meta charset="utf-8"><title>${head}</title>
  <style>body{font-family:Arial,sans-serif;padding:24px;color:#1c2430}h1{color:#0B5C34;font-size:20px}h3{margin-top:20px}table{border-collapse:collapse;width:100%;margin:10px 0;font-size:12px}td,th{border:1px solid #ccc;padding:5px;text-align:left}th{background:#E7F4EC}</style></head>
  <body><h1>${head}</h1><p style="font-size:12px;color:#666">Generated ${escapeHtml(new Date().toLocaleString())}</p>
  <table>${statRows}</table>
  <h3>Score distribution</h3><table><tr><th>Range</th><th>Students</th></tr>${distRows}</table>
  ${itemRows}
  <h3>Student scores</h3><table><tr><th>Student</th><th>ID</th><th>Score</th><th>%</th><th>Status</th></tr>${studentRows}</table></body></html>`;
}

function slipsHtml(meta: ExamMetaLite, rows: Row[], passing: number) {
  const slips = rows
    .filter((r) => r.score != null)
    .map(
      (r) => `<div class="slip"><h2>${escapeHtml(meta.subject)} ${escapeHtml(meta.title)}</h2>
      <p>${escapeHtml(meta.program)} ${escapeHtml(meta.section)} · ${escapeHtml(meta.examDate ?? '')}</p>
      <table><tr><th>Student</th><td>${escapeHtml(r.studentName)}</td></tr>
      <tr><th>ID</th><td>${escapeHtml(r.studentNumber)}</td></tr>
      <tr><th>Score</th><td><b>${r.score} / ${r.totalPoints}</b></td></tr>
      <tr><th>%</th><td>${Math.round(((r.score ?? 0) / r.totalPoints) * 100)}%</td></tr>
      <tr><th>Remarks</th><td>${(r.score ?? 0) >= passing ? 'Passed' : 'Below passing'}</td></tr></table></div>`,
    )
    .join('<div style="page-break-after:always"></div>');
  return `<html><head><meta charset="utf-8"><title>Score slips</title>
  <style>body{font-family:Arial,sans-serif;color:#1c2430}.slip{padding:24px}h2{color:#0B5C34}table{border-collapse:collapse;width:60%;font-size:14px}td,th{border:1px solid #ccc;padding:6px;text-align:left}th{background:#E7F4EC;width:100px}</style></head>
  <body>${slips || '<p>No scored students yet.</p>'}</body></html>`;
}

/* ------------------------------------------------------------------ */

function ClassSummaryView() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { width } = useWindowDimensions();
  const isWide = width >= WIDE_BREAKPOINT;
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const exam = useApiData(() => examService.show(id), [id], { key: `exam:${id}` });
  const res = useApiData(() => examService.results(id), [id], { key: `exam:${id}:results` });
  const students = useApiData(() => examService.listStudents(id), [id], { key: `exam:${id}:students` });
  const scanned = useApiData(() => examService.listPapers(id, { perPage: 100 }), [id], { key: `exam:${id}:papers` });
  const papers = useApiData(() => examService.listPapers(id, { perPage: 100 }), [id], { key: `exam:${id}:papers` });

  const meta = exam.data
    ? {
        subject: exam.data.subject,
        title: exam.data.title || exam.data.examType,
        program: exam.data.program,
        section: exam.data.section,
        examDate: exam.data.examDate,
        status: exam.data.status ?? 'draft',
        questionCount: exam.data.questionCount,
        defaultPoints: Number(exam.data.defaultPoints) || 1,
        totalPoints: Number(exam.data.totalPoints) || exam.data.questionCount,
        studentCount: exam.data.studentCount ?? 0,
        paperCount: exam.data.paperCount ?? 0,
        needsReviewCount: exam.data.needsReviewCount ?? 0,
        finalizedCount: exam.data.finalizedCount ?? 0,
        answerKeyConfigured: !!exam.data.answerKeyConfigured,
        passingScore: Number(exam.data.passingScore) || 0,
        choices: exam.data.choices,
      }
    : null;

  const resultRows: ClassResultRow[] = res.data?.results ?? [];
  const roster: Student[] = students.data?.data ?? [];
  const distribution = res.data?.summary.distribution ?? [];
  const itemAnalysis: { item: number; correct: number; difficulty: string; note: string }[] = [];

  const rows: Row[] = useMemo(() => {
    const byNumber = new Map(resultRows.map((r) => [r.studentNumber, r]));
    // Fill in scored papers that have no exam_results row yet, so the table
    // always reflects every scanned paper.
    (scanned.data?.data ?? []).forEach((p) => {
      if (!p.result || byNumber.has(p.studentNumber)) return;
      byNumber.set(p.studentNumber, {
        paperId: p.id,
        studentNumber: p.studentNumber,
        studentName: p.studentName,
        correctCount: p.result.correctCount,
        incorrectCount: p.result.incorrectCount,
        unansweredCount: p.result.unansweredCount,
        score: p.result.score,
        totalPoints: p.result.totalPoints,
        percentage: p.result.percentage,
        reviewStatus: p.result.reviewStatus ?? 'draft',
        checkedAt: p.result.checkedAt ?? null,
      });
    });
    const merged = roster.map((s) => {
      const r = byNumber.get(s.studentNumber);
      return r
        ? {
            key: r.paperId,
            paperId: r.paperId,
            studentNumber: r.studentNumber,
            studentName: r.studentName,
            score: Number(r.score),
            totalPoints: Number(r.totalPoints) || meta?.totalPoints || 0,
            reviewStatus: r.reviewStatus,
            overrides: r.overrides,
          }
        : { key: `ns-${s.id}`, paperId: null, studentNumber: s.studentNumber, studentName: s.name, score: null, totalPoints: meta?.totalPoints ?? 0, reviewStatus: null };
    });
    // Results without a roster entry also show (roster may be incomplete).
    resultRows.forEach((r) => {
      if (!roster.some((s) => s.studentNumber === r.studentNumber)) {
        merged.push({
          key: r.paperId,
          paperId: r.paperId,
          studentNumber: r.studentNumber,
          studentName: r.studentName,
          score: Number(r.score),
          totalPoints: Number(r.totalPoints) || meta?.totalPoints || 0,
          reviewStatus: r.reviewStatus,
          overrides: r.overrides,
        });
      }
    });
    return merged;
  }, [resultRows, roster, meta]);

  const visibleRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => `${r.studentName} ${r.studentNumber}`.toLowerCase().includes(q));
  }, [rows, search]);

  const passing = meta?.passingScore || Math.ceil((meta?.totalPoints ?? 0) * 0.6);
  const scored = rows.filter((r) => r.score != null);
  const mean = scored.length ? Math.round((scored.reduce((s, r) => s + (r.score ?? 0), 0) / scored.length) * 10) / 10 : null;
  const high = scored.length ? Math.max(...scored.map((r) => r.score ?? 0)) : null;
  const low = scored.length ? Math.min(...scored.map((r) => r.score ?? 0)) : null;
  const passed = scored.filter((r) => (r.score ?? 0) >= passing).length;
  const passPct = scored.length ? Math.round((passed / scored.length) * 100) : null;
  const papersDone = meta?.paperCount ?? 0;
  const studentsTotal = meta?.studentCount ?? roster.length;
  const allScanned = studentsTotal > 0 && papersDone >= studentsTotal;
  const reviewLeft = meta?.needsReviewCount ?? 0;
  const finalized = meta?.status === 'finalized' || (papersDone > 0 && (meta?.finalizedCount ?? 0) >= papersDone);
  const canFinalize = allScanned && reviewLeft === 0 && !finalized;

  const runForPapers = async (kind: 'draft' | 'finalize') => {
    setBusy(kind);
    setActionMsg(null);
    try {
      const list = papers.data?.data ?? [];
      const targets = list.filter((p) => p.status === 'processed' || p.status === 'needs_review');
      await Promise.all(targets.map((p) => (kind === 'draft' ? paperService.saveDraft(p.id) : paperService.finalize(p.id))));
      setActionMsg(targets.length ? `${targets.length} paper(s) ${kind === 'draft' ? 'saved as draft' : 'finalized'}.` : 'Nothing to update.');
      exam.reload();
      res.reload();
      papers.reload();
    } catch (e) {
      setActionMsg(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const exportCsv = async () => {
    setBusy('csv');
    setActionMsg(null);
    try {
      await downloadProtectedFile(examService.resultsExportPath(id), `class-results-${id}.csv`);
    } catch (e) {
      setActionMsg(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const printReport = () => {
    if (!meta) return;
    void printHtml(
      reportHtml(meta, { mean: mean ?? 0, high: high ?? 0, low: low ?? 0, passPct: passPct ?? 0, verified: `${papersDone} / ${studentsTotal}` }, scored, itemAnalysis, distribution),
    ).catch((e) => setActionMsg(errorMessage(e)));
  };

  const printSlips = () => {
    if (!meta) return;
    void printHtml(slipsHtml(meta, rows, passing)).catch((e) => setActionMsg(errorMessage(e)));
  };

  const title = meta ? `${meta.subject} ${meta.title} – ${meta.program} ${meta.section} · Class Summary` : 'Class Summary';

  const statCard = (label: string, value: React.ReactNode, valueColor = colors.text) => (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={[styles.statValue, { color: valueColor }]}>{value}</Text>
    </View>
  );

  return (
    <Screen refreshing={res.loading} onRefresh={res.reload}>
      <Title subtitle="Exam Checker / Results" onBack={() => (router.canGoBack() ? router.back() : router.navigate('/results' as Href))}>{title}</Title>
      <ErrorBanner message={exam.error} onRetry={exam.reload} />
      <ErrorBanner message={actionMsg} />

      {res.loading && !res.data ? (
        <Loading />
      ) : meta ? (
        <View style={isWide ? styles.twoCol : undefined}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={styles.statRow}>
              {statCard('Status', humanize(meta.status))}
              {statCard('Mean score', mean ?? '—')}
              {statCard('Highest / Lowest', high != null ? `${high} / ${low}` : '—')}
              {statCard(`Passed (≥${passing})`, passPct != null ? `${passPct}%` : '—', passPct != null ? colors.success : colors.text)}
              {statCard('Verified papers', `${papersDone} / ${studentsTotal}`)}
            </View>

            <View style={styles.midRow}>
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Score Distribution</Text>
                <ColumnChart data={distribution.map((d) => ({ label: d.range, value: d.count, color: colors.leaf }))} height={130} />
              </View>
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Item Analysis</Text>
                {itemAnalysis.length ? (
                  <View>
                    <View style={styles.iaHead}>
                      <Text style={[styles.iaCell, styles.iaHeadText, { flex: 0.7 }]}>ITEM</Text>
                      <Text style={[styles.iaCell, styles.iaHeadText, { flex: 1 }]}>% CORRECT</Text>
                      <Text style={[styles.iaCell, styles.iaHeadText, { flex: 1 }]}>DIFFICULTY</Text>
                      <Text style={[styles.iaCell, styles.iaHeadText, { flex: 1 }]}>NOTE</Text>
                    </View>
                    {itemAnalysis.map((i) => {
                      const tone = DIFFICULTY_TONE[i.difficulty] ?? DIFFICULTY_TONE.Average;
                      return (
                        <View key={i.item} style={styles.iaRow}>
                          <Text style={[styles.iaCell, { flex: 0.7 }]}>#{i.item}</Text>
                          <Text style={[styles.iaCell, { flex: 1 }]}>{i.correct}%</Text>
                          <View style={{ flex: 1 }}>
                            <View style={[styles.chip, { backgroundColor: tone.bg }]}>
                              <Text style={[styles.chipText, { color: tone.fg }]}>{i.difficulty}</Text>
                            </View>
                          </View>
                          <Text style={[styles.iaCell, { flex: 1, color: colors.textMuted }]}>{i.note}</Text>
                        </View>
                      );
                    })}
                  </View>
                ) : (
                  <Text style={styles.muted}>Item-level analysis will appear here when per-item stats are available.</Text>
                )}
              </View>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>Student Scores</Text>
              <View style={styles.searchBox}>
                <Ionicons name="search" size={14} color={colors.textMuted} />
                <TextInput value={search} onChangeText={setSearch} placeholder="Search student" placeholderTextColor={colors.textMuted} style={styles.searchInput} />
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1 }}>
                <View style={{ minWidth: 620, flexGrow: 1 }}>
                  <View style={styles.tHead}>
                    {['STUDENT', 'ID', 'SCORE', '%', 'REMARKS', 'VERIFICATION'].map((h, i) => (
                      <Text key={h} style={[styles.tHeadCell, i === 0 && { flex: 1.6 }, i === 5 && { flex: 1.4 }]}>{h}</Text>
                    ))}
                  </View>
                  {visibleRows.length === 0 ? (
                    <EmptyState title="No students found" />
                  ) : (
                    visibleRows.map((r) => (
                      <Pressable
                        key={r.key}
                        disabled={!r.paperId}
                        onPress={() => router.navigate(`/papers/${r.paperId}` as Href)}
                        style={styles.tRow}
                      >
                        <Text style={[styles.tCell, { flex: 1.6 }]} numberOfLines={1}>{r.studentName}</Text>
                        <Text style={styles.tCell} numberOfLines={1}>{r.studentNumber}</Text>
                        <Text style={styles.tCell} numberOfLines={1}>{r.score != null ? `${r.score}${r.reviewStatus === 'needs_review' ? '*' : ''} / ${r.totalPoints}` : '—'}</Text>
                        <Text style={styles.tCell} numberOfLines={1}>{r.score != null ? `${Math.round((r.score / r.totalPoints) * 100)}%` : '—'}</Text>
                        <Text style={[styles.tCell, { color: r.score == null ? colors.textMuted : r.score >= passing ? colors.success : colors.danger }]} numberOfLines={1}>
                          {r.score == null ? '—' : r.score >= passing ? 'Passed' : 'Below passing'}
                        </Text>
                        <View style={{ flex: 1.4 }}>
                          <VerificationChip row={r} />
                        </View>
                      </Pressable>
                    ))
                  )}
                </View>
              </ScrollView>
            </View>
          </View>

          <View style={isWide ? styles.sideCol : undefined}>
            <View style={[styles.card, styles.sideCard]}>
              <View style={styles.cardHeadRow}>
                <Ionicons name="checkmark-done-circle-outline" size={15} color={colors.primary} />
                <Text style={styles.cardTitle}>Finalize Results</Text>
              </View>
              <ChecklistStep done={meta.answerKeyConfigured} title="Answer key saved" sub={`${meta.questionCount} items · ${meta.defaultPoints} pt each`} />
              <ChecklistStep done={allScanned} partial={papersDone > 0 && !allScanned} title="Papers scanned" sub={`${papersDone} of ${studentsTotal}`} />
              <ChecklistStep done={allScanned && reviewLeft === 0} partial={reviewLeft > 0} title="Review & verify" sub={reviewLeft ? `${reviewLeft} papers remaining` : 'All papers verified'} />
              <ChecklistStep done={finalized} title="Finalize" sub="Results become read-only" />
              {!canFinalize && !finalized ? (
                <View style={styles.lockBox}>
                  <Ionicons name="lock-closed-outline" size={14} color="#92600A" style={{ marginTop: 1 }} />
                  <Text style={styles.lockText}>
                    Finalize is disabled until all {studentsTotal} papers are scanned and verified.
                  </Text>
                </View>
              ) : null}
              <Pressable accessibilityRole="button" onPress={() => runForPapers('draft')} disabled={!!busy} style={[styles.outlineBtn, !!busy && { opacity: 0.6 }]}>
                <View style={styles.btnInner}>
                  <Ionicons name="save-outline" size={14} color={colors.text} />
                  <Text style={styles.outlineBtnText} numberOfLines={1}>{busy === 'draft' ? 'Saving…' : 'Save as Draft'}</Text>
                </View>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => runForPapers('finalize')}
                disabled={!!busy || !canFinalize}
                style={[styles.primaryBtn, !canFinalize && { opacity: 0.5 }]}
              >
                <View style={styles.btnInner}>
                  <Ionicons name={finalized ? 'checkmark' : 'lock-closed-outline'} size={14} color="#fff" />
                  <Text style={styles.primaryBtnText} numberOfLines={1}>{busy === 'finalize' ? 'Finalizing…' : finalized ? 'Finalized' : 'Finalize Results'}</Text>
                </View>
              </Pressable>
            </View>

            <View style={[styles.card, styles.sideCard]}>
              <View style={styles.cardHeadRow}>
                <Ionicons name="download-outline" size={15} color={colors.primary} />
                <Text style={styles.cardTitle}>Export</Text>
              </View>
              <ExportRow
                icon="document-text-outline"
                iconBg={colors.successLight}
                iconFg={colors.success}
                title="CSV file"
                sub="Student scores for gradebook"
                onPress={exportCsv}
                busy={busy === 'csv'}
              />
              <ExportRow
                icon="document-outline"
                iconBg={colors.dangerLight}
                iconFg={colors.danger}
                title="Printable class report"
                sub="Summary + item analysis (PDF)"
                onPress={printReport}
              />
              <ExportRow
                icon="people-outline"
                iconBg="#E0F2F1"
                iconFg="#0F766E"
                title="Individual score slips"
                sub="One page per student (PDF)"
                onPress={printSlips}
              />
            </View>
          </View>
        </View>
      ) : (
        <Loading />
      )}
    </Screen>
  );
}

export default function ClassResultsScreen() {
  return (
    <RoleGuard roles={['faculty']}>
      <ClassSummaryView />
    </RoleGuard>
  );
}

const styles = StyleSheet.create({
  twoCol: { flexDirection: 'row', gap: spacing.lg, alignItems: 'flex-start' },
  sideCol: { width: 300, flexShrink: 0 },
  statRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  stat: {
    flexGrow: 1,
    flexBasis: 110,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  statLabel: { fontSize: 11, color: colors.textMuted },
  statValue: { fontSize: 18, fontWeight: '800', marginTop: 2 },
  midRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  card: {
    flexGrow: 1,
    flexBasis: 300,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.lg,
    marginBottom: spacing.md,
  },
  sideCard: { flexGrow: 0, flexBasis: 'auto' },
  cardHeadRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm },
  cardTitle: { fontSize: 14, fontWeight: '700', color: colors.text, marginBottom: spacing.sm },
  muted: { fontSize: 12, color: colors.textMuted },
  chip: { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
  chipText: { fontSize: 11, fontWeight: '600' },

  iaHead: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: colors.border, paddingBottom: 6, marginBottom: 2 },
  iaHeadText: { fontSize: 10, fontWeight: '700', color: colors.textMuted, letterSpacing: 0.4 },
  iaRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border },
  iaCell: { fontSize: 12, color: colors.text },

  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm + 2,
    height: 34,
    marginBottom: spacing.sm,
  },
  searchInput: { flex: 1, fontSize: 13, color: colors.text, height: '100%', outlineStyle: 'none' } as object,
  tHead: { flexDirection: 'row', gap: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border, paddingBottom: 6 },
  tHeadCell: { flex: 1, fontSize: 10, fontWeight: '700', color: colors.textMuted, letterSpacing: 0.4 },
  tRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: colors.border, gap: spacing.sm },
  tCell: { flex: 1, fontSize: 12, color: colors.text },

  stepRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingVertical: 7 },
  stepTitle: { fontSize: 13, fontWeight: '600', color: colors.text },
  stepSub: { fontSize: 11, color: colors.textMuted, marginTop: 1 },
  lockBox: {
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'flex-start',
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#F0D9A0',
    borderRadius: radius.sm,
    padding: spacing.sm + 2,
    marginVertical: spacing.sm,
  },
  lockText: { flex: 1, fontSize: 11, color: '#92600A', lineHeight: 16 },
  outlineBtn: {
    width: '100%',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    marginTop: spacing.sm,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  outlineBtnText: { fontSize: 13, fontWeight: '600', color: colors.text, flexShrink: 1 },
  primaryBtn: {
    width: '100%',
    backgroundColor: colors.primary,
    borderRadius: radius.sm,
    marginTop: spacing.sm,
    overflow: 'hidden',
  },
  primaryBtnText: { fontSize: 13, fontWeight: '700', color: '#fff', flexShrink: 1 },
  btnInner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 38, paddingHorizontal: spacing.sm },

  exportRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm },
  exportIcon: { width: 34, height: 34, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  exportTitle: { fontSize: 13, fontWeight: '600', color: colors.text },
  exportSub: { fontSize: 11, color: colors.textMuted, marginTop: 1 },
});
