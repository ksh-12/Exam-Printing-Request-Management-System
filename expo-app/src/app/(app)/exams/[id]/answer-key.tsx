import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { router, useLocalSearchParams, type Href } from 'expo-router';

import { useDialog } from '@/components/Dialog';
import { RoleGuard } from '@/components/RoleGuard';
import { Button, ButtonRow, Card, Chip, ErrorBanner, Loading, Screen, SectionTitle, SuccessBanner, TextField, Title } from '@/components/ui';
import { useApiData } from '@/hooks/useApiData';
import { errorMessage } from '@/services/api';
import { examService } from '@/services/examService';
import type { AnswerKeyItem, ExamSectionType, Examination } from '@/services/types';
import { colors, radius, spacing } from '@/theme';

type Row = { questionNumber: number; correctAnswer: string; points: string };

const MATCHING_CHOICES = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];
const TEXT_TYPES: ExamSectionType[] = ['identification', 'enumeration'];
const SECTION_TYPE_LABELS: Record<ExamSectionType, string> = {
  multiple_choice: 'Multiple choice',
  true_false: 'True or False',
  matching: 'Matching type',
  identification: 'Identification',
  enumeration: 'Enumeration',
};
/** True/False is bubbled as A (True) / B (False) on the answer sheet. */
const TF_TO_SHEET: Record<string, string> = { T: 'A', TRUE: 'A', F: 'B', FALSE: 'B' };

type ItemSpec = { type: ExamSectionType; choices: string[]; text: boolean };

/** Question number → section type + accepted answers, derived from the exam's sections. */
function itemSpecs(exam: Examination): Map<number, ItemSpec> {
  const map = new Map<number, ItemSpec>();
  const mc: ItemSpec = { type: 'multiple_choice', choices: exam.choices, text: false };
  let next = 1;
  for (const s of exam.sections ?? []) {
    const spec: ItemSpec =
      s.type === 'matching'
        ? { type: 'matching', choices: MATCHING_CHOICES, text: false }
        : s.type === 'true_false'
          ? { type: 'true_false', choices: ['T', 'F'], text: false }
          : TEXT_TYPES.includes(s.type)
            ? { type: s.type, choices: [], text: true }
            : { type: 'multiple_choice', choices: exam.choices, text: false };
    for (let i = 0; i < s.items && next <= exam.questionCount; i += 1, next += 1) map.set(next, spec);
  }
  for (; next <= exam.questionCount; next += 1) map.set(next, mc);
  return map;
}

/** Stored value → display value for a row (T/F keys display as T/F, stored as A/B). */
function displayAnswer(spec: ItemSpec | undefined, stored: string): string {
  if (spec?.type === 'true_false') {
    const up = stored.toUpperCase();
    return up === 'A' || up === 'TRUE' || up === 'T' ? 'T' : up === 'B' || up === 'FALSE' || up === 'F' ? 'F' : stored;
  }
  return stored;
}

/** Display value → stored value for a bubble tap. */
function storeAnswer(spec: ItemSpec | undefined, label: string): string {
  if (spec?.type === 'true_false') return TF_TO_SHEET[label] ?? label;
  return label;
}

