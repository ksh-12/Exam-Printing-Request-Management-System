import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { router, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';

import { RoleGuard } from '@/components/RoleGuard';
import { ChoicePills, DateField, DropdownField, ErrorBanner, Screen, TextField, Title, type Option } from '@/components/ui';
import { EXAM_TYPES, YEAR_LEVELS } from '@/constants/options';
import { useAuth } from '@/context/AuthContext';
import { useApiData } from '@/hooks/useApiData';
import { ApiError, errorMessage } from '@/services/api';
import { examService, type ExaminationInput, type ParsedAnswerKey } from '@/services/examService';
import { printingRequestService } from '@/services/printingRequestService';
import type { AnswerKeyItem, ExamSectionType } from '@/services/types';
import { colors, radius, spacing, WIDE_BREAKPOINT } from '@/theme';
import { isValidDate } from '@/utils/format';

const ANSWER_KEY_MIME_TYPES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/msword',
  'application/vnd.ms-excel',
  'text/csv',
  'text/comma-separated-values',
  'text/plain',
];

// Browsers filter the file dialog by extension; native pickers only understand MIME types.
const ANSWER_KEY_TYPES =
  Platform.OS === 'web' ? ['.pdf', '.docx', '.xlsx', '.csv', '.txt', ...ANSWER_KEY_MIME_TYPES] : ANSWER_KEY_MIME_TYPES;

const SECTION_TYPES: { type: ExamSectionType; label: string; objective: boolean }[] = [
  { type: 'multiple_choice', label: 'Multiple Choice', objective: true },
  { type: 'true_false', label: 'True or False', objective: true },
  { type: 'matching', label: 'Matching Type', objective: true },
  { type: 'identification', label: 'Identification', objective: false },
  { type: 'enumeration', label: 'Enumeration', objective: false },
];

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];

type SectionDraft = { key: string; type: ExamSectionType; items: string; points: string };
type SectionForm = { index: number | null; type: ExamSectionType; items: string; points: string };

const sectionMeta = (type: ExamSectionType) => SECTION_TYPES.find((s) => s.type === type)!;
const partTitle = (index: number, type: ExamSectionType) => `Part ${ROMAN[index] ?? index + 1} – ${sectionMeta(type).label}`;

let nextKey = 1;


function FieldLabel({ children, required }: { children: string; required?: boolean }) {
  return (
    <Text style={styles.label}>
      {children}
      {required ? <Text style={{ color: colors.danger }}> *</Text> : null}
    </Text>
  );
}

function CardHeader({ icon, title, right }: { icon: keyof typeof Ionicons.glyphMap; title: string; right?: React.ReactNode }) {
  return (
    <View style={styles.cardHeader}>
      <Ionicons name={icon} size={16} color={colors.primary} />
      <Text style={styles.cardHeaderTitle}>{title}</Text>
      {right}
    </View>
  );
}


