import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { RoleGuard } from '@/components/RoleGuard';
import { ErrorBanner, Loading, Screen, Title } from '@/components/ui';
import { useApiData } from '@/hooks/useApiData';
import { errorMessage } from '@/services/api';
import { examService, paperService } from '@/services/examService';
import { protectedImageUri } from '@/services/fileTransfer';
import type { ExamSectionType, RecognizedAnswer, StudentPaper } from '@/services/types';
import { colors, radius, spacing, WIDE_BREAKPOINT } from '@/theme';

type Verdict = 'correct' | 'incorrect' | 'partial' | 'unanswered' | 'invalid';
const VERDICTS: { key: Verdict; label: string; icon?: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'correct', label: 'Correct (1 pt)', icon: 'checkmark' },
  { key: 'incorrect', label: 'Incorrect', icon: 'close' },
  { key: 'partial', label: 'Partial…' },
  { key: 'unanswered', label: 'Unanswered' },
  { key: 'invalid', label: 'Invalid (multiple)' },
];

/* Per-question format, derived from the exam's section definitions. */
type QuestionSpec = { kind: 'choice' | 'text'; type: ExamSectionType; choices: string[]; labels: Record<string, string> };

const TEXT_SECTION_TYPES = new Set<ExamSectionType>(['identification', 'enumeration']);
const SECTION_CHOICES: Partial<Record<ExamSectionType, string[]>> = {
  true_false: ['A', 'B'],
  matching: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'],
};
// Labels printed on the sheet (True/False items store A/B but display T/F).
const SECTION_LABELS: Partial<Record<ExamSectionType, Record<string, string>>> = {
  true_false: { A: 'T', B: 'F' },
};

function specOf(type: ExamSectionType, baseChoices: string[]): QuestionSpec {
  if (TEXT_SECTION_TYPES.has(type)) return { kind: 'text', type, choices: [], labels: {} };
  return { kind: 'choice', type, choices: SECTION_CHOICES[type] ?? baseChoices, labels: SECTION_LABELS[type] ?? {} };
}

const VERDICT_REASON: Record<Verdict, string> = {
  correct: 'Verified against the paper — intended answer matches the key.',
  incorrect: 'Verified against the paper — marked answer is wrong.',
  partial: 'Partial / faint mark — treated as answered.',
  unanswered: 'No readable mark — treated as unanswered.',
  invalid: 'Multiple marks detected — treated as invalid.',
};

/* ---------------- Demo / static preview data (matches mockup) --------------- */

const DEMO_INCORRECT = new Set([4, 17, 23, 30, 37, 44]);
const DEMO_UNCERTAIN = new Set([12, 35]);

const DEMO_ANSWERS: RecognizedAnswer[] = Array.from({ length: 50 }, (_, i) => {
  const n = i + 1;
  const key = (['B', 'A', 'C', 'D'] as const)[i % 4];
  if (DEMO_UNCERTAIN.has(n))
    return { id: `demo-a${n}`, questionNumber: n, detectedAnswer: n === 12 ? 'C' : key, selectedAnswer: n === 12 ? 'C' : key, correctAnswer: key, points: 1, isCorrect: true, status: 'uncertain', confidence: 0.58, isCorrected: false };
  if (n === 8) return { id: `demo-a${n}`, questionNumber: n, detectedAnswer: null, selectedAnswer: null, correctAnswer: key, points: 1, isCorrect: false, status: 'blank', confidence: null, isCorrected: false };
  if (DEMO_INCORRECT.has(n)) {
    const wrong = key === 'A' ? 'D' : 'A';
    return { id: `demo-a${n}`, questionNumber: n, detectedAnswer: wrong, selectedAnswer: wrong, correctAnswer: key, points: 1, isCorrect: false, status: 'answered', confidence: 0.97, isCorrected: false };
  }
  return { id: `demo-a${n}`, questionNumber: n, detectedAnswer: key, selectedAnswer: key, correctAnswer: key, points: 1, isCorrect: true, status: 'answered', confidence: 0.98, isCorrected: false };
});

