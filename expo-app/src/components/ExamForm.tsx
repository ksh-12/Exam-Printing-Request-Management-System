import { useState } from 'react';
import { Text, View } from 'react-native';

import { ANSWER_CHOICES, EXAM_TYPES, YEAR_LEVELS } from '@/constants/options';
import { useApiData } from '@/hooks/useApiData';
import { ApiError, errorMessage } from '@/services/api';
import { examService, type ExaminationInput } from '@/services/examService';
import { printingRequestService } from '@/services/printingRequestService';
import type { Examination } from '@/services/types';
import { colors, spacing } from '@/theme';
import { isValidDate } from '@/utils/format';
import { Button, ButtonRow, Card, Chip, ErrorBanner, SectionTitle, SelectField, TextField } from './ui';

const MAX_QUESTIONS = 100;

export function ExamForm({ existing, onSaved }: { existing?: Examination; onSaved: (exam: Examination) => void }) {
  const [form, setForm] = useState({
    examPrintingRequestId: existing?.examPrintingRequestId ?? '',
    title: existing?.title ?? '',
    subject: existing?.subject ?? '',
    examType: existing?.examType ?? '',
    program: existing?.program ?? '',
    yearLevel: existing?.yearLevel ?? '',
    section: existing?.section ?? '',
    examDate: existing?.examDate ?? '',
    questionCount: existing ? String(existing.questionCount) : '',
    defaultPoints: existing ? String(existing.defaultPoints) : '1',
  });
  const [choices, setChoices] = useState<string[]>(existing?.choices ?? ANSWER_CHOICES);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Examinations can be linked to the faculty member's own approved/printed requests.
  const linkable = useApiData(() => printingRequestService.list({ status: 'approved,queued,printing,completed,released' }), [], { key: 'requests:linkable:done' });

  const update = (key: keyof typeof form) => (value: string) => setForm((f) => ({ ...f, [key]: value }));

  const linkRequest = (id: string) => {
    const request = linkable.data?.data.find((r) => r.id === id);
    if (!request) return update('examPrintingRequestId')('');
    setForm((f) => ({
      ...f,
      examPrintingRequestId: id,
      title: f.title || request.examTitle || `${request.examType} Examination`,
      subject: request.subject,
      examType: request.examType,
      program: request.program,
      yearLevel: request.yearLevel,
      section: request.section,
      examDate: request.examDate ?? f.examDate,
    }));
  };

  const toggleChoice = (choice: string) =>
    setChoices((current) => {
      const next = current.includes(choice) ? current.filter((c) => c !== choice) : [...current, choice];
      return ANSWER_CHOICES.filter((c) => next.includes(c));
    });

  const save = async () => {
    const errors: Record<string, string> = {};
    (['title', 'subject', 'examType', 'program', 'yearLevel', 'section', 'examDate'] as const).forEach((k) => {
      if (!form[k].trim()) errors[k] = 'This field is required.';
    });
    if (form.examDate && !isValidDate(form.examDate)) errors.examDate = 'Use the format YYYY-MM-DD.';
    const questionCount = Number(form.questionCount);
    if (!Number.isInteger(questionCount) || questionCount < 1 || questionCount > MAX_QUESTIONS)
      errors.questionCount = `Enter a whole number from 1 to ${MAX_QUESTIONS} (limit of the standard answer sheet).`;
    const defaultPoints = Number(form.defaultPoints);
    if (Number.isNaN(defaultPoints) || defaultPoints <= 0) errors.defaultPoints = 'Points must be greater than 0.';
    if (choices.length < 2) errors.choices = 'Select at least two answer choices.';
    setFieldErrors(errors);
    setError(null);
    if (Object.keys(errors).length) return;

    const input: ExaminationInput = {
      title: form.title.trim(),
      subject: form.subject.trim(),
      examType: form.examType,
      program: form.program.trim(),
      yearLevel: form.yearLevel,
      section: form.section.trim(),
      examDate: form.examDate,
      questionCount,
      choices,
      defaultPoints,
      examPrintingRequestId: form.examPrintingRequestId || undefined,
    };

    setSaving(true);
    try {
      onSaved(existing ? await examService.update(existing.id, input) : await examService.create(input));
    } catch (e) {
      if (e instanceof ApiError && e.status === 422) setFieldErrors(e.fieldErrors());
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <View>
      <ErrorBanner message={error} />
      <Card>
        <SectionTitle>Link to a printing request (optional)</SectionTitle>
        <ErrorBanner message={linkable.error} onRetry={linkable.reload} />
        <SelectField
          label="Approved printing request"
          options={[{ label: 'None', value: '' }, ...(linkable.data?.data ?? []).map((r) => ({ label: `${r.requestNumber ?? `#${r.id}`} · ${r.subject} · ${r.section}`, value: r.id }))]}
          value={form.examPrintingRequestId}
          onChange={linkRequest}
        />
        <Text style={{ color: colors.textMuted, fontSize: 12 }}>Linking copies the subject and class details from the request.</Text>
      </Card>

      <Card>
        <SectionTitle>Examination</SectionTitle>
        <TextField label="Examination title" required value={form.title} onChangeText={update('title')} error={fieldErrors.title} />
        <TextField label="Subject" required value={form.subject} onChangeText={update('subject')} error={fieldErrors.subject} />
        <SelectField label="Exam type" required options={EXAM_TYPES} value={form.examType} onChange={update('examType')} error={fieldErrors.examType} />
        <TextField label="Program" required value={form.program} onChangeText={update('program')} error={fieldErrors.program} />
        <SelectField label="Year level" required options={YEAR_LEVELS} value={form.yearLevel} onChange={update('yearLevel')} error={fieldErrors.yearLevel} />
        <TextField label="Section" required value={form.section} onChangeText={update('section')} error={fieldErrors.section} />
        <TextField label="Exam date" required value={form.examDate} onChangeText={update('examDate')} placeholder="YYYY-MM-DD" error={fieldErrors.examDate} />
      </Card>

      <Card>
        <SectionTitle>Scoring rules</SectionTitle>
        <View style={{ flexDirection: 'row', gap: spacing.md }}>
          <View style={{ flex: 1 }}>
            <TextField label="Number of questions" required keyboardType="number-pad" value={form.questionCount} onChangeText={update('questionCount')} error={fieldErrors.questionCount} />
          </View>
          <View style={{ flex: 1 }}>
            <TextField label="Default points per question" required keyboardType="decimal-pad" value={form.defaultPoints} onChangeText={update('defaultPoints')} error={fieldErrors.defaultPoints} />
          </View>
        </View>
        <Text style={{ fontWeight: '600', color: colors.text, marginBottom: spacing.xs }}>Answer choices</Text>
        <View style={{ flexDirection: 'row' }}>
          {ANSWER_CHOICES.map((c) => (
            <Chip key={c} label={c} active={choices.includes(c)} onPress={() => toggleChoice(c)} />
          ))}
        </View>
        {fieldErrors.choices ? <Text style={{ color: colors.danger }}>{fieldErrors.choices}</Text> : null}
        <Text style={{ color: colors.textMuted, fontSize: 12 }}>
          Multiple-choice (bubble) items only. Points per question can be adjusted in the Answer Key Configuration. Unanswered and multiple-marked items score zero.
        </Text>
        {existing && existing.paperCount ? (
          <Text style={{ color: colors.warning, marginTop: spacing.sm }}>
            {existing.paperCount} paper(s) have been scanned. Changing the question count or choices will require re-processing.
          </Text>
        ) : null}
      </Card>

      <ButtonRow>
        <Button label={existing ? 'Save changes' : 'Create examination'} onPress={save} loading={saving} />
      </ButtonRow>
    </View>
  );
}