function AnswerKeyConfiguration() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { confirm } = useDialog();
  const data = useApiData(async () => {
    const [exam, key] = await Promise.all([examService.show(id), examService.getAnswerKey(id)]);
    return { exam, key };
  }, [id], { key: `exam:${id}:answerkey` });
  const [rows, setRows] = useState<Row[]>([]);
  const [bulkPoints, setBulkPoints] = useState('');
  const [quickEntry, setQuickEntry] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!data.data) return;
    const { exam, key } = data.data;
    const byNumber = new Map(key.map((k) => [k.questionNumber, k]));
    setRows(
      Array.from({ length: exam.questionCount }, (_, i) => {
        const existing = byNumber.get(i + 1);
        return {
          questionNumber: i + 1,
          correctAnswer: existing?.correctAnswer ?? '',
          points: String(existing?.points ?? exam.defaultPoints),
        };
      }),
    );
  }, [data.data]);

  const exam = data.data?.exam;
  const specs = useMemo(() => (exam ? itemSpecs(exam) : new Map<number, ItemSpec>()), [exam]);
  const totalPoints = useMemo(() => rows.reduce((sum, r) => sum + (Number(r.points) || 0), 0), [rows]);
  const missing = rows.filter((r) => !r.correctAnswer).length;

  /** Rows grouped per exam section, each entry carrying its row index for setRow. */
  const groups = useMemo(() => {
    if (!exam?.sections?.length) return [{ title: null, type: 'multiple_choice' as ExamSectionType, rows: rows.map((r, i) => ({ ...r, index: i })) }];
    const out: { title: string | null; type: ExamSectionType; rows: (Row & { index: number })[] }[] = [];
    let next = 0;
    for (const s of exam.sections) {
      out.push({ title: s.title, type: s.type, rows: rows.slice(next, next + s.items).map((r, i) => ({ ...r, index: next + i })) });
      next += s.items;
    }
    if (next < rows.length) out.push({ title: 'Other items', type: 'multiple_choice', rows: rows.slice(next).map((r, i) => ({ ...r, index: next + i })) });
    return out;
  }, [exam, rows]);

  const setRow = (index: number, patch: Partial<Row>) => setRows((current) => current.map((r, i) => (i === index ? { ...r, ...patch } : r)));

  const applyQuickEntry = () => {
    if (!exam) return;
    const letters = quickEntry.toUpperCase().replace(/[^A-Z]/g, '').split('');
    const valid = new Set([...exam.choices, ...MATCHING_CHOICES, 'T', 'F']);
    const invalid = letters.find((l) => !valid.has(l));
    if (invalid) {
      setError(`"${invalid}" is not a valid answer letter for this exam (A–J or T/F).`);
      return;
    }
    setError(null);
    let li = 0;
    setRows((current) =>
      current.map((r) => {
        const spec = specs.get(r.questionNumber);
        if (spec?.text) return r; // written items are typed, not letters
        const l = letters[li++];
        if (!l) return r;
        return { ...r, correctAnswer: spec?.type === 'true_false' ? TF_TO_SHEET[l] ?? l : l };
      }),
    );
  };

  const applyBulkPoints = () => {
    const value = Number(bulkPoints);
    if (Number.isNaN(value) || value <= 0) {
      setError('Points must be greater than 0.');
      return;
    }
    setError(null);
    setRows((current) => current.map((r) => ({ ...r, points: String(value) })));
  };

  const save = async () => {
    setError(null);
    setSuccess(null);
    if (missing > 0) {
      setError(`Select the correct answer for all items (${missing} missing).`);
      return;
    }
    const bad = rows.find((r) => Number.isNaN(Number(r.points)) || Number(r.points) <= 0);
    if (bad) {
      setError(`Item ${bad.questionNumber}: points must be greater than 0.`);
      return;
    }
    if ((exam?.paperCount ?? 0) > 0) {
      const ok = await confirm({
        title: 'Update the answer key?',
        message: 'Scores of papers that are not yet finalized will be recalculated. Finalized results are not changed.',
        confirmLabel: 'Save & recalculate',
      });
      if (!ok) return;
    }
    const items: AnswerKeyItem[] = rows.map((r) => ({ questionNumber: r.questionNumber, correctAnswer: r.correctAnswer, points: Number(r.points) }));
    setSaving(true);
    try {
      await examService.saveAnswerKey(id, items);
      setSuccess('Answer key saved.');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen>
      <Title subtitle={exam ? `${exam.title} · ${exam.questionCount} items` : undefined} onBack={() => (router.canGoBack() ? router.back() : router.navigate('/exams' as Href))}>Answer Key Configuration</Title>
      <ErrorBanner message={data.error} onRetry={data.reload} />
      {data.loading && !exam ? (
        <Loading />
      ) : exam ? (
        <>
          <Card>
            <SectionTitle>Quick entry</SectionTitle>
            <TextField label="Answers in order" value={quickEntry} onChangeText={setQuickEntry} autoCapitalize="characters" placeholder="e.g. ABCDDCBA..." hint="Letters fill items from #1 onward." />
            <ButtonRow>
              <Button label="Apply answers" variant="secondary" compact onPress={applyQuickEntry} />
            </ButtonRow>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm, marginTop: spacing.md }}>
              <View style={{ flex: 1 }}>
                <TextField label="Set all points to" keyboardType="decimal-pad" value={bulkPoints} onChangeText={setBulkPoints} />
              </View>
              <View style={{ marginBottom: spacing.md }}>
                <Button label="Apply" variant="secondary" compact onPress={applyBulkPoints} />
              </View>
            </View>
          </Card>

          <Card>
            <SectionTitle>
              Items · Total points: {totalPoints} {missing ? `· ${missing} missing` : ''}
            </SectionTitle>
            {groups.map((g, gi) => (
              <View key={g.title ?? `g${gi}`} style={gi > 0 ? { marginTop: spacing.md } : undefined}>
                {g.title ? (
                  <Text style={styles.groupTitle}>
                    {g.title}
                    <Text style={{ fontWeight: '400', color: colors.textMuted }}> · {SECTION_TYPE_LABELS[g.type] ?? g.type}</Text>
                  </Text>
                ) : null}
                <View style={styles.grid}>
                  {g.rows.map((row) => {
                    const spec = specs.get(row.questionNumber);
                    return (
                      <View key={row.questionNumber} style={[styles.item, spec?.text && styles.itemText, !row.correctAnswer && { borderColor: colors.warning }]}>
                        <Text style={styles.number}>{row.questionNumber}.</Text>
                        {spec?.text ? (
                          <TextInput
                            accessibilityLabel={`Accepted answers for item ${row.questionNumber}`}
                            value={row.correctAnswer}
                            onChangeText={(v) => setRow(row.index, { correctAnswer: v })}
                            placeholder={spec.type === 'enumeration' ? 'Accepted answers, e.g. CPU; RAM' : 'Accepted answer(s), e.g. JSON; JavaScript Object Notation'}
                            placeholderTextColor={colors.textMuted}
                            style={styles.textAnswer}
                          />
                        ) : (
                          <View style={{ flexDirection: 'row', flex: 1, flexWrap: 'wrap' }}>
                            {(spec?.choices ?? exam.choices).map((choice) => (
                              <Chip
                                key={choice}
                                label={choice}
                                active={displayAnswer(spec, row.correctAnswer) === choice}
                                onPress={() => setRow(row.index, { correctAnswer: storeAnswer(spec, choice) })}
                              />
                            ))}
                          </View>
                        )}
                        <TextInput
                          accessibilityLabel={`Points for item ${row.questionNumber}`}
                          value={row.points}
                          onChangeText={(v) => setRow(row.index, { points: v })}
                          keyboardType="decimal-pad"
                          style={styles.points}
                        />
                        <Text style={{ color: colors.textMuted, fontSize: 12 }}>pt</Text>
                      </View>
                    );
                  })}
                </View>
              </View>
            ))}
          </Card>

          <ErrorBanner message={error} />
          <SuccessBanner message={success} />
          <ButtonRow>
            <Button label="Save answer key" onPress={save} loading={saving} />
            {success ? <Button label="Next: add students" variant="secondary" onPress={() => router.navigate(`/exams/${id}/students` as Href)} /> : null}
          </ButtonRow>
        </>
      ) : null}
    </Screen>
  );
}

export default function AnswerKeyScreen() {
  return (
    <RoleGuard roles={['faculty']}>
      <AnswerKeyConfiguration />
    </RoleGuard>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  groupTitle: { fontSize: 13, fontWeight: '700', color: colors.text, marginBottom: spacing.sm },
  itemText: { flexBasis: '100%', flexGrow: 0 },
  textAnswer: {
    flex: 1,
    minWidth: 160,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: 8,
    paddingVertical: 4,
    fontSize: 12,
    color: colors.text,
    marginBottom: spacing.sm,
  },
  item: {
    flexGrow: 1,
    flexBasis: 300,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingTop: spacing.sm,
  },
  number: { width: 32, fontWeight: '700', color: colors.text, marginBottom: spacing.sm },
  points: {
    width: 52,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: 6,
    paddingVertical: 4,
    textAlign: 'center',
    marginBottom: spacing.sm,
    color: colors.text,
  },
});