const DEMO_PAPER = {
  id: 'demo', examinationId: 'demo', studentId: 'demo-s2', studentNumber: '2023-01458', studentName: 'Dela Peña, Juan M.',
  examinationTitle: 'IT 301 Midterm BSIT 3-A', originalName: 'paper-36.pdf', mimeType: 'application/pdf',
  status: 'processed', processingMessage: null, qualityScore: 0.93, processedAt: '2026-10-28T10:05:00Z',
  result: { correctCount: 41, incorrectCount: 6, unansweredCount: 1, score: 41, totalPoints: 50, percentage: 82, reviewStatus: 'needs_review', checkedAt: '2026-10-28T10:05:00Z', finalizedAt: null },
  recognizedAnswers: DEMO_ANSWERS,
  createdAt: '2026-10-28T09:36:00Z',
} as StudentPaper;

const DEMO_EXAM = { id: 'demo', questionCount: 50, choices: ['A', 'B', 'C', 'D'] } as import('@/services/types').Examination;

/* ---------------------------------------------------------------------------- */

function toneOf(a: RecognizedAnswer | undefined): { bg: string; fg: string; border: string; label: string } {
  if (!a || a.status === 'blank') return { bg: '#F4F6F8', fg: '#607D8B', border: '#E1E7EB', label: 'unanswered' };
  if (a.status === 'uncertain' || a.status === 'multiple') return { bg: colors.warningLight, fg: colors.warning, border: colors.warning, label: 'uncertain' };
  if (a.isCorrect) return { bg: colors.successLight, fg: colors.success, border: colors.success, label: 'correct' };
  if ((a.earnedPoints ?? 0) > 0) return { bg: '#E3F2FD', fg: '#1565C0', border: '#90CAF9', label: `partial · ${a.earnedPoints}/${a.points} pt` };
  return { bg: colors.dangerLight, fg: colors.danger, border: colors.danger, label: 'incorrect' };
}

