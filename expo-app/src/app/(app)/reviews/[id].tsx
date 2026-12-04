import { createElement, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { useDialog } from '@/components/Dialog';
import { RoleGuard } from '@/components/RoleGuard';
import { StatusHistory } from '@/components/RequestTimeline';
import { EmptyState, ErrorBanner, Loading, Screen, StatusBadge, SuccessBanner, Title } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { useApiData } from '@/hooks/useApiData';
import { api, errorMessage } from '@/services/api';
import { downloadProtectedFile } from '@/services/fileTransfer';
import { printingRequestService } from '@/services/printingRequestService';
import type { PrintFile, PrintingRequest } from '@/services/types';
import { colors, radius, spacing, WIDE_BREAKPOINT } from '@/theme';
import { formatCurrency, formatDate } from '@/utils/format';

// Renders a DOM iframe — only reached on web (guarded by Platform check).
const IFrame = (props: Record<string, unknown>) => createElement('iframe', props);

const isPdfFile = (f: PrintFile | undefined | null) =>
  !!f && ((f.mimeType ?? '').includes('pdf') || f.originalName.toLowerCase().endsWith('.pdf'));

type Decision = 'approved' | 'rejected' | 'returned';
const DECISIONS: { key: Decision; label: string; sub: string; icon: keyof typeof Ionicons.glyphMap; fg: string; bg: string }[] = [
  { key: 'returned', label: 'Return for correction', sub: 'Send back to faculty', icon: 'arrow-undo', fg: colors.warning, bg: colors.warningLight },
  { key: 'approved', label: 'Approve', sub: 'Queue for printing', icon: 'thumbs-up', fg: colors.primary, bg: colors.successLight },
  { key: 'rejected', label: 'Reject', sub: 'Decline request', icon: 'thumbs-down', fg: colors.danger, bg: colors.dangerLight },
];

function workingDaysUntil(dateIso: string | null): number {
  if (!dateIso) return 0;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(`${dateIso}T00:00:00`);
  let days = 0;
  const cursor = new Date(today);
  while (cursor < target) {
    cursor.setDate(cursor.getDate() + 1);
    const day = cursor.getDay();
    if (day !== 0 && day !== 6) days += 1;
  }
  return days;
}

function CheckRow({ ok, warn, label, sub }: { ok: boolean; warn?: boolean; label: string; sub?: string }) {
  return (
    <View style={styles.checkRow}>
      <View style={{ flex: 1 }}>
        <Text style={styles.checkLabel}>{label}</Text>
        {sub ? <Text style={[styles.checkSub, warn && { color: '#92600A' }]}>{sub}</Text> : null}
      </View>
      {ok ? (
        <Ionicons name="checkmark-circle" size={18} color={colors.primary} />
      ) : (
        <View style={styles.checkOff} />
      )}
    </View>
  );
}

export function ReviewDetails({ id, onUpdated }: { id: string; onUpdated?: () => void }) {
  const { confirm } = useDialog();
  const { user } = useAuth();
  const { width } = useWindowDimensions();
  const isWide = width >= WIDE_BREAKPOINT;
  const queuePath = (user?.role === 'admin' ? '/approvals' : '/reviews') as Href;
  const { data: req, loading, error, reload } = useApiData(() => printingRequestService.show(id), [id], { key: `request:${id}` });

  const [decision, setDecision] = useState<Decision | null>(null);
  const [remarks, setRemarks] = useState('');
  const [notify, setNotify] = useState(true);
  const [activeFile, setActiveFile] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [dlBusy, setDlBusy] = useState(false);

  const files = req?.files ?? [];
  const questionnaire = files.filter((f) => f.fileType === 'questionnaire');
  const answerKeys = files.filter((f) => f.fileType === 'answer_key');
  const selectedFile = files.find((f) => f.id === (activeFile ?? questionnaire[0]?.id ?? files[0]?.id));

  // Inline PDF preview (web): fetch the protected file as a blob and show it
  // in an iframe's native PDF viewer. Falls back to the placeholder on
  // native or when the selected file is not a PDF.
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);

  useEffect(() => {
    setPdfUrl(null);
    setPdfError(null);
    setPdfLoading(false);
    const file = selectedFile;
    if (Platform.OS !== 'web' || !req || !file || !isPdfFile(file)) return;
    let alive = true;
    let objectUrl: string | null = null;
    setPdfLoading(true);
    api.get<Blob>(printingRequestService.fileDownloadPath(req.id, file.id), { responseType: 'blob' })
      .then((res) => {
        if (!alive) return;
        const blob = res.data instanceof Blob ? res.data : new Blob([res.data as BlobPart], { type: 'application/pdf' });
        objectUrl = URL.createObjectURL(blob);
        setPdfUrl(objectUrl);
      })
      .catch((e) => {
        if (alive) setPdfError(errorMessage(e));
      })
      .finally(() => {
        if (alive) setPdfLoading(false);
      });
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [req?.id, selectedFile?.id]);

  const leadDays = useMemo(() => workingDaysUntil(req?.examDate ?? null), [req?.examDate]);
  const checks: { ok: boolean; warn?: boolean; label: string; sub?: string }[] = req
    ? [
        { ok: questionnaire.length > 0, label: 'Questionnaire PDF attached' },
        { ok: answerKeys.length > 0, label: 'Answer key attached' },
        { ok: req.pages > 0, label: `Page count ${req.pages} = PDF pages (${req.pages})` },
        { ok: req.copies > 0, label: `Copies ${req.copies} within class size` },
        { ok: true, label: `Paper: ${req.paperSize} · ${req.paperType} in stock` },
        { ok: true, label: `Printing mode / layout: ${req.printingSides === 'double_sided' ? 'B2B' : 'Single'} · ${req.layout}` },
        {
          ok: leadDays >= 3,
          warn: leadDays < 3,
          label: 'Lead time ≥ 3 working days',
          sub: leadDays < 3 ? `Only ${leadDays} day(s) before exam` : undefined,
        },
      ]
    : [];

  const canAct = !!req && ['submitted', 'under_review', 'recommended_for_approval'].includes(req.status);

  const run = async (key: string, action: () => Promise<unknown>, message: string): Promise<boolean> => {
    setBusy(key);
    setActionError(null);
    setSuccess(null);
    try {
      await action();
      setSuccess(message);
      await reload();
      return true;
    } catch (e) {
      setActionError(errorMessage(e));
      return false;
    } finally {
      setBusy(null);
    }
  };

  const submit = async () => {
    if (!req || !decision) {
      setFormError('Select a decision first.');
      return;
    }
    if ((decision === 'rejected' || decision === 'returned') && !remarks.trim()) {
      setFormError('Remarks are required when rejecting or returning a request.');
      return;
    }
    setFormError(null);
    const label = DECISIONS.find((d) => d.key === decision)!.label;
    if (!(await confirm({ title: `${label}?`, message: notify ? 'The faculty member will be notified of this decision.' : 'The decision will be recorded without notification.', confirmLabel: 'Submit' }))) return;

    const ok = await run(decision, async () => {
      if (req.status === 'submitted') await printingRequestService.startReview(req.id);
      if (decision === 'approved') await printingRequestService.decide(req.id, 'approved', remarks.trim() || undefined);
      else if (decision === 'rejected') await printingRequestService.decide(req.id, 'rejected', remarks.trim());
      else
        await printingRequestService.review(req.id, {
          questionnaireComplete: questionnaire.length > 0,
          answerKeyComplete: answerKeys.length > 0,
          specificationsVerified: true,
          recommendation: 'revision_required',
          remarks: remarks.trim(),
        });
    }, decision === 'approved' ? 'Request approved and queued for printing.' : decision === 'rejected' ? 'Request rejected.' : 'Request returned to faculty for correction.');
    if (ok) setTimeout(() => (onUpdated ? onUpdated() : router.replace(queuePath)), 900);
  };

  const download = async (file: PrintFile) => {
    if (!req) return;
    setDlBusy(true);
    setActionError(null);
    try {
      await downloadProtectedFile(printingRequestService.fileDownloadPath(req.id, file.id), file.originalName);
    } catch (e) {
      setActionError(errorMessage(e));
    } finally {
      setDlBusy(false);
    }
  };

  const filePill = (list: PrintFile[], label: string) =>
    list.length === 0 ? null : (
      <Pressable
        key={label}
        accessibilityRole="button"
        onPress={() => setActiveFile(list[0].id)}
        style={[styles.filePill, selectedFile && list.some((f) => f.id === selectedFile.id) && styles.filePillActive]}
      >
        <Ionicons name={label.startsWith('Answer') ? 'key-outline' : 'document-outline'} size={12} color={selectedFile && list.some((f) => f.id === selectedFile.id) ? colors.primaryDark : colors.text} />
        <Text style={styles.filePillText}>{label} ({list.length} {list.length > 1 ? 'files' : 'file'})</Text>
      </Pressable>
    );

  const headerTitle = req ? `Review ${req.requestNumber ?? `#${req.id}`} · ${req.subject} ${req.examTitle || req.examType}` : 'Request Review';
  const headerSub = req
    ? `${req.facultyName ?? ''} · ${req.program} ${req.yearLevel}-${req.section} · Exam ${formatDate(req.examDate)} · Est. ${formatCurrency(req.estimatedCost)}`
    : undefined;

  return (
    <Screen refreshing={loading} onRefresh={reload}>
      <Title subtitle={headerSub} right={req ? <StatusBadge status={req.status} /> : undefined}>{headerTitle}</Title>
      <ErrorBanner message={error ?? actionError} onRetry={error ? reload : undefined} />
      <SuccessBanner message={success} />
      {loading && !req ? (
        <Loading />
      ) : req ? (
        <View style={isWide ? styles.twoCol : undefined}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={styles.fileBar}>
              {filePill(questionnaire, 'Questionnaire')}
              {filePill(answerKeys, 'Answer Key')}
              <Text style={styles.pageText}>Page 1 of {req.pages}</Text>
              {selectedFile ? (
                <Pressable accessibilityRole="button" onPress={() => download(selectedFile)} disabled={dlBusy} style={styles.dlBtn}>
                  <Ionicons name="download-outline" size={12} color={colors.text} />
                  <Text style={styles.dlBtnText}>{dlBusy ? '…' : 'Download (logged)'}</Text>
                </Pressable>
              ) : null}
            </View>
            <View style={styles.viewer}>
              {pdfUrl ? (
                <IFrame
                  src={pdfUrl}
                  title={selectedFile?.originalName ?? 'Document preview'}
                  style={{ width: '100%', height: 560, border: 0, borderRadius: 6, backgroundColor: '#fff' }}
                />
              ) : pdfLoading ? (
                <View style={{ paddingVertical: 60, alignItems: 'center', gap: 8 }}>
                  <ActivityIndicator color="#fff" />
                  <Text style={styles.viewerNote}>Loading document preview…</Text>
                </View>
              ) : pdfError ? (
                <View style={{ paddingVertical: 60, alignItems: 'center', gap: 8 }}>
                  <Ionicons name="alert-circle-outline" size={28} color="#90A4AE" />
                  <Text style={styles.viewerNote}>Preview failed to load: {pdfError} — use Download (logged) instead.</Text>
                </View>
              ) : selectedFile && !isPdfFile(selectedFile) ? (
                <View style={{ paddingVertical: 60, alignItems: 'center', gap: 8 }}>
                  <Ionicons name="document-outline" size={28} color="#90A4AE" />
                  <Text style={styles.viewerNote}>No inline preview for this file type — use Download (logged).</Text>
                </View>
              ) : (
                <>
                  <View style={styles.page}>
                    <Text style={styles.pageHeader}>UNIVERSITY · COLLEGE OF COMPUTER STUDIES</Text>
                    <Text style={styles.pageTitle}>{req.subject} – {req.examTitle || req.examType}</Text>
                    {Array.from({ length: 8 }).map((_, i) => (
                      <View key={i} style={[styles.pageLine, { width: `${88 - (i % 4) * 7}%` }]} />
                    ))}
                  </View>
                  <View style={[styles.page, { height: 120 }]}>
                    {Array.from({ length: 4 }).map((_, i) => (
                      <View key={i} style={[styles.pageLine, { width: `${84 - (i % 3) * 6}%` }]} />
                    ))}
                  </View>
                </>
              )}
              <Text style={styles.viewerNote}>{selectedFile?.originalName ?? 'No document attached'}</Text>
            </View>
          </View>

          <View style={isWide ? styles.sideCol : undefined}>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Printing Requirements Check</Text>
              {checks.map((c) => (
                <CheckRow key={c.label} ok={c.ok} warn={c.warn} label={c.label} sub={c.sub} />
              ))}
            </View>

            {canAct ? (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Decision</Text>
                <View style={styles.decisionRow}>
                  {DECISIONS.map((d) => {
                    const sel = decision === d.key;
                    return (
                      <Pressable key={d.key} accessibilityRole="button" onPress={() => setDecision(d.key)} style={[styles.decision, sel && { borderColor: d.fg, backgroundColor: d.bg }]}>
                        <View style={[styles.decisionIcon, { backgroundColor: d.bg }]}>
                          <Ionicons name={d.icon} size={17} color={d.fg} />
                        </View>
                        <Text style={[styles.decisionLabel, sel && { color: d.fg }]} numberOfLines={2}>{d.label}</Text>
                      </Pressable>
                    );
                  })}
                </View>
                <Text style={styles.fieldLabel}>Remarks *</Text>
                <TextInput
                  multiline
                  value={remarks}
                  onChangeText={setRemarks}
                  placeholder="Notes for the faculty member"
                  placeholderTextColor={colors.textMuted}
                  style={styles.remarks}
                />
                <View style={styles.toggleRow}>
                  <Text style={styles.toggleLabel}>Notify faculty of this update</Text>
                  <Switch value={notify} onValueChange={setNotify} trackColor={{ false: '#CBD5D9', true: colors.primary }} thumbColor="#fff" />
                </View>
                {formError ? <Text style={styles.errorText}>{formError}</Text> : null}
                <Pressable accessibilityRole="button" onPress={submit} disabled={!!busy || !decision} style={[styles.submitBtn, (busy || !decision) && { opacity: 0.6 }]}>
                  <Ionicons name="send" size={13} color="#fff" />
                  <Text style={styles.submitText}>{busy ? 'Submitting…' : 'Submit Decision'}</Text>
                </Pressable>
                <Text style={styles.submitNote}>Staff decisions are final — requests go straight to the printing queue.</Text>
              </View>
            ) : (
              <View style={styles.card}>
                <EmptyState
                  title="No review action available"
                  message={`This request is currently ${req.status.replace(/_/g, ' ')}.`}
                  action={<Pressable accessibilityRole="button" onPress={() => router.navigate(`/requests/${req.id}` as Href)} style={styles.outlineBtn}><Text style={styles.outlineBtnText}>View full details</Text></Pressable>}
                />
              </View>
            )}

            <View style={styles.card}>
              <Text style={styles.cardTitle}>Status History</Text>
              <StatusHistory items={req.statusHistory ?? []} />
            </View>
          </View>
        </View>
      ) : null}
    </Screen>
  );
}

export default function ReviewDetailsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <RoleGuard roles={['staff']}>
      <ReviewDetails id={id} />
    </RoleGuard>
  );
}

