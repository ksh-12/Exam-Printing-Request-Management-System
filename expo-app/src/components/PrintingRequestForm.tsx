import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { EXAM_TYPES } from '@/constants/options';
import { useAuth } from '@/context/AuthContext';
import { useApiData } from '@/hooks/useApiData';
import { ApiError, errorMessage } from '@/services/api';
import { examService } from '@/services/examService';
import { DOCX_MIME_TYPE, pdfPageCount, pickPdf, validateUploadSize } from '@/services/fileTransfer';
import { printRateService } from '@/services/printingService';
import type { PrintingRequestInput } from '@/services/printingRequestService';
import { printingRequestService } from '@/services/printingRequestService';
import type { CostBreakdown, PickedFile, PrintingRequest } from '@/services/types';
import { colors, radius, spacing, WIDE_BREAKPOINT } from '@/theme';
import { formatBytes, formatCurrency, isValidDate } from '@/utils/format';
import { Button, ChoicePills, DateField, DropdownField, ErrorBanner, TextField, type Option } from './ui';

type FormState = Omit<PrintingRequestInput, 'pages' | 'copies'> & { pages: string; copies: string };

function initialState(existing?: PrintingRequest): FormState {
  return {
    examType: existing?.examType ?? '',
    examTitle: existing?.examTitle ?? '',
    subject: existing?.subject ?? '',
    program: existing?.program ?? '',
    yearLevel: existing?.yearLevel ?? '',
    section: existing?.section ?? '',
    examDate: existing?.examDate ?? '',
    pages: existing ? String(existing.pages) : '',
    copies: existing ? String(existing.copies) : '',
    paperSize: existing?.paperSize ?? '',
    paperType: existing?.paperType ?? '',
    printingMode: existing?.printingMode ?? '',
    printingSides: existing?.printingSides ?? '',
    layout: existing?.layout ?? 'Portrait',
    additionalInstructions: existing?.additionalInstructions ?? '',
  };
}

const unique = (values: (string | null | undefined)[]): Option[] =>
  [...new Set(values.filter((v): v is string => !!v?.trim()))].sort().map((v) => ({ label: v, value: v }));

/** Mockup: "Printing Mode" is single/double-sided. */
const SIDES_OPTIONS: Option[] = [
  { label: 'Back-to-back', value: 'double_sided' },
  { label: 'Single-sided', value: 'single_sided' },
];

/** Mockup "Layout" options; the API stores the orientation string. */
const LAYOUT_OPTIONS: Option[] = [{ label: 'Portrait', value: 'Portrait' }];

/** Exam set options; stored in the exam_title attribute. */
const SET_OPTIONS: Option[] = [
  { label: 'Set A', value: 'Set A' },
  { label: 'Set B', value: 'Set B' },
];

export type SubmitIntent = 'draft' | 'submit';

function CardHeader({ icon, title, right }: { icon: keyof typeof Ionicons.glyphMap; title: string; right?: string }) {
  return (
    <View style={styles.cardHeader}>
      <View style={styles.cardHeaderIcon}>
        <Ionicons name={icon} size={16} color={colors.primary} />
      </View>
      <Text style={styles.cardHeaderTitle}>{title}</Text>
      {right ? <Text style={styles.cardHeaderRight}>{right}</Text> : null}
    </View>
  );
}

function FieldLabel({ children, required }: { children: string; required?: boolean }) {
  return (
    <Text style={styles.fieldLabel}>
      {children}
      {required ? <Text style={{ color: colors.danger }}> *</Text> : null}
    </Text>
  );
}

type FileSlot = {
  tag: string;
  tagBg: string;
  tagFg: string;
  file: PickedFile | null;
  existingName?: string | null;
  pages: number | null;
  error?: string;
  onPick: () => void;
  onRemove: () => void;
};

const isWordFile = (file: PickedFile) => file.name.toLowerCase().endsWith('.docx') || file.mimeType === DOCX_MIME_TYPE;

