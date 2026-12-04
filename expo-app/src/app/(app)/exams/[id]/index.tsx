import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { AppModal } from '@/components/AppModal';
import { DataTable } from '@/components/DataTable';
import { useDialog } from '@/components/Dialog';
import { ExamForm } from '@/components/ExamForm';
import { RoleGuard } from '@/components/RoleGuard';
import { Button, ButtonRow, Card, EmptyState, ErrorBanner, FilterChips, InfoRow, Loading, Pagination, Screen, SectionTitle, StatusBadge, Title } from '@/components/ui';
import { useApiData } from '@/hooks/useApiData';
import { errorMessage } from '@/services/api';
import { examService } from '@/services/examService';
import { downloadProtectedFile } from '@/services/fileTransfer';
import type { Examination, StudentPaper } from '@/services/types';
import { colors, radius, spacing } from '@/theme';
import { formatDate, formatDateTime, formatPercent } from '@/utils/format';

const PAPER_FILTERS = [
  { label: 'All papers', value: '' },
  { label: 'Needs review', value: 'needs_review' },
  { label: 'Processing', value: 'uploaded,processing' },
  { label: 'Draft', value: 'processed,draft' },
  { label: 'Finalized', value: 'finalized' },
  { label: 'Failed', value: 'failed' },
];

function Step({ index, title, done, detail, onPress }: { index: number; title: string; done: boolean; detail: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[styles.step, done && styles.stepDone]}>
      <View style={[styles.stepCircle, done && { backgroundColor: colors.primary, borderColor: colors.primary }]}>
        <Text style={{ color: done ? '#fff' : colors.textMuted, fontWeight: '700' }}>{done ? '✓' : index}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ fontWeight: '700', color: colors.text }}>{title}</Text>
        <Text style={{ color: colors.textMuted, fontSize: 12 }}>{detail}</Text>
      </View>
      <Text style={{ color: colors.primary }}>›</Text>
    </Pressable>
  );
}

const SECTION_TYPE_LABELS: Record<string, string> = {
  multiple_choice: 'Multiple Choice',
  true_false: 'True or False',
  matching: 'Matching Type',
  identification: 'Identification',
  enumeration: 'Enumeration',
};

/** Unique section type labels in order (e.g. Multiple Choice, True or False). */
function questionTypes(e: Examination): string[] {
  const seen = new Set<string>();
  for (const s of e.sections ?? []) {
    seen.add(SECTION_TYPE_LABELS[s.type] ?? s.type);
  }
  return seen.size ? [...seen] : [e.choices.join(', ')];
}

/** "36 / 60 (60%)" using the passing score against total points. */
function passingSummary(e: Examination): string {
  const passing = e.passingScore != null ? Number(e.passingScore) : null;
  const total = e.totalPoints != null ? Number(e.totalPoints) : null;
  if (passing == null || total == null || total <= 0) return '—';
  return `${passing} / ${total} (${Math.round((passing / total) * 100)}%)`;
}