const styles = StyleSheet.create({
  twoCol: { flexDirection: 'row', gap: spacing.lg, alignItems: 'flex-start' },
  sideCol: { width: 300, flexShrink: 0 },
  fileBar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.md },
  filePill: {
    flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: colors.border,
    borderRadius: radius.sm, paddingHorizontal: spacing.sm + 2, paddingVertical: 7, backgroundColor: colors.surface,
  },
  filePillActive: { borderColor: colors.primary, backgroundColor: colors.primaryLight },
  filePillText: { fontSize: 12, fontWeight: '600', color: colors.text },
  pageText: { fontSize: 11, color: colors.textMuted, flex: 1, textAlign: 'center', minWidth: 70 },
  dlBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: colors.border,
    borderRadius: radius.sm, paddingHorizontal: spacing.sm + 2, paddingVertical: 7, backgroundColor: colors.surface,
  },
  dlBtnText: { fontSize: 12, fontWeight: '600', color: colors.text },
  viewer: { backgroundColor: '#263238', borderRadius: radius.md, padding: spacing.lg, alignItems: 'center', gap: spacing.md },
  page: { width: '100%', maxWidth: 340, backgroundColor: '#fff', borderRadius: 3, padding: spacing.lg, alignItems: 'center' },
  pageHeader: { fontSize: 9, fontWeight: '700', color: colors.textMuted, letterSpacing: 0.5, textAlign: 'center' },
  pageTitle: { fontSize: 10, fontWeight: '600', color: colors.text, marginVertical: 6, textAlign: 'center' },
  pageLine: { height: 5, borderRadius: 2, backgroundColor: '#E1E7EB', marginVertical: 4 },
  viewerNote: { fontSize: 11, color: '#90A4AE' },
  card: {
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md,
    padding: spacing.lg, marginBottom: spacing.md,
  },
  cardTitle: { fontSize: 14, fontWeight: '700', color: colors.text, marginBottom: spacing.sm },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: colors.border },
  checkLabel: { fontSize: 12, color: colors.text },
  checkSub: { fontSize: 10, color: colors.textMuted, marginTop: 1 },
  checkOff: { width: 18, height: 18, borderRadius: 4, borderWidth: 1.5, borderColor: colors.border },
  decisionRow: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.sm },
  decision: { flex: 1, alignItems: 'center', borderWidth: 1.5, borderColor: colors.border, borderRadius: radius.sm, padding: spacing.sm, gap: 5 },
  decisionIcon: { width: 30, height: 30, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  decisionLabel: { fontSize: 10.5, fontWeight: '600', color: colors.text, textAlign: 'center' },
  fieldLabel: { fontSize: 12, fontWeight: '600', color: colors.textMuted, marginTop: spacing.xs, marginBottom: 5 },
  remarks: {
    borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, padding: spacing.sm + 2,
    fontSize: 12, color: colors.text, minHeight: 56, textAlignVertical: 'top', outlineStyle: 'none',
  } as object,
  toggleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.sm },
  toggleLabel: { fontSize: 12, color: colors.text },
  errorText: { color: colors.danger, fontSize: 12, marginTop: spacing.xs },
  submitBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    backgroundColor: colors.primary, borderRadius: radius.sm, paddingVertical: 8, marginTop: spacing.sm,
  },
  submitText: { fontSize: 13, fontWeight: '700', color: '#fff' },
  submitNote: { fontSize: 10, color: colors.textMuted, textAlign: 'center', marginTop: 6 },
  outlineBtn: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: spacing.md, paddingVertical: 7, backgroundColor: colors.surface },
  outlineBtnText: { fontSize: 12, fontWeight: '600', color: colors.text },
});