function FileChip({ slot }: { slot: FileSlot }) {
  const name = slot.file?.name ?? slot.existingName;
  if (!name) return null;
  const metaParts = [slot.tag];
  if (slot.file?.size) metaParts.push(formatBytes(slot.file.size));
  if (slot.pages != null) metaParts.push(`${slot.pages} page${slot.pages === 1 ? '' : 's'}`);
  if (!slot.file && slot.existingName) metaParts.push('saved');
  return (
    <View style={styles.fileChip}>
      <View style={[styles.fileBadge, { backgroundColor: slot.tagBg }]}>
        <Text style={[styles.fileBadgeText, { color: slot.tagFg }]}>{slot.tag === 'Answer key' ? 'KEY' : 'PDF'}</Text>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.fileName} numberOfLines={1}>{name}</Text>
        <Text style={styles.fileMeta}>{metaParts.join(' · ')}</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${name}`} onPress={slot.onRemove} hitSlop={8}>
        <Ionicons name="close" size={16} color={colors.textMuted} />
      </Pressable>
    </View>
  );
}

export function PrintingRequestForm({
  existing,
  onSaved,
}: {
  existing?: PrintingRequest;
  onSaved: (request: PrintingRequest, intent: SubmitIntent) => void;
}) {
  const { width } = useWindowDimensions();
  const isWide = width >= WIDE_BREAKPOINT;
  const [form, setForm] = useState<FormState>(() => initialState(existing));
  const [questionnaire, setQuestionnaire] = useState<PickedFile | null>(null);
  const [answerKey, setAnswerKey] = useState<PickedFile | null>(null);
  const [questionnairePages, setQuestionnairePages] = useState<number | null>(null);
  const [answerKeyPages, setAnswerKeyPages] = useState<number | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<SubmitIntent | null>(null);
  const [estimate, setEstimate] = useState<CostBreakdown | null>(null);
  const [estimating, setEstimating] = useState(false);
  const [estimateError, setEstimateError] = useState<string | null>(null);

  const rates = useApiData(() => printRateService.list({ active: true, perPage: 100 }), [], { key: 'rates:active' });
  const activeRates = rates.data?.data ?? [];
  const paperSizes = useMemo(() => unique(activeRates.map((r) => r.paperSize)), [activeRates]);

  // Paper type and color mode are no longer asked in the form; silently use
  // the first rate configured for the chosen paper size (API still needs them).
  useEffect(() => {
    const rate = activeRates.find((r) => r.paperSize === form.paperSize);
    if (!rate) return;
    setForm((f) => (f.paperType === rate.paperType && f.printingMode === rate.printingMode
      ? f
      : { ...f, paperType: rate.paperType, printingMode: rate.printingMode }));
  }, [activeRates, form.paperSize]);

  // Subjects assigned to this faculty account, plus anything they already use.
  const { user } = useAuth();
  const exams = useApiData(() => examService.list(), [], { key: 'exams:list' });
  const requests = useApiData(() => printingRequestService.list({ page: 1 }), [], { key: 'requests:page1' });
  const examRows = useMemo(() => exams.data?.data ?? [], [exams.data]);
  const requestRows = useMemo(() => requests.data?.data ?? [], [requests.data]);

  const assignedClasses = user?.assigned_classes ?? [];
  const subjectOptions = useMemo(
    () => unique([...(user?.assigned_subjects ?? []), ...examRows.map((e) => e.subject), ...requestRows.map((r) => r.subject)]),
    [user?.assigned_subjects, examRows, requestRows],
  );
  const programOptions = useMemo(
    () => unique([...assignedClasses.map((c) => c.program), ...examRows.map((e) => e.program), ...requestRows.map((r) => r.program)]),
    [assignedClasses, examRows, requestRows],
  );
  const yearLevelOptions = useMemo(
    () => unique([...assignedClasses.map((c) => c.yearLevel), ...examRows.map((e) => e.yearLevel), ...requestRows.map((r) => r.yearLevel)]),
    [assignedClasses, examRows, requestRows],
  );
  const sectionOptions = useMemo(() => {
    if (!form.yearLevel) return [];
    return unique([
      ...assignedClasses.filter((c) => c.yearLevel === form.yearLevel).map((c) => c.section),
      ...examRows.filter((e) => e.yearLevel === form.yearLevel).map((e) => e.section),
      ...requestRows.filter((r) => r.yearLevel === form.yearLevel).map((r) => r.section),
    ]);
  }, [assignedClasses, examRows, requestRows, form.yearLevel]);

  const setOptions = useMemo(
    () => (form.examTitle && !SET_OPTIONS.some((o) => o.value === form.examTitle)
      ? [...SET_OPTIONS, { label: form.examTitle, value: form.examTitle }]
      : SET_OPTIONS),
    [form.examTitle],
  );

  const layoutOptions = useMemo(
    () => (form.layout && !LAYOUT_OPTIONS.some((o) => o.value === form.layout)
      ? [...LAYOUT_OPTIONS, { label: form.layout, value: form.layout }]
      : LAYOUT_OPTIONS),
    [form.layout],
  );

  const [removedExisting, setRemovedExisting] = useState<Record<'questionnaire' | 'answer_key', boolean>>({ questionnaire: false, answer_key: false });

  const existingFile = (type: 'questionnaire' | 'answer_key') =>
    removedExisting[type] ? undefined : existing?.files?.filter((f) => f.fileType === type).sort((a, b) => b.version - a.version)[0]?.originalName;

  const update = (key: keyof FormState) => (value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    setFieldErrors((fe) => (fe[key] ? { ...fe, [key]: '' } : fe));
  };

  const pages = Number(form.pages);
  const copies = Number(form.copies);
  const canEstimate =
    !!form.paperSize && !!form.paperType && !!form.printingMode && !!form.printingSides && pages >= 1 && copies >= 1;

  useEffect(() => {
    if (!canEstimate) {
      setEstimate(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setEstimating(true);
      setEstimateError(null);
      try {
        const result = await printingRequestService.estimateCost({
          paperSize: form.paperSize,
          paperType: form.paperType,
          printingMode: form.printingMode,
          printingSides: form.printingSides,
          pages,
          copies,
        });
        if (!cancelled) setEstimate(result);
      } catch (e) {
        if (!cancelled) {
          setEstimate(null);
          setEstimateError(errorMessage(e));
        }
      } finally {
        if (!cancelled) setEstimating(false);
      }
    }, 500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [canEstimate, form.paperSize, form.paperType, form.printingMode, form.printingSides, pages, copies]);

  useEffect(() => {
    setQuestionnairePages(null);
    if (!questionnaire) return;
    let alive = true;
    pdfPageCount(questionnaire).then((n) => alive && setQuestionnairePages(n));
    return () => {
      alive = false;
    };
  }, [questionnaire]);

  useEffect(() => {
    setAnswerKeyPages(null);
    if (!answerKey || isWordFile(answerKey)) return;
    let alive = true;
    pdfPageCount(answerKey).then((n) => alive && setAnswerKeyPages(n));
    return () => {
      alive = false;
    };
  }, [answerKey]);

  const pick = async (which: 'questionnaire' | 'answerKey') => {
    setFileError(null);
    try {
      const allowWord = which === 'answerKey';
      const picked = await pickPdf(allowWord);
      if (!picked) return;
      const isPdf = picked.mimeType.includes('pdf') || picked.name.toLowerCase().endsWith('.pdf');
      if (!isPdf && !(allowWord && isWordFile(picked))) {
        setFileError(allowWord ? 'The answer key must be a PDF or Word (.docx) file.' : 'Only PDF files are accepted.');
        return;
      }
      const sizeError = validateUploadSize(picked);
      if (sizeError) {
        setFileError(sizeError);
        return;
      }
      (which === 'questionnaire' ? setQuestionnaire : setAnswerKey)(picked);
    } catch (e) {
      setFileError(e instanceof Error ? e.message : 'Could not open the file picker.');
    }
  };

  const validate = (intent: SubmitIntent) => {
    const errors: Record<string, string> = {};
    const required: [keyof FormState, string][] = [
      ['examType', 'Examination period'],
      ['examTitle', 'Set'],
      ['subject', 'Subject'],
      ['program', 'Program'],
      ['yearLevel', 'Year level'],
      ['section', 'Section'],
      ['examDate', 'Exam date'],
      ['paperSize', 'Paper size'],
      ['printingSides', 'Printing mode'],
    ];
    required.forEach(([key, label]) => {
      if (!String(form[key] ?? '').trim()) errors[key] = `${label} is required.`;
    });
    if (form.examDate && !isValidDate(form.examDate)) errors.examDate = 'Use the format MM/DD/YYYY.';
    if (form.examDate && isValidDate(form.examDate)) {
      const picked = new Date(`${form.examDate}T00:00:00`);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      if (picked < today) errors.examDate = 'Exam date cannot be in the past.';
      else {
        const day = picked.getDay();
        if (day === 0 || day === 6) errors.examDate = 'Exam date cannot be a Saturday or Sunday.';
      }
    }
    if (!Number.isInteger(pages) || pages < 1) errors.pages = 'Number of pages must be at least 1.';
    if (!Number.isInteger(copies) || copies < 1) errors.copies = 'Number of copies must be at least 1.';
    if (intent === 'submit') {
      if (!questionnaire && !existingFile('questionnaire')) errors.questionnaire = 'Questionnaire PDF is required before submission.';
    }
    return errors;
  };

  // Show a banner error at the top of the form and scroll up so it is visible.
  const showTopError = (message: string) => {
    setError(message);
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      requestAnimationFrame(() => {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        document.querySelectorAll('div').forEach((el) => {
          const overflowY = getComputedStyle(el).overflowY;
          if (el.scrollTop > 0 && (overflowY === 'auto' || overflowY === 'scroll')) {
            el.scrollTo({ top: 0, behavior: 'smooth' });
          }
        });
      });
    }
  };

  const duplicateMessage = (): string | null => {
    if (!form.subject.trim() || !form.section.trim() || !form.examType) return null;
    const dup = requestRows.find((r) =>
      r.id !== existing?.id &&
      r.examType === form.examType &&
      r.subject.trim().toLowerCase() === form.subject.trim().toLowerCase() &&
      r.section.trim().toLowerCase() === form.section.trim().toLowerCase() &&
      r.status !== 'rejected');
    return dup
      ? `Duplicate request: a ${form.examType} request already exists for this subject and section (${dup.requestNumber ?? `#${dup.id}`}).`
      : null;
  };

  const save = async (intent: SubmitIntent) => {
    const errors = validate(intent);
    setFieldErrors(errors);
    setError(null);
    if (Object.keys(errors).length) {
      showTopError('Please correct the highlighted fields.');
      return;
    }
    const dup = duplicateMessage();
    if (dup) {
      showTopError(dup);
      return;
    }

    const input: PrintingRequestInput = {
      ...form,
      examTitle: form.examTitle.trim(),
      subject: form.subject.trim(),
      program: form.program.trim(),
      section: form.section.trim(),
      additionalInstructions: form.additionalInstructions?.trim(),
      pages,
      copies,
    };

    setSaving(intent);
    try {
      const files = { questionnaire, answerKey };
      let saved = existing
        ? await printingRequestService.update(existing.id, input, files, {
            removeQuestionnaire: removedExisting.questionnaire && !questionnaire,
            removeAnswerKey: removedExisting.answer_key && !answerKey,
          })
        : await printingRequestService.create(input, files);
      if (intent === 'submit') {
        await printingRequestService.submit(saved.id);
        saved = await printingRequestService.show(saved.id);
      }
      onSaved(saved, intent);
    } catch (e) {
      if (e instanceof ApiError && e.status === 422) setFieldErrors(e.fieldErrors());
      setError(errorMessage(e));
    } finally {
      setSaving(null);
    }
  };

  const fileSlots: FileSlot[] = [
    {
      tag: 'Questionnaire',
      tagBg: '#FDECEC',
      tagFg: colors.danger,
      file: questionnaire,
      existingName: existingFile('questionnaire'),
      pages: questionnairePages,
      error: fieldErrors.questionnaire,
      onPick: () => pick('questionnaire'),
      onRemove: () => (questionnaire ? setQuestionnaire(null) : setRemovedExisting((s) => ({ ...s, questionnaire: true }))),
    },
    {
      tag: 'Answer key',
      tagBg: colors.successLight,
      tagFg: colors.success,
      file: answerKey,
      existingName: existingFile('answer_key'),
      pages: answerKeyPages,
      error: fieldErrors.answer_key,
      onPick: () => pick('answerKey'),
      onRemove: () => (answerKey ? setAnswerKey(null) : setRemovedExisting((s) => ({ ...s, answer_key: true }))),
    },
  ];

  const printedSides = pages >= 1 && copies >= 1 ? pages * copies : 0;
  const sheetsPerCopy = form.printingSides === 'double_sided' ? Math.ceil(pages / 2) : pages;
  const sheetCount = pages >= 1 && copies >= 1 ? sheetsPerCopy * copies : 0;

  const modeShort = form.printingMode === 'Colored' ? 'Colored' : 'B&W';

  const costPanel = (
    <>
      <View style={styles.costCard}>
        <View style={styles.costHeader}>
          <Ionicons name="calculator-outline" size={16} color={colors.primary} />
          <Text style={styles.costHeaderTitle}>Estimated Printing Cost</Text>
        </View>
        <View style={styles.costBody}>
          {!canEstimate ? (
            <Text style={styles.costMuted}>Complete the printing specifications to see the estimate.</Text>
          ) : estimating && !estimate ? (
            <ActivityIndicator color={colors.primary} />
          ) : estimate ? (
            <>
              <Text style={styles.costTotal}>{formatCurrency(estimate.total)}</Text>
              <Text style={styles.costTotalSub}>Updates automatically as you edit</Text>
              <CostRow label={`Printed sides (${pages} × ${copies})`} value={formatNumber(printedSides)} />
              <CostRow label={`Sheets (${form.printingSides === 'double_sided' ? 'B2B' : 'S/S'})`} value={formatNumber(sheetCount)} />
              <CostRow
                label={`${estimate.pricingUnit === 'per_page' ? 'Side rate' : 'Sheet rate'} – ${estimate.rateName ?? modeShort}`}
                value={formatCurrency(estimate.ratePerUnit)}
              />
              <CostRow
                label={`Printing (${formatNumber(estimate.totalUnits)} × ${formatCurrency(estimate.ratePerUnit)})`}
                value={formatCurrency(estimate.total)}
                last
              />
            </>
          ) : estimateError ? (
            <Text style={[styles.costMuted, { color: colors.danger }]}>{estimateError}</Text>
          ) : (
            <Text style={styles.costMuted}>No rate is configured for this specification yet.</Text>
          )}
        </View>
        <View style={styles.costNote}>
          <Ionicons name="shield-checkmark-outline" size={14} color={colors.primaryDark} style={{ marginTop: 1 }} />
          <Text style={styles.costNoteText}>Rates are set by Admin. The server recomputes the cost on submit.</Text>
        </View>
      </View>

      <View style={styles.card}>
        <CardHeader icon="chatbox-ellipses-outline" title="Notes for Staff" />
        <TextInput
          multiline
          value={form.additionalInstructions}
          onChangeText={update('additionalInstructions')}
          placeholder="e.g. Staple top-left, 1 envelope per section"
          placeholderTextColor={colors.textMuted}
          style={[styles.inputLike, styles.notesInput]}
        />
        {fieldErrors.additionalInstructions ? <Text style={styles.error}>{fieldErrors.additionalInstructions}</Text> : null}
      </View>

      {questionnairePages != null ? (
        <View style={styles.mismatchBox}>
          <Ionicons name="warning-outline" size={15} color="#92600A" style={{ marginTop: 1 }} />
          <Text style={styles.mismatchText}>
            PDF page count ({questionnairePages}) must match &quot;No. of Pages&quot;.
          </Text>
        </View>
      ) : null}

      <View style={styles.actions}>
        <View style={{ flex: 1 }}>
          <Button
            label={saving === 'draft' ? 'Saving…' : 'Save Draft'}
            variant="secondary"
            onPress={() => save('draft')}
            disabled={!!saving}
          />
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={() => save('submit')}
          disabled={!!saving}
          style={({ pressed }) => [styles.submitButton, (pressed || !!saving) && { opacity: 0.75 }]}
        >
          {saving === 'submit' ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <View style={styles.submitInner}>
              <Ionicons name="paper-plane-outline" size={15} color="#fff" />
              <Text style={styles.submitText}>{existing?.status === 'revision_required' ? 'Resubmit' : 'Submit'}</Text>
            </View>
          )}
        </Pressable>
      </View>
    </>
  );

  return (
    <View style={isWide ? styles.twoCol : undefined}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <ErrorBanner message={error} />

        <View style={styles.card}>
          <CardHeader icon="reader-outline" title="Exam Details" />
          <FieldLabel required>Examination Period</FieldLabel>
          <ChoicePills options={EXAM_TYPES.filter((t) => t.value === 'Midterm' || t.value === 'Final')} value={form.examType} onChange={update('examType')} />
          {fieldErrors.examType ? <Text style={styles.error}>{fieldErrors.examType}</Text> : null}
          <View style={styles.gridRow}>
            <View style={styles.gridField}>
              {subjectOptions.length ? (
                <DropdownField label="Subject" required options={subjectOptions} value={form.subject} onChange={update('subject')} error={fieldErrors.subject} />
              ) : (
                <TextField label="Subject" required value={form.subject} onChangeText={update('subject')} placeholder="e.g. IT 301 – Data Structures" error={fieldErrors.subject} />
              )}
            </View>
            <View style={styles.gridField}>
              <DropdownField label="Set" required options={setOptions} value={form.examTitle} onChange={update('examTitle')} error={fieldErrors.examTitle} />
            </View>
          </View>
          <View style={styles.gridRow}>
            <View style={styles.gridField}>
              {programOptions.length ? (
                <DropdownField label="Program" required options={programOptions} value={form.program} onChange={update('program')} error={fieldErrors.program} />
              ) : (
                <TextField label="Program" required value={form.program} onChangeText={update('program')} placeholder="e.g. BSIT" error={fieldErrors.program} />
              )}
            </View>
            <View style={styles.gridField}>
              {yearLevelOptions.length ? (
                <DropdownField label="Year Level" required options={yearLevelOptions} value={form.yearLevel} onChange={(v) => { setForm((f) => ({ ...f, yearLevel: v, section: '' })); setFieldErrors((fe) => ({ ...fe, yearLevel: '', section: '' })); }} error={fieldErrors.yearLevel} />
              ) : (
                <TextField label="Year Level" required value={form.yearLevel} onChangeText={(v) => { setForm((f) => ({ ...f, yearLevel: v, section: '' })); setFieldErrors((fe) => ({ ...fe, yearLevel: '', section: '' })); }} placeholder="e.g. 3rd Year" error={fieldErrors.yearLevel} />
              )}
            </View>
            <View style={styles.gridField}>
              {sectionOptions.length ? (
                <DropdownField label="Section" required options={sectionOptions} value={form.section} onChange={update('section')} error={fieldErrors.section} />
              ) : (
                <TextField label="Section" required value={form.section} onChangeText={update('section')} placeholder="e.g. 3-A" error={fieldErrors.section} />
              )}
            </View>
            <View style={styles.gridField}>
              <DateField required value={form.examDate} onChange={update('examDate')} error={fieldErrors.examDate} />
            </View>
          </View>
          <Text style={styles.helperNote}>Only subjects and sections assigned to you by the Admin are listed.</Text>
        </View>

        <View style={styles.card}>
          <CardHeader icon="print-outline" title="Printing Specifications" />
          {rates.loading ? <ActivityIndicator color={colors.primary} /> : null}
          <ErrorBanner message={rates.error ? `Could not load printing rates: ${rates.error}` : null} onRetry={rates.reload} />

          <View style={styles.gridRow}>
            <View style={styles.gridField}>
              <TextField label="No. of Pages" required keyboardType="number-pad" value={form.pages} onChangeText={update('pages')} error={fieldErrors.pages} />
            </View>
            <View style={styles.gridField}>
              <TextField label="No. of Copies" required keyboardType="number-pad" value={form.copies} onChangeText={update('copies')} error={fieldErrors.copies} />
            </View>
            <View style={styles.gridField}>
              {paperSizes.length ? (
                <DropdownField label="Paper Size" required options={paperSizes} value={form.paperSize} onChange={update('paperSize')} error={fieldErrors.paperSize} />
              ) : (
                <View style={styles.field}>
                  <Text style={styles.label}>Paper Size <Text style={{ color: colors.danger }}>*</Text></Text>
                  <Text style={styles.muted}>No active printing rates yet. Ask the Admin to add printing rates.</Text>
                </View>
              )}
            </View>
          </View>

          <View style={styles.gridRow}>
            <View style={styles.gridField}>
              <FieldLabel required>Printing Mode</FieldLabel>
              <ChoicePills options={SIDES_OPTIONS} value={form.printingSides} onChange={update('printingSides')} />
              {fieldErrors.printingSides ? <Text style={styles.error}>{fieldErrors.printingSides}</Text> : null}
            </View>
            <View style={styles.gridField}>
              <FieldLabel required>Layout</FieldLabel>
              <ChoicePills options={layoutOptions} value={form.layout} onChange={update('layout')} />
              {fieldErrors.layout ? <Text style={styles.error}>{fieldErrors.layout}</Text> : null}
            </View>
          </View>
        </View>

        <View style={styles.card}>
          <CardHeader icon="cloud-upload-outline" title="Upload Files" right="PDF · key: PDF or Word · max 20 MB" />
          <View style={styles.uploadRow}>
            {fileSlots.map((slot) => (
              <View key={slot.tag} style={{ minWidth: 220, flexGrow: 1, flexBasis: 220 }}>
                <FileChip slot={slot} />
                {slot.error ? <Text style={styles.error}>{slot.error}</Text> : null}
              </View>
            ))}
            <Pressable
              accessibilityRole="button"
              onPress={() => pick(!questionnaire && !existingFile('questionnaire') ? 'questionnaire' : 'answerKey')}
              style={styles.dropzone}
            >
              <Ionicons name="attach-outline" size={18} color={colors.textMuted} />
              <Text style={styles.dropzoneText}>
                Drop more PDFs or <Text style={{ color: colors.primary, fontWeight: '700' }}>browse</Text>
              </Text>
            </Pressable>
          </View>
          {fileError ? <Text style={styles.error}>{fileError}</Text> : null}
          <Text style={styles.muted}>Documents are stored privately and only visible to authorized Business Center personnel.</Text>
        </View>
      </View>

      {isWide ? <View style={styles.costColumn}>{costPanel}</View> : <View>{costPanel}</View>}
    </View>
  );
}

function CostRow({ label, value, last }: { label: string; value: string; last?: boolean }) {
  return (
    <View style={[styles.costRow, !last && styles.costRowBorder]}>
      <Text style={styles.costRowLabel} numberOfLines={2}>{label}</Text>
      <Text style={styles.costRowValue}>{value}</Text>
    </View>
  );
}

function formatNumber(value: number): string {
  return value.toLocaleString('en-PH');
}

const styles = StyleSheet.create({
  twoCol: { flexDirection: 'row', gap: spacing.lg, alignItems: 'flex-start' },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    marginBottom: spacing.md,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.md },
  cardHeaderIcon: {
    width: 28,
    height: 28,
    borderRadius: radius.sm,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardHeaderTitle: { fontSize: 15, fontWeight: '700', color: colors.text, flex: 1 },
  cardHeaderRight: { fontSize: 11, color: colors.textMuted },
  gridRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  gridField: { flex: 1, minWidth: 150 },
  field: { marginBottom: spacing.md },
  label: { marginBottom: spacing.xs, color: colors.text, fontWeight: '600', fontSize: 13 },
  fieldLabel: { fontSize: 13, fontWeight: '600', color: colors.text, marginBottom: spacing.xs, marginTop: spacing.xs },
  helperNote: { fontSize: 11, color: colors.textMuted, fontStyle: 'italic', marginTop: spacing.xs },
  hint: { color: colors.textMuted, marginTop: spacing.xs, fontSize: 12 },
  muted: { color: colors.textMuted, fontSize: 12 },
  error: { color: colors.danger, fontSize: 12, marginTop: 4, marginBottom: spacing.sm },
  inputLike: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.surface,
  },
  dateInput: { flex: 1, paddingVertical: spacing.sm + 2, color: colors.text, fontSize: 15, outlineStyle: 'none' } as object,
  notesInput: { minHeight: 74, paddingVertical: spacing.sm, textAlignVertical: 'top', color: colors.text, fontSize: 14 },

  uploadRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.sm },
  fileChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    padding: spacing.sm,
    backgroundColor: colors.surface,
  },
  fileBadge: { width: 34, height: 34, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  fileBadgeText: { fontSize: 9, fontWeight: '800' },
  fileName: { fontWeight: '600', color: colors.text, fontSize: 12 },
  fileMeta: { color: colors.textMuted, fontSize: 11, marginTop: 1 },
  dropzone: {
    flexGrow: 1,
    flexBasis: 200,
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#B9C4CE',
    borderRadius: radius.sm,
    backgroundColor: '#FAFCFB',
    paddingHorizontal: spacing.md,
  },
  dropzoneText: { color: colors.textMuted, fontSize: 12 },

  costColumn: { width: 340, flexShrink: 0 },
  costCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: '#BFDCC9',
    marginBottom: spacing.md,
    overflow: 'hidden',
  },
  costHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  costHeaderTitle: { fontSize: 14, fontWeight: '700', color: colors.text },
  costBody: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  costMuted: { color: colors.textMuted, fontSize: 13, paddingVertical: spacing.sm },
  costTotal: { fontSize: 30, fontWeight: '800', color: colors.primaryDark },
  costTotalSub: { fontSize: 11, color: colors.textMuted, marginBottom: spacing.sm },
  costRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8, gap: 10 },
  costRowBorder: { borderBottomWidth: 1, borderBottomColor: colors.border },
  costRowLabel: { color: colors.textMuted, fontSize: 12, flex: 1 },
  costRowValue: { fontWeight: '700', color: colors.text, fontSize: 13 },
  costNote: {
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'flex-start',
    backgroundColor: colors.primaryLight,
    marginHorizontal: spacing.md,
    marginBottom: spacing.md,
    borderRadius: radius.sm,
    padding: spacing.sm + 2,
  },
  costNoteText: { flex: 1, fontSize: 11, color: colors.primaryDark, lineHeight: 16 },
  mismatchBox: {
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'flex-start',
    backgroundColor: colors.warningLight,
    borderWidth: 1,
    borderColor: '#F0D9A0',
    borderRadius: radius.sm,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  mismatchText: { flex: 1, fontSize: 12, color: '#92600A', lineHeight: 17 },
  actions: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.xl },
  submitButton: {
    flex: 1,
    minHeight: 34,
    borderRadius: radius.sm,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  submitInner: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  submitText: { color: '#fff', fontWeight: '700', fontSize: 13 },
});