function PaperImage({ paperId, pageCount, sheetPage }: { paperId: string; pageCount: number; sheetPage?: number }) {
  const [page, setPage] = useState(1); // pages are 1..pageCount — exactly the pages in the uploaded file
  const [uri, setUri] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const imagePage = pageCount > 0 ? page : 0;
  useEffect(() => {
    let cancelled = false;
    setUri(null);
    setError(null);
    protectedImageUri(paperService.imagePath(paperId, imagePage || undefined))
      .then((value) => !cancelled && setUri(value))
      .catch((e) => !cancelled && setError(errorMessage(e)));
    return () => {
      cancelled = true;
    };
  }, [paperId, imagePage]);

  return (
    <View>
      {error ? (
        <Text style={{ color: colors.danger, padding: spacing.md }}>Scanned image unavailable: {error}</Text>
      ) : !uri ? (
        <ActivityIndicator color={colors.primary} style={{ padding: spacing.xl }} />
      ) : (
        <Image source={{ uri }} style={styles.image} resizeMode="contain" />
      )}
      {pageCount > 1 ? (
        <View style={styles.pager}>
          <Pressable accessibilityRole="button" onPress={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1} style={[styles.pagerBtn, page === 1 && { opacity: 0.4 }]}>
            <Ionicons name="chevron-back" size={13} color={colors.primary} />
          </Pressable>
          <Text style={styles.pagerText}>Page {page} of {pageCount}{page === sheetPage ? ' · answer sheet' : ''}</Text>
          <Pressable accessibilityRole="button" onPress={() => setPage((p) => Math.min(pageCount, p + 1))} disabled={page >= pageCount} style={[styles.pagerBtn, page >= pageCount && { opacity: 0.4 }]}>
            <Ionicons name="chevron-forward" size={13} color={colors.primary} />
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

function PaperReview() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { width } = useWindowDimensions();
  const isWide = width >= WIDE_BREAKPOINT;

  const isDemo = id === 'demo';
  const paper = useApiData(() => (isDemo ? Promise.resolve(DEMO_PAPER) : paperService.show(id)), [id], { key: `paper:${id}` });
  const exam = useApiData(() => (isDemo ? Promise.resolve(DEMO_EXAM) : paper.data ? examService.show(paper.data.examinationId) : Promise.resolve(null)), [isDemo, paper.data?.examinationId], { key: isDemo ? `demo:exam` : paper.data ? `exam:${paper.data.examinationId}` : `paper-exam-pending:${id}` });
  const papers = useApiData(() => (isDemo || !paper.data ? Promise.resolve(null) : examService.listPapers(paper.data.examinationId, { perPage: 100 })), [isDemo, paper.data?.examinationId], { key: isDemo || !paper.data ? `paper-papers-pending:${id}` : `exam:${paper.data.examinationId}:papers` });

  const [localEdits, setLocalEdits] = useState<Record<number, string | null>>({});
  const [selected, setSelected] = useState<number | null>(null);
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [manualAnswer, setManualAnswer] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const answers = useMemo(
    () => (paper.data?.recognizedAnswers ?? []).map((a) => (a.questionNumber in localEdits ? { ...a, selectedAnswer: localEdits[a.questionNumber], isCorrected: true, isCorrect: localEdits[a.questionNumber] === a.correctAnswer } : a)),
    [paper.data, localEdits],
  );
  const byNumber = useMemo(() => new Map(answers.map((a) => [a.questionNumber, a])), [answers]);
  const questionCount = exam.data?.questionCount ?? Math.max(0, ...answers.map((a) => a.questionNumber));
  const choices = exam.data?.choices ?? ['A', 'B', 'C', 'D'];
  const ordered = useMemo(() => Array.from({ length: questionCount }, (_, i) => i + 1), [questionCount]);

  // Map every question number to its section format (choice set, labels, or write-in).
  const specMap = useMemo(() => {
    const map = new Map<number, QuestionSpec>();
    let q = 1;
    for (const section of exam.data?.sections ?? []) {
      const spec = specOf(section.type ?? 'multiple_choice', choices);
      for (let i = 0; i < (section.items ?? 0) && q <= questionCount; i++, q++) map.set(q, spec);
    }
    const fallback = specOf('multiple_choice', choices);
    for (; q <= questionCount; q++) map.set(q, fallback);
    return map;
  }, [exam.data?.sections, questionCount, choices]);
  const display = (spec: QuestionSpec | undefined, value: string | null | undefined) => (value ? (spec?.labels[value] ?? value) : value);

  const paperIndex = useMemo(() => {
    if (isDemo) return { n: 36, total: 42 };
    const list = [...(papers.data?.data ?? [])].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return { n: list.findIndex((p) => p.id === id) + 1, total: list.length };
  }, [papers.data, id, isDemo]);

  const result = paper.data?.result;
  const unresolved = answers.filter((a) => (a.status === 'uncertain' || a.status === 'multiple') && !a.isCorrected);
  const current = selected !== null ? byNumber.get(selected) : undefined;
  const currentSpec = selected !== null ? specMap.get(selected) : undefined;

  const pickItem = (n: number) => {
    setSelected(n);
    const a = byNumber.get(n);
    // Write-in items may carry text extracted from a digital sheet — prefill it.
    setManualAnswer(a?.selectedAnswer ?? (specMap.get(n)?.kind === 'text' ? a?.detectedAnswer ?? null : null));
    setVerdict(null);
    setReason('');
    setSaved(null);
    setError(null);
  };

  // Auto-select the first unresolved item when the paper loads.
  useEffect(() => {
    if (selected === null && unresolved.length) pickItem(unresolved[0].questionNumber);
  }, [unresolved.length, answers]);

  const verdictToAnswer = (v: Verdict): string | null => (v === 'correct' ? (current?.correctAnswer ?? manualAnswer) : v === 'incorrect' ? null : v === 'unanswered' ? null : manualAnswer);

  const save = async (advance: boolean) => {
    if (selected === null) return;
    const answer = verdict ? verdictToAnswer(verdict) : manualAnswer;
    const finalReason = reason.trim() || (verdict ? VERDICT_REASON[verdict] : '');
    if (!finalReason) {
      setError('A reason is required — it is saved to the audit log.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (isDemo) {
        setLocalEdits((current) => ({ ...current, [selected]: answer }));
      } else {
        await paperService.correctAnswers(id, [{ questionNumber: selected, selectedAnswer: answer }], finalReason);
      }
      await paper.reload();
      setSaved(`Item ${selected} saved.`);
      if (advance) {
        const next = answers.find((a) => (a.status === 'uncertain' || a.status === 'multiple') && !a.isCorrected && a.questionNumber !== selected);
        if (next) pickItem(next.questionNumber);
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const stepItem = (dir: -1 | 1) => {
    if (selected === null) return;
    const idx = ordered.indexOf(selected) + dir;
    if (idx >= 0 && idx < ordered.length) pickItem(ordered[idx]);
  };

  const stat = (label: string, value: string | number) => (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel} numberOfLines={1}>{label}</Text>
    </View>
  );

  const itemGrid = (
    <View style={styles.card}>
      <View style={styles.legendRow}>
        <Text style={styles.cardTitle}>Items 1–{questionCount}</Text>
        <View style={styles.legend}>
          {[['correct', colors.successLight, colors.success], ['partial', '#E3F2FD', '#1565C0'], ['incorrect', colors.dangerLight, colors.danger], ['uncertain', colors.warningLight, colors.warning], ['unanswered', '#F4F6F8', '#607D8B']].map(([label, bg, fg]) => (
            <View key={label} style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: bg as string }]} />
              <Text style={[styles.legendText, { color: fg as string }]}>{label}</Text>
            </View>
          ))}
        </View>
      </View>
      <View style={styles.grid}>
        {ordered.map((n) => {
          const a = byNumber.get(n);
          const t = toneOf(a);
          const isSel = n === selected;
          const spec = specMap.get(n);
          const clip = (v: string | null | undefined) => (v && v.length > 10 ? `${v.slice(0, 9)}…` : v);
          const letter = clip(display(spec, a?.selectedAnswer)) ?? '·';
          const keyLetter = a && !a.isCorrect && a.correctAnswer && a.selectedAnswer !== a.correctAnswer ? `(${clip(display(spec, a.correctAnswer))})` : '';
          return (
            <Pressable key={n} accessibilityRole="button" onPress={() => pickItem(n)} style={[styles.cell, { backgroundColor: t.bg, borderColor: isSel ? colors.primary : t.border, borderWidth: isSel ? 2 : 1 }]}>
              <Text style={[styles.cellNum, { color: t.fg }]}>{n}</Text>
              <Text style={[styles.cellLetter, { color: t.fg }]} numberOfLines={1} ellipsizeMode="tail">{letter}{keyLetter}</Text>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.infoBox}>
        <Ionicons name="information-circle-outline" size={14} color={colors.primaryDark} style={{ marginTop: 1 }} />
        <Text style={styles.infoText}>
          Each item shows the detected answer; incorrect items show the key in parentheses. Overrides are saved to the audit log.
        </Text>
      </View>
    </View>
  );

  const reviewPanel = (
    <View style={styles.card}>
      <View style={styles.panelHeader}>
        <Ionicons name="create-outline" size={15} color={colors.primary} />
        <Text style={styles.cardTitle}>Review Item {selected ?? '—'}</Text>
        {current ? (
          <View style={[styles.chip, { backgroundColor: toneOf(current).bg }]}>
            <Text style={[styles.chipText, { color: toneOf(current).fg }]}>{toneOf(current).label}</Text>
          </View>
        ) : null}
      </View>

      {selected === null ? (
        <Text style={styles.muted}>Select an item to review.</Text>
      ) : (
        <>
          <Text style={styles.panelLabel}>Scanned area</Text>
          {currentSpec?.kind === 'text' ? (
            <View style={styles.scannedBox}>
              <Text style={styles.scannedNum}>{selected}</Text>
              <Text style={[current?.detectedAnswer ? styles.scannedText : styles.muted, { flex: 1 }]}>
                {current?.detectedAnswer ?? 'Write-in item — read the answer on the scanned page'}
              </Text>
            </View>
          ) : (
            <View style={styles.scannedBox}>
              <Text style={styles.scannedNum}>{selected}</Text>
              <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', flex: 1 }}>
                {(currentSpec?.choices ?? choices).map((c) => {
                  const filled = current?.detectedAnswer === c;
                  return (
                    <View key={c} style={[styles.bubble, filled && styles.bubbleFilled]}>
                      <Text style={[styles.bubbleText, filled && styles.bubbleTextFilled]}>{currentSpec?.labels[c] ?? c}</Text>
                    </View>
                  );
                })}
              </View>
            </View>
          )}

          <View style={styles.noteBox}>
            <Ionicons name="warning-outline" size={13} color="#92600A" style={{ marginTop: 1 }} />
            <Text style={styles.noteText}>
              {currentSpec?.kind === 'text'
                ? current?.detectedAnswer
                  ? `Text read from the sheet: "${current.detectedAnswer}".`
                  : 'Write-in item — no bubble to read.'
                : `${current?.detectedAnswer ? `${display(currentSpec, current.detectedAnswer)} is filled` : 'No clear mark detected'}${current?.confidence != null ? ` (confidence ${Math.round(current.confidence * 100)}%)` : ''}${current?.status === 'multiple' ? ' — multiple marks found' : ''}.`}{' '}
              Answer key: {display(currentSpec, current?.correctAnswer) ?? '—'}
              {current ? ` · Earned: ${current.earnedPoints ?? 0}/${current.points} pt` : ''}
            </Text>
          </View>

          <Text style={styles.panelLabel}>Student&apos;s answer</Text>
          {currentSpec?.kind === 'text' ? (
            <TextInput
              value={manualAnswer ?? ''}
              onChangeText={(v) => { setManualAnswer(v || null); setVerdict(null); }}
              placeholder="Type the student's written answer..."
              placeholderTextColor={colors.textMuted}
              style={styles.textAnswerInput}
            />
          ) : (
            <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
              {(currentSpec?.choices ?? choices).map((c) => {
                const filled = manualAnswer === c;
                return (
                  <Pressable key={c} accessibilityRole="button" onPress={() => { setManualAnswer(c); setVerdict(null); }} style={[styles.bubble, filled && styles.bubbleFilled]}>
                    <Text style={[styles.bubbleText, filled && styles.bubbleTextFilled]}>{currentSpec?.labels[c] ?? c}</Text>
                  </Pressable>
                );
              })}
            </View>
          )}

          <Text style={styles.panelLabel}>Manual check / override</Text>
          <View style={styles.verdictRow}>
            {VERDICTS.slice(0, 2).map((v) => (
              <Pressable key={v.key} accessibilityRole="button" onPress={() => { setVerdict(v.key); setReason(VERDICT_REASON[v.key]); }} style={[styles.verdictBtn, verdict === v.key && styles.verdictBtnActive]}>
                {v.icon ? <Ionicons name={v.icon} size={13} color={verdict === v.key ? colors.primaryDark : colors.text} /> : null}
                <Text style={[styles.verdictText, verdict === v.key && { color: colors.primaryDark, fontWeight: '700' }]}>{v.key === 'correct' ? `Correct (${current?.points ?? 1} pt)` : v.label}</Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.verdictRow}>
            {VERDICTS.slice(2).map((v) => (
              <Pressable key={v.key} accessibilityRole="button" onPress={() => { setVerdict(v.key); setReason(VERDICT_REASON[v.key]); }} style={[styles.verdictBtn, verdict === v.key && styles.verdictBtnActive]}>
                <Text style={[styles.verdictText, verdict === v.key && { color: colors.primaryDark, fontWeight: '700' }]}>{v.label}</Text>
              </Pressable>
            ))}
          </View>

          <Text style={styles.panelLabel}>Reason (saved to audit log) *</Text>
          <TextInput
            multiline
            value={reason}
            onChangeText={setReason}
            placeholder="e.g. Erasure on A; intended answer is C."
            placeholderTextColor={colors.textMuted}
            style={styles.reasonInput}
          />

          {error ? <Text style={styles.errorText}>{error}</Text> : null}
          {saved ? <Text style={styles.savedText}>{saved}</Text> : null}

          <View style={styles.navRow}>
            <Pressable accessibilityRole="button" onPress={() => stepItem(-1)} disabled={selected === ordered[0]} style={[styles.outlineBtn, selected === ordered[0] && { opacity: 0.5 }]}>
              <Ionicons name="chevron-back" size={13} color={colors.text} />
              <Text style={styles.outlineBtnText}>Prev</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => save(true)} disabled={busy} style={[styles.primaryBtn, busy && { opacity: 0.6 }]}>
              <Text style={styles.primaryBtnText}>{busy ? 'Saving…' : 'Save & Next Uncertain'}</Text>
              <Ionicons name="chevron-forward" size={13} color="#fff" />
            </Pressable>
          </View>
        </>
      )}
    </View>
  );

  const title = paper.data
    ? `${paper.data.studentName || 'Unassigned paper'} · ${paper.data.studentNumber || '—'}`
    : 'Answer Sheet Review';

  return (
    <Screen refreshing={paper.loading} onRefresh={paper.reload}>
      <Title subtitle={`Exam Checker / ${paper.data?.examinationTitle ?? ''}${paperIndex.n ? ` / Paper ${paperIndex.n} of ${paperIndex.total}` : ''}`} onBack={() => (router.canGoBack() ? router.back() : router.navigate('/papers' as Href))}>{title}</Title>
      <ErrorBanner message={paper.error} onRetry={paper.reload} />
      {paper.loading && !paper.data ? (
        <Loading />
      ) : paper.data ? (
        <View style={isWide ? styles.twoCol : undefined}>
          <View style={styles.imageCol}>
            <View style={styles.card}>
              <View style={styles.panelHeader}>
                <Ionicons name="image-outline" size={15} color={colors.primary} />
                <Text style={styles.cardTitle}>Scanned Paper</Text>
                <Text style={styles.muted}>Zoom 100%</Text>
              </View>
              <View style={styles.imageFrame}>
                {isDemo ? (
                  <View style={styles.demoSheet}>
                    <Ionicons name="document-text-outline" size={40} color={colors.textMuted} />
                    <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 6 }}>ANSWER SHEET · paper-36.pdf</Text>
                    <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 2 }}>Preview unavailable in demo</Text>
                  </View>
                ) : (
                  <PaperImage paperId={paper.data.id} pageCount={paper.data.pageCount ?? 0} sheetPage={paper.data.sheetPages?.[0]} />
                )}
              </View>
            </View>
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={styles.statRow}>
              {stat('Provisional score', result ? `${Number(result.score)}/${Number(result.totalPoints)}` : '—')}
              {stat('Correct', result?.correctCount ?? '—')}
              {stat('Incorrect', result?.incorrectCount ?? '—')}
              {stat('Unanswered', result?.unansweredCount ?? '—')}
            </View>
            {itemGrid}
          </View>
          <View style={isWide ? styles.sideCol : undefined}>{reviewPanel}</View>
        </View>
      ) : null}
    </Screen>
  );
}

export default function PaperReviewScreen() {
  return (
    <RoleGuard roles={['faculty']}>
      <PaperReview />
    </RoleGuard>
  );
}

const styles = StyleSheet.create({
  twoCol: { flexDirection: 'row', gap: spacing.lg, alignItems: 'flex-start' },
  imageCol: { width: 300, flexShrink: 0 },
  sideCol: { width: 300, flexShrink: 0 },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.lg,
    marginBottom: spacing.md,
  },
  panelHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm, flexWrap: 'wrap' },
  cardTitle: { fontSize: 14, fontWeight: '700', color: colors.text, flex: 1 },
  muted: { fontSize: 11, color: colors.textMuted },
  imageFrame: { borderRadius: radius.sm, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, overflow: 'hidden', minHeight: 300, justifyContent: 'center' },
  demoSheet: { alignItems: 'center', justifyContent: 'center', paddingVertical: 60 },
  image: { width: '100%', height: 420 },
  pager: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingVertical: spacing.sm },
  pagerBtn: { borderWidth: 1, borderColor: colors.primary, borderRadius: radius.sm, paddingHorizontal: 10, paddingVertical: 4 },
  pagerText: { fontSize: 12, fontWeight: '600', color: colors.text },
  statRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  stat: {
    flexGrow: 1,
    flexBasis: 90,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
    alignItems: 'center',
  },
  statValue: { fontSize: 17, fontWeight: '800', color: colors.text },
  statLabel: { fontSize: 10, color: colors.textMuted, marginTop: 2, textAlign: 'center' },
  legendRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendDot: { width: 10, height: 10, borderRadius: 3 },
  legendText: { fontSize: 11, fontWeight: '600', textTransform: 'capitalize' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  cell: { width: 56, borderRadius: 6, paddingVertical: 6, alignItems: 'center', borderWidth: 1, overflow: 'hidden' },
  cellNum: { fontSize: 12, fontWeight: '800' },
  cellLetter: { fontSize: 10, marginTop: 1, width: '100%', textAlign: 'center' },
  infoBox: {
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'flex-start',
    backgroundColor: colors.primaryLight,
    borderRadius: radius.sm,
    padding: spacing.md,
    marginTop: spacing.md,
  },
  infoText: { flex: 1, fontSize: 11, color: colors.primaryDark, lineHeight: 16 },
  chip: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
  chipText: { fontSize: 10, fontWeight: '700', textTransform: 'capitalize' },
  panelLabel: { fontSize: 12, fontWeight: '600', color: colors.textMuted, marginTop: spacing.sm, marginBottom: 6 },
  scannedBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    padding: spacing.md,
  },
  scannedNum: { fontSize: 13, fontWeight: '700', color: colors.text, width: 22 },
  scannedText: { fontSize: 12, fontWeight: '600', color: colors.text },
  bubble: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1.5,
    borderColor: '#C7D0D8',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  bubbleFilled: { backgroundColor: colors.primary, borderColor: colors.primary },
  bubbleText: { fontSize: 12, fontWeight: '600', color: colors.textMuted },
  bubbleTextFilled: { color: '#fff' },
  noteBox: {
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'flex-start',
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#F0D9A0',
    borderRadius: radius.sm,
    padding: spacing.md,
    marginTop: spacing.sm,
  },
  noteText: { flex: 1, fontSize: 11, color: '#92600A', lineHeight: 16 },
  verdictRow: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.xs },
  verdictBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 7,
    backgroundColor: colors.surface,
    flex: 1,
    justifyContent: 'center',
  },
  verdictBtnActive: { borderColor: colors.primary, backgroundColor: colors.primaryLight },
  verdictText: { fontSize: 12, color: colors.text },
  textAnswerInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    padding: spacing.sm + 2,
    fontSize: 13,
    color: colors.text,
    outlineStyle: 'none',
  } as object,
  reasonInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    padding: spacing.sm + 2,
    fontSize: 12,
    color: colors.text,
    minHeight: 60,
    textAlignVertical: 'top',
    outlineStyle: 'none',
  } as object,
  errorText: { color: colors.danger, fontSize: 12, marginTop: spacing.xs },
  savedText: { color: colors.success, fontSize: 12, fontWeight: '600', marginTop: spacing.xs },
  navRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  outlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 9,
    backgroundColor: colors.surface,
  },
  outlineBtnText: { fontSize: 13, fontWeight: '600', color: colors.text },
  primaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.primary,
    borderRadius: radius.sm,
    paddingVertical: 10,
  },
  primaryBtnText: { fontSize: 13, fontWeight: '700', color: '#fff' },
});