function CheckingRecordCreate() {
  const { width } = useWindowDimensions();
  const isWide = width >= WIDE_BREAKPOINT;
  const { user } = useAuth();

  const [subject, setSubject] = useState('');
  const [classValue, setClassValue] = useState('');
  const [manualProgram, setManualProgram] = useState('');
  const [manualYear, setManualYear] = useState('');
  const [manualSection, setManualSection] = useState('');
  const [examType, setExamType] = useState('Midterm');
  const [requestId, setRequestId] = useState('');
  const [examDate, setExamDate] = useState('');
  const [passingPct, setPassingPct] = useState('');
  const [sections, setSections] = useState<SectionDraft[]>([]);
  const [selected, setSelected] = useState(0);
  const [sectionForm, setSectionForm] = useState<SectionForm | null>(null);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [textAnswers, setTextAnswers] = useState<Record<number, string>>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [saving, setSaving] = useState<'draft' | 'key' | null>(null);
  const [importing, setImporting] = useState(false);

  const linkable = useApiData(
    () => printingRequestService.list({ status: 'submitted,under_review,recommended_for_approval,approved,queued,printing,completed,released', perPage: 100 }),
    [],
    { key: 'requests:linkable' },
  );
  const requests = useApiData(() => printingRequestService.list({ page: 1 }), [], { key: 'requests:page1' });
  const exams = useApiData(() => examService.list(), [], { key: 'exams:list' });

  const subjectOptions = useMemo<Option[]>(() => {
    const assigned = user?.assigned_subjects ?? [];
    return [...new Set([...assigned, ...(exams.data?.data ?? []).map((e) => e.subject), ...(requests.data?.data ?? []).map((r) => r.subject)])]
      .filter((s): s is string => !!s)
      .sort()
      .map((s) => ({ label: s, value: s }));
  }, [user?.assigned_subjects, exams.data, requests.data]);

  const classOptions = useMemo<Option[]>(() => {
    const raw = [
      ...(user?.assigned_classes ?? []).map((c) => `${c.program}|${c.yearLevel}|${c.section}|`),
      ...(exams.data?.data ?? []),
      ...(requests.data?.data ?? []),
    ].map((r) => (typeof r === 'string' ? r : `${r.program}|${r.yearLevel}|${r.section}|`));
    return [...new Set(raw)]
      .filter((v) => v.replace(/\|/g, '').trim())
      .map((v) => {
        const [program, , section] = v.split('|');
        return { label: `${program} ${section}`, value: v };
      });
  }, [user?.assigned_classes, exams.data, requests.data]);

  // With no prior exams/requests there are no class options — fall back to
  // manual program / year / section entry instead.
  const manualClass = classOptions.length === 0;

  const effectiveClassValue = manualClass ? `${manualProgram}|${manualYear}|${manualSection}|` : classValue;
  const [program, yearLevel, section, roster] = effectiveClassValue.split('|');

  // Only requests for the chosen subject (and class / period once picked) can be linked.
  const matchingRequests = useMemo(
    () =>
      (linkable.data?.data ?? []).filter(
        (r) =>
          !!subject &&
          r.subject === subject &&
          (!section || r.section === section) &&
          (!examType || r.examType === examType),
      ),
    [linkable.data, subject, section, examType],
  );

  const requestOptions = useMemo<Option[]>(
    () => [
      { label: 'None', value: '' },
      ...matchingRequests.map((r) => ({
        label: `${r.requestNumber ?? `#${r.id}`} · ${r.examTitle || 'No set'} · ${r.examType} · ${r.program} ${r.section}`,
        value: r.id,
      })),
    ],
    [matchingRequests],
  );

  // Drop a stale link when the subject / class / period no longer matches it.
  useEffect(() => {
    if (requestId && !matchingRequests.some((r) => r.id === requestId)) setRequestId('');
  }, [requestId, matchingRequests]);

  // Resolved sections with computed question ranges.
  const resolved = useMemo(() => {
    let next = 1;
    return sections.map((s, i) => {
      const items = Math.min(Math.max(parseInt(s.items, 10) || 0, 0), 100);
      const points = Number(s.points) || 0;
      const meta = { title: partTitle(i, s.type), type: s.type, items, points, from: next, to: next + items - 1 };
      next += items;
      return meta;
    });
  }, [sections]);

  const count = resolved.reduce((sum, s) => sum + s.items, 0);
  const totalPoints = resolved.reduce((sum, s) => sum + s.items * s.points, 0);
  const pct = Number(passingPct) || 0;
  const passingScore = Math.ceil((totalPoints * Math.min(Math.max(pct, 0), 100)) / 100);
  const active = resolved[Math.min(selected, resolved.length - 1)];

  const setCount = useMemo(() => {
    let set = 0;
    for (const s of resolved) {
      const map = sectionMeta(s.type).objective ? answers : textAnswers;
      for (let n = s.from; n <= s.to; n += 1) if (map[n]?.trim()) set += 1;
    }
    return set;
  }, [resolved, answers, textAnswers]);

  const unsetRanges = useMemo(() => {
    if (!active) return '';
    const map = sectionMeta(active.type).objective ? answers : textAnswers;
    const missing: number[] = [];
    for (let n = active.from; n <= active.to; n += 1) if (!map[n]?.trim()) missing.push(n);
    if (!missing.length) return '';
    const ranges: string[] = [];
    let start = missing[0];
    let prev = start;
    for (let i = 1; i <= missing.length; i += 1) {
      if (missing[i] !== prev + 1) {
        ranges.push(start === prev ? `${start}` : `${start}–${prev}`);
        start = missing[i];
      }
      prev = missing[i];
    }
    return ranges.join(', ');
  }, [active, answers, textAnswers]);

  const linkRequest = (id: string) => {
    setRequestId(id);
    const request = linkable.data?.data.find((r) => r.id === id);
    if (!request) return;
    setSubject(request.subject);
    setExamType(EXAM_TYPES.some((t) => t.value === request.examType) ? request.examType : 'Midterm');
    setClassValue(`${request.program}|${request.yearLevel}|${request.section}|`);
    setManualProgram(request.program);
    setManualYear(request.yearLevel);
    setManualSection(request.section);
    if (request.examDate) setExamDate(request.examDate);
  };

  const toggleAnswer = (n: number, letter: string) =>
    setAnswers((current) => {
      const next = { ...current };
      if (next[n] === letter) delete next[n];
      else next[n] = letter;
      return next;
    });

  const saveSectionForm = () => {
    if (!sectionForm) return;
    const items = parseInt(sectionForm.items, 10);
    const points = Number(sectionForm.points);
    if (!Number.isInteger(items) || items < 1 || items > 100) {
      setFieldErrors((e) => ({ ...e, sectionItems: 'Enter a whole number from 1 to 100.' }));
      return;
    }
    if (!(points > 0) || points > 100) {
      setFieldErrors((e) => ({ ...e, sectionItems: 'Points must be between 0 and 100.' }));
      return;
    }
    setFieldErrors((e) => ({ ...e, sectionItems: '' }));
    const draft: SectionDraft = { key: sectionForm.index !== null ? sections[sectionForm.index].key : `s${nextKey++}-${Math.random().toString(36).slice(2, 8)}`, type: sectionForm.type, items: String(items), points: String(points) };
    if (sectionForm.index !== null) {
      setSections((current) => current.map((s, i) => (i === sectionForm.index ? draft : s)));
    } else {
      setSections((current) => [...current, draft]);
      setSelected(sections.length);
    }
    setSectionForm(null);
  };

  const removeSection = (index: number) => {
    setOpenMenu(null);
    setSections((current) => current.filter((_, i) => i !== index));
    setSelected((current) => Math.max(0, current >= index ? current - 1 : current));
  };

  /** Apply a parsed key: the file's sections (when found) replace the setup, then every answer is placed by question number. */
  const applyParsedKey = (parsed: ParsedAnswerKey) => {
    const objective = new Set<ExamSectionType>(['multiple_choice', 'true_false', 'matching']);
    let typeOf: (n: number) => ExamSectionType | undefined;

    if (parsed.sections.length) {
      setSections(
        parsed.sections.map((s) => ({
          key: `s${nextKey++}-${Math.random().toString(36).slice(2, 8)}`,
          type: s.type,
          items: String(s.items),
          points: String(s.points),
        })),
      );
      setSelected(0);
      typeOf = (n) => parsed.sections.find((s) => n >= s.from && n <= s.to)?.type;
    } else {
      typeOf = (n) => resolved.find((s) => n >= s.from && n <= s.to)?.type;
    }

    const nextAnswers: Record<number, string> = {};
    const nextText: Record<number, string> = {};
    let placed = 0;
    for (const item of parsed.items) {
      const type = typeOf(item.questionNumber);
      if (!type) continue;
      if (objective.has(type)) {
        if (!sectionLetters(type).includes(item.answer)) continue;
        nextAnswers[item.questionNumber] = item.answer;
      } else {
        nextText[item.questionNumber] = item.answer;
      }
      placed += 1;
    }
    setAnswers((current) => (parsed.sections.length ? nextAnswers : { ...current, ...nextAnswers }));
    setTextAnswers((current) => (parsed.sections.length ? nextText : { ...current, ...nextText }));
    if (parsed.passingPercentage != null && !passingPct.trim()) setPassingPct(String(parsed.passingPercentage));

    const skipped = parsed.items.length - placed;
    setInfo(
      `Imported ${placed} answer(s) from ${parsed.fileName}` +
        (parsed.sections.length ? ` · ${parsed.sections.length} exam section(s) set up from the key` : '') +
        (skipped ? ` · ${skipped} item(s) skipped (no matching section)` : '') +
        '.',
    );
  };

  const importKey = async () => {
    setInfo(null);
    setError(null);
    setImporting(true);
    try {
      // Prefer the answer key attached to the linked printing request.
      if (requestId) {
        try {
          applyParsedKey(await examService.parseAnswerKey({ examPrintingRequestId: requestId }));
          return;
        } catch (e) {
          if (!(e instanceof ApiError && e.status === 422)) throw e;
          // No key attached to that request — fall through to picking a file.
        }
      }
      const result = await DocumentPicker.getDocumentAsync({
        type: ANSWER_KEY_TYPES,
        copyToCacheDirectory: true,
      });
      if (result.canceled || !result.assets?.length) return;
      const asset = result.assets[0];
      applyParsedKey(
        await examService.parseAnswerKey({
          file: { uri: asset.uri, name: asset.name, mimeType: asset.mimeType ?? 'application/octet-stream', size: asset.size, file: asset.file },
        }),
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setImporting(false);
    }
  };

  const scanKeySheet = () =>
    setInfo('Auto-reading a scanned key sheet is not available yet — import a text key or tap the bubbles to set answers.');

  const validateSetup = () => {
    const errors: Record<string, string> = {};
    if (!subject.trim()) errors.subject = 'Subject is required.';
    if (!program || !yearLevel || !section) errors.class = 'Class / section is required.';
    if (!examType) errors.examType = 'Examination period is required.';
    if (!examDate) errors.examDate = 'Exam date is required.';
    else if (!isValidDate(examDate)) errors.examDate = 'Use the format MM/DD/YYYY.';
    if (!sections.length || count < 1) errors.sections = 'Add at least one exam section with items.';
    setFieldErrors(errors);
    return !Object.keys(errors).length;
  };

  const createExam = async (): Promise<string | null> => {
    const input: ExaminationInput = {
      title: linkable.data?.data.find((r) => r.id === requestId)?.examTitle || `${examType} Examination`,
      subject: subject.trim(),
      examType,
      program,
      yearLevel,
      section,
      examDate,
      questionCount: count,
      choices: ['A', 'B', 'C', 'D'],
      sections: resolved.map((s) => ({ title: s.title, type: s.type, items: s.items, points: s.points })),
      defaultPoints: resolved[0]?.points || 1,
      examPrintingRequestId: requestId || undefined,
      passingScore: pct > 0 ? passingScore : undefined,
      answerFormat: 'letters',
    };
    const created = await examService.create(input);
    return created.id;
  };

  const save = async (intent: 'draft' | 'key') => {
    setError(null);
    setInfo(null);
    if (!validateSetup()) {
      setError('Please correct the highlighted fields.');
      return;
    }
    if (intent === 'key' && setCount < count) {
      setError(`Set an answer for every item (${count - setCount} missing across all sections).`);
      return;
    }
    setSaving(intent);
    try {
      const id = await createExam();
      if (!id) return;
      if (intent === 'key') {
        const items: AnswerKeyItem[] = resolved.flatMap((s) =>
          Array.from({ length: s.items }, (_, i) => {
            const n = s.from + i;
            const raw = sectionMeta(s.type).objective ? answers[n] : (textAnswers[n] ?? '').trim();
            const stored = s.type === 'true_false' ? ({ T: 'A', F: 'B' } as Record<string, string>)[raw] ?? raw : raw;
            return { questionNumber: n, correctAnswer: stored, points: s.points };
          }),
        );
        await examService.saveAnswerKey(id, items);
      }
      router.replace(`/exams/${id}` as Href);
    } catch (e) {
      if (e instanceof ApiError && e.status === 422) setFieldErrors(e.fieldErrors());
      setError(errorMessage(e));
    } finally {
      setSaving(null);
    }
  };

  /** Bubble letters shown per section type; True/False stores A=T, B=F. */
  function sectionLetters(type: ExamSectionType): string[] {
    if (type === 'true_false') return ['T', 'F'];
    if (type === 'matching') return ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];
    return ['A', 'B', 'C', 'D'];
  }

  const itemRow = (n: number) => {
    if (!active) return null;
    if (!sectionMeta(active.type).objective) {
      return (
        <View key={n} style={styles.itemRow}>
          <Text style={styles.itemNumber}>{n}</Text>
          <TextInput
            accessibilityLabel={`Answer for item ${n}`}
            value={textAnswers[n] ?? ''}
            onChangeText={(v) => setTextAnswers((current) => ({ ...current, [n]: v }))}
            placeholder={active.type === 'enumeration' ? 'answers separated by ;' : 'correct answer'}
            placeholderTextColor={colors.textMuted}
            style={styles.textAnswerInput}
          />
        </View>
      );
    }
    const letters = sectionLetters(active.type);
    return (
      <View key={n} style={styles.itemRow}>
        <Text style={styles.itemNumber}>{n}</Text>
        <View style={styles.bubbles}>
          {letters.map((letter) => {
            const isActive = answers[n] === letter;
            return (
              <Pressable
                key={letter}
                accessibilityRole="button"
                accessibilityLabel={`Item ${n} answer ${letter}`}
                onPress={() => toggleAnswer(n, letter)}
                style={[styles.bubble, isActive && styles.bubbleActive]}
              >
                <Text style={[styles.bubbleText, isActive && styles.bubbleTextActive]}>{letter}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    );
  };

  const keyPanel = (
    <View style={styles.card}>
      <CardHeader
        icon="key-outline"
        title="Official Answer Key"
        right={
          <View style={styles.keyActions}>
            <Text style={styles.setCount}>{setCount} of {count} set</Text>
            <Pressable accessibilityRole="button" disabled={importing} onPress={() => void importKey()} style={[styles.headerBtn, importing && { opacity: 0.6 }]}>
              {importing ? <ActivityIndicator size="small" color={colors.text} /> : <Ionicons name="download-outline" size={13} color={colors.text} />}
              <Text style={styles.headerBtnText}>Import from request key</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={scanKeySheet} style={styles.headerBtn}>
              <Ionicons name="scan-outline" size={13} color={colors.text} />
              <Text style={styles.headerBtnText}>Scan key sheet</Text>
            </Pressable>
          </View>
        }
      />
      {active ? (
        <>
          <View style={styles.partHeader}>
            <Text style={styles.partTitle}>{active.title}</Text>
            <Text style={styles.partSubtitle}>
              Questions {active.from}–{active.to} · {active.points} point{active.points === 1 ? '' : 's'} each
            </Text>
          </View>
          {info ? <Text style={styles.infoText}>{info}</Text> : null}

          <ScrollView style={styles.keyScroll} nestedScrollEnabled showsVerticalScrollIndicator>
            <View style={styles.keyGrid}>
              {(() => {
                const half = Math.ceil(active.items / 2);
                const ranges: [number, number][] = [[active.from, active.from + half - 1], [active.from + half, active.to]];
                return ranges.map(([from, to], ci) =>
                  to >= from ? (
                    <View key={ci} style={styles.keyColumn}>
                      {Array.from({ length: to - from + 1 }, (_, i) => itemRow(from + i))}
                    </View>
                  ) : null,
                );
              })()}
            </View>
          </ScrollView>

          <View style={styles.hintBox}>
            <Ionicons name="information-circle-outline" size={14} color={colors.primaryDark} style={{ marginTop: 1 }} />
            <Text style={styles.hintText}>
              Objective sections are checked automatically. Identification and Enumeration answers require faculty review when needed.
            </Text>
          </View>
          {unsetRanges ? (
            <View style={styles.missingBox}>
              <Ionicons name="warning-outline" size={14} color="#92600A" style={{ marginTop: 1 }} />
              <Text style={styles.missingText}>Items {unsetRanges} have no answer yet.</Text>
            </View>
          ) : null}
        </>
      ) : (
        <Text style={styles.infoText}>Add an exam section to start building the answer key.</Text>
      )}

      <View style={styles.actions}>
        <Pressable accessibilityRole="button" onPress={() => save('draft')} disabled={!!saving} style={[styles.outlineBtn, !!saving && { opacity: 0.6 }]}>
          {saving === 'draft' ? <ActivityIndicator size="small" color={colors.text} /> : <Text style={styles.outlineBtnText}>Save Draft</Text>}
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => save('key')} disabled={!!saving} style={[styles.primaryBtn, !!saving && { opacity: 0.7 }]}>
          {saving === 'key' ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : (
            <>
              <Ionicons name="checkmark" size={15} color="#fff" />
              <Text style={styles.primaryBtnText}>Save Answer Key</Text>
            </>
          )}
        </Pressable>
      </View>
    </View>
  );

  const setupPanel = (
    <>
      <View style={styles.card}>
        <CardHeader icon="list-outline" title="Record Setup" />

        {subjectOptions.length ? (
          <DropdownField label="Subject" required options={subjectOptions} value={subject} onChange={setSubject} error={fieldErrors.subject} />
        ) : (
          <TextField label="Subject" required value={subject} onChangeText={setSubject} placeholder="e.g. IT 301 – Data Structures" error={fieldErrors.subject} />
        )}
        {manualClass ? (
          <View style={styles.rowFields}>
            <View style={styles.rowField}>
              <TextField label="Program" required value={manualProgram} onChangeText={setManualProgram} placeholder="e.g. BSIT" error={fieldErrors.class} />
            </View>
            <View style={styles.rowField}>
              <DropdownField label="Year Level" required options={YEAR_LEVELS} value={manualYear} onChange={setManualYear} />
            </View>
            <View style={styles.rowField}>
              <TextField label="Section" required value={manualSection} onChangeText={setManualSection} placeholder="e.g. 3-A" />
            </View>
          </View>
        ) : (
          <DropdownField
            label="Class / Section"
            required
            options={classOptions}
            value={classValue}
            onChange={setClassValue}
            displayValue={classOptions.find((o) => o.value === classValue)?.label}
            error={fieldErrors.class}
          />
        )}

        <FieldLabel required>Examination</FieldLabel>
        <ChoicePills options={EXAM_TYPES.filter((t) => t.value === 'Midterm' || t.value === 'Final')} value={examType} onChange={setExamType} />
        {fieldErrors.examType ? <Text style={styles.error}>{fieldErrors.examType}</Text> : null}

        <DateField required value={examDate} onChange={setExamDate} error={fieldErrors.examDate} />

        <DropdownField label="Link to Printing Request (Optional)" options={requestOptions} value={requestId} onChange={linkRequest} />
        <Text style={styles.linkHint}>
          {!subject
            ? 'Select a subject first to see its printing requests.'
            : matchingRequests.length
              ? `${matchingRequests.length} printing request(s) for this subject${section ? ` · ${section}` : ''} · ${examType}.`
              : 'No printing requests found for this subject, class and examination.'}
        </Text>

        <View style={styles.rowFields}>
          <View style={styles.rowField}>
            <TextField label="Passing Percentage" required value={passingPct} onChangeText={setPassingPct} keyboardType="decimal-pad" placeholder="60%" />
          </View>
          <View style={styles.rowField}>
            <FieldLabel>Computed Passing Score</FieldLabel>
            <View style={styles.computedBox}>
              <Text style={styles.computedText}>{passingScore} / {totalPoints} points</Text>
            </View>
          </View>
        </View>

        <View style={styles.infoBox}>
          <Ionicons name="information-circle-outline" size={15} color={colors.primaryDark} style={{ marginTop: 1 }} />
          <Text style={styles.infoBoxText}>
            Total questions: {count}{'\n'}
            Total possible score: {totalPoints} points{'\n'}
            {sections.length} exam section{sections.length === 1 ? '' : 's'} configured{roster ? ` · Roster: ${roster} students` : ''}
          </Text>
        </View>
      </View>

      <View style={styles.card}>
        <CardHeader
          icon="layers-outline"
          title="Exam Sections"
          right={
            <Pressable accessibilityRole="button" style={styles.addSectionBtn} onPress={() => setSectionForm({ index: null, type: 'multiple_choice', items: '10', points: '1' })}>
              <Ionicons name="add" size={14} color={colors.primaryDark} />
              <Text style={styles.addSectionText}>Add Exam Section</Text>
            </Pressable>
          }
        />
        {fieldErrors.sections ? <Text style={styles.error}>{fieldErrors.sections}</Text> : null}

        {resolved.length === 0 ? (
          <Text style={styles.infoText}>No exam sections yet — tap + Add Exam Section to add the first part.</Text>
        ) : null}

        {resolved.map((s, i) => (
          <View key={sections[i].key}>
            <View style={[styles.sectionRow, i === selected && styles.sectionRowActive]}>
              <Pressable accessibilityRole="button" onPress={() => setSelected(i)} style={styles.sectionRowMain}>
                <View style={[styles.radio, i === selected && styles.radioActive]}>{i === selected ? <View style={styles.radioDot} /> : null}</View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.sectionName} numberOfLines={1}>{s.title}</Text>
                  <Text style={styles.sectionRange}>Questions {s.from}–{s.to}</Text>
                </View>
              </Pressable>
              <Text style={styles.sectionMeta}>{s.items} items</Text>
              <Text style={styles.sectionMeta}>{s.points} pt{s.points === 1 ? '' : 's'}/item</Text>
              <Pressable accessibilityRole="button" accessibilityLabel={`Options for ${s.title}`} onPress={() => setOpenMenu(openMenu === sections[i].key ? null : sections[i].key)} hitSlop={8} style={styles.kebab}>
                <Ionicons name="ellipsis-vertical" size={14} color={colors.textMuted} />
              </Pressable>
            </View>
            {openMenu === sections[i].key ? (
              <View style={styles.menu}>
                <Pressable accessibilityRole="button" style={styles.menuItem} onPress={() => { setOpenMenu(null); setSectionForm({ index: i, type: s.type, items: String(s.items), points: String(s.points) }); }}>
                  <Ionicons name="create-outline" size={13} color={colors.text} />
                  <Text style={styles.menuItemText}>Edit section</Text>
                </Pressable>
                <Pressable accessibilityRole="button" style={styles.menuItem} onPress={() => removeSection(i)}>
                  <Ionicons name="trash-outline" size={13} color={colors.danger} />
                  <Text style={[styles.menuItemText, { color: colors.danger }]}>Remove section</Text>
                </Pressable>
              </View>
            ) : null}
          </View>
        ))}

        {sectionForm ? (
          <View style={styles.sectionForm}>
            <Text style={styles.sectionFormTitle}>{sectionForm.index !== null ? 'Edit Section' : 'New Section'}</Text>
            <FieldLabel required>Section Type</FieldLabel>
            <View style={styles.pillRow}>
              {SECTION_TYPES.map((t) => {
                const isActive = sectionForm.type === t.type;
                return (
                  <Pressable key={t.type} accessibilityRole="button" onPress={() => setSectionForm({ ...sectionForm, type: t.type })} style={[styles.pill, isActive && styles.pillActive]}>
                    {isActive ? <Ionicons name="checkmark" size={12} color={colors.primary} style={{ marginRight: 4 }} /> : null}
                    <Text style={[styles.pillText, isActive && styles.pillTextActive]}>{t.label}</Text>
                  </Pressable>
                );
              })}
            </View>
            <View style={styles.rowFields}>
              <View style={styles.rowField}>
                <TextField label="No. of Items" required keyboardType="number-pad" value={sectionForm.items} onChangeText={(v) => setSectionForm({ ...sectionForm, items: v })} error={fieldErrors.sectionItems} />
              </View>
              <View style={styles.rowField}>
                <TextField label="Pts / Item" required keyboardType="decimal-pad" value={sectionForm.points} onChangeText={(v) => setSectionForm({ ...sectionForm, points: v })} />
              </View>
            </View>
            <View style={styles.actions}>
              <Pressable accessibilityRole="button" onPress={() => setSectionForm(null)} style={styles.outlineBtn}>
                <Text style={styles.outlineBtnText}>Cancel</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={saveSectionForm} style={[styles.primaryBtn, { minWidth: 110 }]}>
                <Text style={styles.primaryBtnText}>{sectionForm.index !== null ? 'Update' : 'Add'}</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </View>
    </>
  );

  return (
    <Screen>
      <Title subtitle="Exam Checker / Setup & Answer Key">New Checking Record</Title>
      <ErrorBanner message={error} />
      <ErrorBanner message={linkable.error} onRetry={linkable.reload} />
      <View style={isWide ? styles.twoCol : undefined}>
        <View style={isWide ? styles.setupCol : undefined}>{setupPanel}</View>
        <View style={{ flex: 1, minWidth: 0 }}>{keyPanel}</View>
      </View>
    </Screen>
  );
}

export default function ExaminationSetupScreen() {
  return (
    <RoleGuard roles={['faculty']}>
      <CheckingRecordCreate />
    </RoleGuard>
  );
}

const styles = StyleSheet.create({
  linkHint: { fontSize: 11, color: colors.textMuted, marginTop: -6, marginBottom: spacing.sm },
  twoCol: { flexDirection: 'row', gap: spacing.lg, alignItems: 'flex-start' },
  setupCol: { width: 380, flexShrink: 0 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    marginBottom: spacing.md,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.md, flexWrap: 'wrap' },
  cardHeaderTitle: { fontSize: 15, fontWeight: '700', color: colors.text, flex: 1 },
  label: { marginBottom: spacing.xs, color: colors.text, fontWeight: '600', fontSize: 13 },
  error: { color: colors.danger, fontSize: 12, marginTop: 4, marginBottom: spacing.sm },
  rowFields: { flexDirection: 'row', gap: spacing.md },
  rowField: { flex: 1 },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: spacing.sm },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 999,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    marginRight: spacing.sm,
    marginBottom: spacing.xs,
    backgroundColor: colors.surface,
  },
  pillActive: { borderColor: colors.primary, backgroundColor: colors.primaryLight },
  pillText: { fontSize: 13, color: colors.text },
  pillTextActive: { color: colors.primaryDark, fontWeight: '700' },
  infoBox: {
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'flex-start',
    backgroundColor: colors.primaryLight,
    borderRadius: radius.sm,
    padding: spacing.md,
    marginTop: spacing.xs,
  },
  infoBoxText: { flex: 1, fontSize: 12, color: colors.primaryDark, lineHeight: 17 },
  computedBox: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    backgroundColor: colors.primaryLight,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    marginBottom: spacing.sm,
  },
  computedText: { fontSize: 14, fontWeight: '700', color: colors.primaryDark },

  addSectionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderColor: colors.primary,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 5,
    backgroundColor: colors.primaryLight,
  },
  addSectionText: { fontSize: 12, fontWeight: '700', color: colors.primaryDark },
  sectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    marginBottom: spacing.xs,
    backgroundColor: colors.surface,
  },
  sectionRowActive: { borderColor: colors.primary, backgroundColor: colors.primaryLight },
  sectionRowMain: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flex: 1, minWidth: 0 },
  radio: { width: 16, height: 16, borderRadius: 8, borderWidth: 1.5, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  radioActive: { borderColor: colors.primary },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary },
  sectionName: { fontSize: 13, fontWeight: '600', color: colors.text },
  sectionRange: { fontSize: 11, color: colors.textMuted },
  sectionMeta: { fontSize: 11, color: colors.textMuted, fontWeight: '600' },
  kebab: { padding: 2 },
  menu: {
    marginTop: -2,
    marginBottom: spacing.xs,
    marginLeft: spacing.xl,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  menuItemText: { fontSize: 13, color: colors.text, fontWeight: '500' },
  sectionForm: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    backgroundColor: '#F8FAF9',
    padding: spacing.md,
    marginTop: spacing.xs,
  },
  sectionFormTitle: { fontSize: 13, fontWeight: '700', color: colors.text, marginBottom: spacing.sm },

  keyActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' },
  setCount: { fontSize: 12, color: colors.textMuted, fontWeight: '600', marginRight: 2 },
  headerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 6,
    backgroundColor: colors.surface,
  },
  headerBtnText: { fontSize: 12, fontWeight: '600', color: colors.text },
  infoText: { fontSize: 12, color: colors.info, marginTop: spacing.sm },
  partHeader: { marginBottom: spacing.sm },
  partTitle: { fontSize: 15, fontWeight: '700', color: colors.primaryDark },
  partSubtitle: { fontSize: 12, color: colors.textMuted, marginTop: 1 },
  keyScroll: { maxHeight: 460, marginTop: spacing.sm },
  keyGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.lg },
  keyColumn: { flexGrow: 1, flexBasis: 300 },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 5 },
  itemNumber: { width: 24, fontSize: 13, fontWeight: '700', color: colors.text },
  bubbles: { flexDirection: 'row', gap: 6, flex: 1 },
  bubble: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#C7D0D8',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  bubbleActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  bubbleText: { fontSize: 11, fontWeight: '600', color: colors.textMuted },
  bubbleTextActive: { color: '#fff' },
  textAnswerInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    fontSize: 13,
    color: colors.text,
    backgroundColor: colors.surface,
    outlineStyle: 'none',
  } as object,
  hintBox: {
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'flex-start',
    backgroundColor: colors.primaryLight,
    borderRadius: radius.sm,
    padding: spacing.md,
    marginTop: spacing.md,
  },
  hintText: { flex: 1, fontSize: 12, color: colors.primaryDark, lineHeight: 17 },
  missingBox: {
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'flex-start',
    backgroundColor: colors.warningLight,
    borderWidth: 1,
    borderColor: '#F0D9A0',
    borderRadius: radius.sm,
    padding: spacing.md,
    marginTop: spacing.sm,
  },
  missingText: { flex: 1, fontSize: 12, color: '#92600A', lineHeight: 17 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm, marginTop: spacing.lg },
  outlineBtn: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: 9,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 110,
  },
  outlineBtnText: { fontSize: 14, fontWeight: '600', color: colors.text },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.primary,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: 9,
    minWidth: 150,
  },
  primaryBtnText: { fontSize: 14, fontWeight: '700', color: '#fff' },
});