function ExamOverview() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { confirm } = useDialog();
  const exam = useApiData(() => examService.show(id), [id], { key: `exam:${id}` });
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const papers = useApiData(() => examService.listPapers(id, { page, status: status || undefined }), [id, page, status], { key: `exam:${id}:papers:${page}:${status}` });
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [showEdit, setShowEdit] = useState(false);

  const e = exam.data;

  const downloadSheet = async () => {
    if (!e) return;
    setBusy('sheet');
    setActionError(null);
    try {
      await downloadProtectedFile(examService.answerSheetPath(id), `answer-sheet-${e.subject.replace(/\s+/g, '-')}-${e.section}.pdf`);
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!(await confirm({ title: 'Delete examination?', message: 'Examinations with finalized results cannot be deleted.', confirmLabel: 'Delete', destructive: true }))) return;
    setBusy('delete');
    try {
      await examService.remove(id);
      router.replace('/exams');
    } catch (err) {
      setActionError(errorMessage(err));
      setBusy(null);
    }
  };

  return (
    <Screen refreshing={exam.loading} onRefresh={() => { void exam.reload(); void papers.reload(); }}>
      <ErrorBanner message={exam.error ?? actionError} onRetry={exam.error ? exam.reload : undefined} />
      {exam.loading && !e ? (
        <Loading />
      ) : e ? (
        <>
          <Title subtitle={`${e.subject} · ${e.program} ${e.yearLevel} ${e.section} · ${formatDate(e.examDate)}`} onBack={() => router.navigate('/exams')}>{e.title}</Title>

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md }}>
            <Card style={{ flexGrow: 1, flexBasis: 320 }}>
              <SectionTitle>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Ionicons name="grid-outline" size={15} color={colors.primaryDark} />
                  <Text style={{ fontWeight: '800', color: colors.text }}>Exam Setup</Text>
                </View>
              </SectionTitle>
              <InfoRow label="Examination" value={e.examType} />
              <InfoRow label="Questions" value={e.questionCount} />
              <InfoRow
                label="Question Types"
                value={
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {questionTypes(e).map((t) => (
                      <View key={t} style={styles.typeChip}>
                        <Text style={styles.typeChipText}>{t}</Text>
                      </View>
                    ))}
                  </View>
                }
              />
              <InfoRow label="Default Points" value={String(e.defaultPoints)} />
              <InfoRow label="Total Points" value={e.totalPoints !== undefined ? String(e.totalPoints) : '—'} />
              <InfoRow label="Passing Score" value={passingSummary(e)} />
              <ButtonRow>
                <Button label="Edit setup" variant="secondary" compact onPress={() => setShowEdit(true)} />
                <Button label="Answer sheet template (PDF)" variant="secondary" compact loading={busy === 'sheet'} onPress={downloadSheet} />
                <Button label="Delete" variant="danger" compact loading={busy === 'delete'} onPress={remove} />
              </ButtonRow>
            </Card>
            <Card style={{ flexGrow: 2, flexBasis: 420 }}>
              <SectionTitle>Checking workflow</SectionTitle>
              <Step index={1} title="Answer key configuration" done={!!e.answerKeyConfigured} detail={e.answerKeyConfigured ? 'Official answer key saved' : 'Set the correct answer and points for each item'} onPress={() => router.navigate(`/exams/${id}/answer-key` as Href)} />
              <Step index={2} title="Students" done={(e.studentCount ?? 0) > 0} detail={`${e.studentCount ?? 0} student(s) in this class`} onPress={() => router.navigate(`/exams/${id}/students` as Href)} />
              <Step index={3} title="Scan / upload answer sheets" done={(e.paperCount ?? 0) > 0} detail={`${e.paperCount ?? 0} paper(s) uploaded`} onPress={() => router.navigate(`/exams/${id}/scan` as Href)} />
              <Step index={4} title="Review & finalize" done={(e.paperCount ?? 0) > 0 && e.finalizedCount === e.paperCount} detail={`${e.needsReviewCount ?? 0} require review · ${e.finalizedCount ?? 0} finalized`} onPress={() => setStatus('needs_review')} />
              <Step index={5} title="Class results & reports" done={(e.finalizedCount ?? 0) > 0} detail="Statistics, CSV export, printable report" onPress={() => router.navigate(`/exams/${id}/results` as Href)} />
            </Card>
          </View>

          <Card>
            <SectionTitle right={<Button label="+ Scan papers" compact onPress={() => router.navigate(`/exams/${id}/scan` as Href)} />}>Student papers</SectionTitle>
            <FilterChips options={PAPER_FILTERS} value={status} onChange={(v) => { setPage(1); setStatus(v); }} />
            <ErrorBanner message={papers.error} onRetry={papers.reload} />
            {papers.loading && !papers.data ? (
              <Loading />
            ) : papers.data && papers.data.data.length === 0 ? (
              <EmptyState title="No papers in this category" />
            ) : papers.data ? (
              <>
                <DataTable<StudentPaper>
                  rows={papers.data.data}
                  keyOf={(p) => p.id}
                  onRowPress={(p) => router.navigate(`/papers/${p.id}` as Href)}
                  columns={[
                    { key: 'sid', title: 'Student ID', width: 130, render: (p) => p.studentNumber },
                    { key: 'name', title: 'Student', render: (p) => p.studentName },
                    { key: 'score', title: 'Score', width: 110, render: (p) => (p.result ? `${p.result.score} / ${p.result.totalPoints}` : '—') },
                    { key: 'pct', title: '%', width: 90, render: (p) => (p.result ? formatPercent(p.result.percentage) : '—') },
                    { key: 'checked', title: 'Processed', hideOnMobile: true, render: (p) => formatDateTime(p.processedAt) },
                    { key: 'status', title: 'Status', width: 140, render: (p) => <StatusBadge status={p.status} /> },
                  ]}
                />
                <Pagination page={papers.data.meta.current_page} lastPage={papers.data.meta.last_page} total={papers.data.meta.total} loading={papers.loading} onChange={setPage} />
              </>
            ) : null}
          </Card>

          <AppModal visible={showEdit} onClose={() => setShowEdit(false)} title="Edit Examination Setup" subtitle={e.title} wide>
            <ExamForm
              existing={e}
              onSaved={() => {
                setShowEdit(false);
                void exam.reload();
              }}
            />
          </AppModal>
        </>
      ) : null}
    </Screen>
  );
}

export default function ExamOverviewScreen() {
  return (
    <RoleGuard roles={['faculty']}>
      <ExamOverview />
    </RoleGuard>
  );
}

const styles = StyleSheet.create({
  typeChip: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 999,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
  },
  typeChipText: { fontSize: 12, fontWeight: '600', color: colors.text },
  step: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    marginBottom: spacing.sm,
  },
  stepDone: { backgroundColor: colors.primaryLight, borderColor: '#B7DEC4' },
  stepCircle: { width: 30, height: 30, borderRadius: 15, borderWidth: 2, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
});
