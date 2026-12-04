import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { router, useLocalSearchParams, type Href } from 'expo-router';

import { DataTable } from '@/components/DataTable';
import { useDialog } from '@/components/Dialog';
import { RoleGuard } from '@/components/RoleGuard';
import { DropdownField, EmptyState, ErrorBanner, Loading, Screen, SuccessBanner, Title } from '@/components/ui';
import { useApiData } from '@/hooks/useApiData';
import { ApiError, errorMessage } from '@/services/api';
import { examService } from '@/services/examService';
import type { Student } from '@/services/types';
import { colors, radius, spacing } from '@/theme';
import { formatDate } from '@/utils/format';

const CLASS_LIST_MIME_TYPES = [
  'text/csv',
  'text/comma-separated-values',
  'text/plain',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
];
// Browsers filter the file dialog by extension; native pickers only understand MIME types.
const CLASS_LIST_TYPES = Platform.OS === 'web' ? ['.csv', '.xlsx', '.docx', ...CLASS_LIST_MIME_TYPES] : CLASS_LIST_MIME_TYPES;

function Stat({ label, value, tone }: { label: string; value: number; tone: 'primary' | 'success' | 'warning' }) {
  const fg = { primary: colors.text, success: colors.success, warning: colors.warning }[tone];
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={[styles.statValue, { color: fg }]}>{value}</Text>
    </View>
  );
}

function ScanChip({ scanned }: { scanned: boolean }) {
  const palette = scanned ? { bg: colors.successLight, fg: colors.success } : { bg: colors.warningLight, fg: colors.warning };
  return (
    <View style={[styles.scanChip, { backgroundColor: palette.bg }]}>
      <Text style={[styles.scanChipText, { color: palette.fg }]}>{scanned ? 'Scanned' : 'Not Scanned'}</Text>
    </View>
  );
}

function Field({ label, value, onChangeText, placeholder, error }: { label: string; value: string; onChangeText: (v: string) => void; placeholder: string; error?: string }) {
  return (
    <View style={{ flex: 1, minWidth: 200 }}>
      <Text style={styles.fieldLabel}>
        {label} <Text style={{ color: colors.danger }}>*</Text>
      </Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        style={[styles.pillInput, error ? { borderColor: colors.danger } : null]}
      />
      {error ? <Text style={styles.fieldError}>{error}</Text> : null}
    </View>
  );
}

function PillButton({ label, icon, onPress, loading, dark }: { label: string; icon: keyof typeof Ionicons.glyphMap; onPress: () => void; loading?: boolean; dark?: boolean }) {
  const fg = dark ? '#fff' : colors.primaryDark;
  return (
    <Pressable accessibilityRole="button" disabled={loading} onPress={onPress} style={({ pressed }) => [styles.pillBtn, dark ? styles.pillBtnDark : styles.pillBtnOutline, pressed && { opacity: 0.85 }]}>
      {loading ? <ActivityIndicator size="small" color={fg} /> : <Ionicons name={icon} size={15} color={fg} />}
      <Text style={[styles.pillBtnText, { color: fg }]}>{label}</Text>
    </Pressable>
  );
}

const PAGE_SIZES = [10, 20, 50].map((n) => ({ value: String(n), label: String(n) }));

/** Page numbers to show, with null for a gap: 1 … 4 5 6 … 12 */
function PagerButton({ label, active, disabled, onPress }: { label: string; active?: boolean; disabled?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled || active}
      onPress={onPress}
      style={({ pressed }) => [styles.pageBtn, active && styles.pageBtnActive, disabled && { opacity: 0.45 }, pressed && { opacity: 0.8 }]}
    >
      <Text style={[styles.pageBtnText, active && { color: '#fff' }]}>{label}</Text>
    </Pressable>
  );
}

function StudentPager({ page, lastPage, perPage, total, count, loading, onChange }: { page: number; lastPage: number; perPage: number; total: number; count: number; loading: boolean; onChange: (page: number) => void }) {
  const from = total === 0 ? 0 : (page - 1) * perPage + 1;
  return (
    <View style={styles.pager}>
      <Text style={styles.pagerText}>
        Showing {from}–{from + count - 1} of {total} students
      </Text>
      {lastPage > 1 ? (
        <View style={styles.pagerButtons}>
          <PagerButton label="‹ Previous" disabled={page <= 1 || loading} onPress={() => onChange(page - 1)} />
          <PagerButton label="Next ›" disabled={page >= lastPage || loading} onPress={() => onChange(page + 1)} />
        </View>
      ) : null}
    </View>
  );
}

function StudentManagement() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { confirm } = useDialog();
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(10);
  const [search, setSearch] = useState('');
  const [applied, setApplied] = useState('');
  const exam = useApiData(() => examService.show(id), [id], { key: `exam:${id}` });
  const { data, loading, error, reload } = useApiData(() => examService.listStudents(id, { page, perPage, search: applied || undefined }), [id, page, perPage, applied], { key: `exam:${id}:students:${page}:${perPage}:${applied}` });

  // After removing the last student on a page, step back to a page that exists.
  useEffect(() => {
    if (data && page > 1 && page > data.meta.last_page) setPage(data.meta.last_page);
  }, [data, page]);
  const [studentNumber, setStudentNumber] = useState('');
  const [name, setName] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [actionError, setActionError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // Live search: filter as the user types (short debounce).
  useEffect(() => {
    const t = setTimeout(() => {
      setPage(1);
      setApplied(search.trim());
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const e = exam.data;
  const registered = e?.studentCount ?? 0;
  const scanned = e?.paperCount ?? 0;
  const notScanned = Math.max(0, registered - scanned);
  const refreshAll = () => Promise.all([reload(), exam.reload()]);

  const add = async () => {
    const errors: Record<string, string> = {};
    if (!studentNumber.trim()) errors.studentNumber = 'Student ID is required.';
    if (!name.trim()) errors.name = 'Student name is required.';
    setFieldErrors(errors);
    setActionError(null);
    setSuccess(null);
    if (Object.keys(errors).length) return;
    setBusy('add');
    try {
      await examService.addStudent(id, { studentNumber: studentNumber.trim(), name: name.trim() });
      setStudentNumber('');
      setName('');
      setSuccess('Student added.');
      await refreshAll();
    } catch (err) {
      if (err instanceof ApiError && err.status === 422) setFieldErrors(err.fieldErrors());
      setActionError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const importCsv = async () => {
    setActionError(null);
    setSuccess(null);
    const result = await DocumentPicker.getDocumentAsync({ type: CLASS_LIST_TYPES, copyToCacheDirectory: true });
    if (result.canceled || !result.assets?.length) return;
    const asset = result.assets[0];
    setBusy('import');
    try {
      const response = (await examService.importStudents(id, { uri: asset.uri, name: asset.name, mimeType: asset.mimeType ?? 'application/octet-stream', size: asset.size, file: asset.file })) as { message?: string };
      setSuccess(response?.message ?? 'Students imported.');
      await refreshAll();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const remove = async (student: Student) => {
    if (!(await confirm({ title: `Remove ${student.name}?`, message: 'Students with uploaded papers cannot be removed.', confirmLabel: 'Remove', destructive: true }))) return;
    setBusy(student.id);
    try {
      await examService.removeStudent(id, student.id);
      await refreshAll();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Screen refreshing={loading} onRefresh={() => void refreshAll()}>
      <Title subtitle="Manage students registered for this examination" onBack={() => (router.canGoBack() ? router.back() : router.navigate('/exams' as Href))}>Exam Students</Title>
      <SuccessBanner message={success} />
      <ErrorBanner message={actionError ?? exam.error} onRetry={exam.error ? exam.reload : undefined} />

      <View style={styles.panel}>
        {/* Exam info */}
        {e ? (
          <View style={{ paddingHorizontal: spacing.xs }}>
            <Text style={styles.examName}>{e.subject}</Text>
            <Text style={styles.examMeta}>
              {e.examType} · {e.program} {e.section} · {formatDate(e.examDate)}
            </Text>
          </View>
        ) : (
          <Loading />
        )}

        {/* Stats */}
        <View style={styles.stats}>
          <Stat label="Registered" value={registered} tone="primary" />
          <Stat label="Scanned" value={scanned} tone="success" />
          <Stat label="Not Scanned" value={notScanned} tone="warning" />
        </View>

        {/* Registration */}
        <View style={styles.box}>
          <View style={styles.boxHeader}>
            <Text style={styles.boxTitle}>Student Registration</Text>
            <View style={styles.tag}>
              <Text style={styles.tagText}>Manual / Import</Text>
            </View>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md }}>
            <Field label="Student ID" value={studentNumber} onChangeText={setStudentNumber} placeholder="MBC2024-00001" error={fieldErrors.studentNumber} />
            <Field label="Full Name" value={name} onChangeText={setName} placeholder="Dela Cruz, Juan" error={fieldErrors.name} />
          </View>
          <View style={styles.actions}>
            <PillButton label="Add Student" icon="person-add-outline" dark loading={busy === 'add'} onPress={() => void add()} />
            <PillButton label="Import Class List" icon="cloud-upload-outline" loading={busy === 'import'} onPress={() => void importCsv()} />
          </View>
          <Text style={styles.hint}>CSV, Excel (.xlsx) or Word (.docx) · columns: Student ID, Name (or First / Last Name)</Text>
        </View>

        {/* Student list */}
        <View style={styles.listHeader}>
          <Text style={styles.boxTitle}>Student List</Text>
          <View style={styles.tag}>
            <Text style={styles.tagText}>{data?.meta.total ?? 0} students</Text>
          </View>
        </View>
        <View style={styles.toolbar}>
          <View style={styles.searchWrap}>
            <Ionicons name="search-outline" size={16} color={colors.textMuted} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Search by Student ID or Name..."
              placeholderTextColor={colors.textMuted}
              returnKeyType="search"
              onSubmitEditing={() => { setPage(1); setApplied(search.trim()); }}
              style={styles.searchInput}
            />
            {search ? (
              <Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => setSearch('')} hitSlop={8}>
                <Ionicons name="close-circle" size={16} color={colors.textMuted} />
              </Pressable>
            ) : null}
          </View>
          <View style={styles.perPage}>
            <Text style={styles.perPageLabel}>Rows per page:</Text>
            <DropdownField
              compact
              options={PAGE_SIZES}
              value={String(perPage)}
              onChange={(v) => {
                setPage(1);
                setPerPage(Number(v));
              }}
            />
          </View>
        </View>
        <ErrorBanner message={error} onRetry={reload} />
        {loading && !data ? (
          <Loading />
        ) : data && data.data.length === 0 ? (
          <EmptyState
            title={applied ? 'No matching students' : 'No students yet'}
            message={applied ? `Nothing matches “${applied}”.` : 'Add students individually or import a class list.'}
          />
        ) : data ? (
          <>
            <DataTable<Student>
              rows={data.data}
              keyOf={(s) => s.id}
              scrollable={false}
              columns={[
                { key: 'sid', title: 'Student ID', flex: 1, render: (s) => s.studentNumber },
                { key: 'name', title: 'Student Name', flex: 1, render: (s) => s.name },
                { key: 'status', title: 'Status', flex: 1, render: (s) => <ScanChip scanned={!!s.paperId} /> },
                {
                  key: 'actions',
                  title: 'Action',
                  width: 84,
                  render: (s) => (
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      {s.paperId ? (
                        <Pressable accessibilityRole="button" accessibilityLabel={`View paper of ${s.name}`} onPress={() => router.navigate(`/papers/${s.paperId}` as Href)} style={styles.iconBtn}>
                          <Ionicons name="eye-outline" size={16} color={colors.primaryDark} />
                        </Pressable>
                      ) : (
                        <>
                          <Pressable accessibilityRole="button" accessibilityLabel={`Scan paper of ${s.name}`} onPress={() => router.navigate({ pathname: '/exams/[id]/scan', params: { id, studentId: s.id } })} style={styles.iconBtn}>
                            <Ionicons name="scan-outline" size={16} color={colors.primaryDark} />
                          </Pressable>
                          <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${s.name}`} disabled={busy === s.id} onPress={() => void remove(s)} style={styles.iconBtn}>
                            {busy === s.id ? <ActivityIndicator size="small" color={colors.danger} /> : <Ionicons name="trash-outline" size={16} color={colors.danger} />}
                          </Pressable>
                        </>
                      )}
                    </View>
                  ),
                },
              ]}
            />
            <StudentPager page={data.meta.current_page} lastPage={data.meta.last_page} perPage={perPage} total={data.meta.total} count={data.data.length} loading={loading} onChange={setPage} />
          </>
        ) : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  panel: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.lg,
    gap: spacing.md,
  },
  examName: { fontWeight: '800', fontSize: 15, color: colors.text },
  examMeta: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  stats: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
  stat: {
    flex: 1,
    minWidth: 120,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  statLabel: { fontSize: 11, color: colors.textMuted },
  statValue: { fontSize: 22, fontWeight: '800', color: colors.text, marginTop: 2 },
  box: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
  },
  boxHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.xs },
  boxTitle: { fontSize: 15, fontWeight: '800', color: colors.text },
  tag: { backgroundColor: colors.primaryLight, borderRadius: 999, paddingHorizontal: spacing.sm, paddingVertical: 3 },
  tagText: { fontSize: 11, fontWeight: '700', color: colors.primaryDark },
  fieldLabel: { fontSize: 13, fontWeight: '600', color: colors.text, marginBottom: 6 },
  fieldError: { color: colors.danger, fontSize: 12, marginTop: 4 },
  pillInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 999,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    fontSize: 14,
    color: colors.text,
    backgroundColor: colors.surface,
  },
  actions: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap', marginTop: spacing.xs },
  pillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 999,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
  },
  pillBtnDark: { backgroundColor: colors.primary },
  pillBtnOutline: { borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.surface },
  pillBtnText: { fontSize: 13, fontWeight: '700' },
  hint: { color: colors.textMuted, fontSize: 11 },
  listHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.xs },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  perPage: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  perPageLabel: { fontSize: 13, color: colors.textMuted },
  pager: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  pagerText: { fontSize: 13, color: colors.textMuted },
  pagerButtons: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  pageBtn: {
    minWidth: 32,
    height: 32,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  pageBtnActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  pageBtnText: { fontSize: 13, fontWeight: '600', color: colors.text },
  searchWrap: {
    flex: 1,
    minWidth: 220,
    maxWidth: 620,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 999,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.surface,
  },
  searchInput: { flex: 1, paddingVertical: 8, fontSize: 14, color: colors.text },
  scanChip: { borderRadius: 999, paddingHorizontal: spacing.sm, paddingVertical: 3, alignSelf: 'flex-start' },
  scanChipText: { fontSize: 11, fontWeight: '700' },
  iconBtn: {
    width: 28,
    height: 28,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
});

export default function StudentsScreen() {
  return (
    <RoleGuard roles={['faculty']}>
      <StudentManagement />
    </RoleGuard>
  );
}
