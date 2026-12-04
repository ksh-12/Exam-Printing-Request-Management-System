import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { useDialog } from '@/components/Dialog';
import { RequestFiles, RequestInfoCards } from '@/components/RequestSummary';
import { StatusHistory, WorkflowProgress } from '@/components/RequestTimeline';
import { Button, ButtonRow, Card, ErrorBanner, Loading, Screen, SectionTitle, StatusBadge, SuccessBanner, Title } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { useApiData } from '@/hooks/useApiData';
import { errorMessage } from '@/services/api';
import { printingRequestService } from '@/services/printingRequestService';
import type { PrintingRequest } from '@/services/types';
import { colors, radius, spacing } from '@/theme';
import { formatCurrency, formatDate, formatDateTime, humanize } from '@/utils/format';

function InfoCell({ label, value, right }: { label: string; value: string; right?: boolean }) {
  return (
    <View style={styles.infoCell}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={[styles.infoValue, right && { textAlign: 'right' }]}>{value}</Text>
    </View>
  );
}

export function RequestDetails({ id, inModal }: { id: string; inModal?: boolean }) {
  const { user } = useAuth();
  const { confirm } = useDialog();
  const { data: req, loading, error, reload } = useApiData(() => printingRequestService.show(id), [id], { key: `request:${id}` });
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [reply, setReply] = useState('');

  const run = async (key: string, action: () => Promise<unknown>, message: string) => {
    setBusy(key);
    setActionError(null);
    setSuccess(null);
    try {
      await action();
      setSuccess(message);
      await reload();
    } catch (e) {
      setActionError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const role = user!.role;
  const editable = req && ['draft', 'revision_required'].includes(req.status);
  const lastReview = req?.reviews?.[0];

  return (
    <>
      <ErrorBanner message={error ?? actionError} onRetry={error ? reload : undefined} />
      <SuccessBanner message={success} />

      {loading && !req ? (
        <Loading />
      ) : req ? (
        <>
          <Title subtitle={`${req.requestNumber ?? `Request #${req.id}`} · ${req.subject}`} right={<StatusBadge status={req.status} />} onBack={() => (router.canGoBack() ? router.back() : router.navigate('/requests' as Href))}>
            {req.examTitle ?? req.subject}
          </Title>

          <Card>
            <WorkflowProgress status={req.status} />
          </Card>

          {req.status === 'revision_required' ? (
            <View style={styles.returnedBanner}>
              <Ionicons name="return-down-back" size={16} color={colors.warning} />
              <View style={{ flex: 1 }}>
                <Text style={styles.returnedTitle}>
                  Returned for correction{lastReview?.reviewer ? ` by Staff (${lastReview.reviewer})` : ''}
                </Text>
                {req.remarks ? <Text style={styles.returnedText}>“{req.remarks}”</Text> : null}
              </View>
            </View>
          ) : null}
          {req.status === 'rejected' && req.remarks ? (
            <View style={[styles.returnedBanner, { backgroundColor: colors.dangerLight, borderColor: '#F5C6C6' }]}>
              <Ionicons name="close-circle" size={16} color={colors.danger} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.returnedTitle, { color: colors.danger }]}>Request rejected</Text>
                <Text style={styles.returnedText}>“{req.remarks}”</Text>
              </View>
            </View>
          ) : null}

          <View style={styles.split}>
            <View style={{ flex: 1.7, minWidth: 300 }}>
              <View style={styles.twoCol}>
                <Card style={styles.half}>
                  <SectionTitle>Exam Details</SectionTitle>
                  <InfoCell label="Period" value={req.examType} />
                  <InfoCell label="Subject" value={req.subject} />
                  <InfoCell label="Set" value={req.examTitle ?? '—'} />
                  <InfoCell label="Class" value={`${req.program} ${req.yearLevel} ${req.section}`} />
                  <InfoCell label="Exam date" value={formatDate(req.examDate)} />
                </Card>
                <Card style={styles.half}>
                  <SectionTitle>Printing</SectionTitle>
                  <InfoCell label="Pages × Copies" value={`${req.pages} × ${req.copies}`} />
                  <InfoCell label="Paper" value={`${req.paperSize} · ${req.paperType}`} />
                  <InfoCell label="Mode / Layout" value={`${req.printingMode} · ${humanize(req.printingSides)}`} />
                  <InfoCell label="Estimated cost" value={formatCurrency(req.estimatedCost)} />
                  {req.additionalInstructions ? <InfoCell label="Notes" value={req.additionalInstructions} /> : null}
                </Card>
              </View>

              <RequestFiles request={req} />

              {req.reviews && req.reviews.length > 0 ? (
                <Card>
                  <SectionTitle>Document reviews</SectionTitle>
                  {req.reviews.map((r) => (
                    <View key={r.id} style={{ paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                      <Text style={{ fontWeight: '600', color: colors.text }}>{humanize(r.recommendation)}</Text>
                      <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                        {r.reviewer ?? 'Staff'} · {formatDateTime(r.reviewedAt)}
                      </Text>
                      <Text style={{ color: colors.text, fontSize: 13 }}>
                        Questionnaire {r.questionnaireComplete ? '✓' : '✗'} · Answer key {r.answerKeyComplete ? '✓' : '✗'} · Specifications {r.specificationsVerified ? '✓' : '✗'}
                      </Text>
                      {r.remarks ? <Text style={{ color: colors.text }}>“{r.remarks}”</Text> : null}
                    </View>
                  ))}
                </Card>
              ) : null}

              {req.approvals && req.approvals.length > 0 ? (
                <Card>
                  <SectionTitle>Approval decisions</SectionTitle>
                  {req.approvals.map((a) => (
                    <View key={a.id} style={{ paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                      <StatusBadge status={a.decision} />
                      <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 4 }}>
                        {a.approver ?? 'Approver'} · {formatDateTime(a.decidedAt)}
                      </Text>
                      {a.remarks ? <Text style={{ color: colors.text }}>“{a.remarks}”</Text> : null}
                    </View>
                  ))}
                </Card>
              ) : null}
            </View>

            <View style={styles.sideCol}>
              <Card>
                <SectionTitle>Activity</SectionTitle>
                <StatusHistory items={(req.statusHistory ?? []).slice().reverse().slice(0, 6)} />
              </Card>

              {role === 'faculty' && ['revision_required', 'under_review', 'submitted'].includes(req.status) ? (
                <Card>
                  <SectionTitle>Reply to Staff</SectionTitle>
                  <TextInput
                    value={reply}
                    onChangeText={setReply}
                    placeholder="Write a message..."
                    placeholderTextColor={colors.textMuted}
                    multiline
                    style={styles.replyBox}
                  />
                  <Text style={styles.replyHint}>Your message is attached to the resubmission remarks.</Text>
                </Card>
              ) : null}
            </View>
          </View>

          <ButtonRow>
            {role === 'faculty' && editable ? (
              <>
                <Button label="✎ Edit Request" variant="secondary" onPress={() => router.navigate(`/requests/${req.id}/edit` as Href)} />
                <Button
                  label={req.status === 'revision_required' ? 'Resubmit' : 'Submit request'}
                  loading={busy === 'submit'}
                  onPress={async () => {
                    if (await confirm({ title: 'Submit this request?', message: 'The Business Center will review your documents. You cannot edit the request while it is under review.', confirmLabel: 'Submit' })) {
                      await run('submit', () => printingRequestService.submit(req.id), 'Request submitted for review.');
                    }
                  }}
                />
              </>
            ) : null}
            {role === 'faculty' && req.status === 'submitted' ? (
              <Button
                label="Cancel submission"
                variant="secondary"
                loading={busy === 'withdraw'}
                onPress={async () => {
                  if (await confirm({ title: 'Cancel this submission?', message: 'The request goes back to Draft so you can edit and resubmit it. Staff will no longer see it in the review queue until you submit again.', confirmLabel: 'Withdraw to draft' })) {
                    await run('withdraw', () => printingRequestService.withdraw(req.id), 'Submission withdrawn. The request is back in Draft — you can edit it now.');
                  }
                }}
              />
            ) : null}
            {role === 'faculty' && req.status === 'draft' ? (
              <Button
                label="Delete draft"
                variant="danger"
                loading={busy === 'delete'}
                onPress={async () => {
                  if (await confirm({ title: 'Delete this draft?', message: 'This cannot be undone.', confirmLabel: 'Delete', destructive: true })) {
                    setBusy('delete');
                    try {
                      await printingRequestService.remove(req.id);
                      router.replace('/requests');
                    } catch (e) {
                      setActionError(errorMessage(e));
                      setBusy(null);
                    }
                  }
                }}
              />
            ) : null}
            {role === 'staff' && req.status === 'submitted' ? (
              <Button
                label="Start review"
                loading={busy === 'review'}
                onPress={() => run('review', () => printingRequestService.startReview(req.id), 'Review started.').then(() => router.navigate(`/reviews/${req.id}` as Href))}
              />
            ) : null}
            {role === 'staff' && ['submitted', 'under_review', 'recommended_for_approval'].includes(req.status) ? (
              <Button label="Open review / decision" variant="secondary" onPress={() => router.navigate(`/reviews/${req.id}` as Href)} />
            ) : null}

          </ButtonRow>
        </>
      ) : null}
    </>
  );
}

export default function RequestDetailsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <Screen>
      <RequestDetails id={id} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  returnedBanner: {
    flexDirection: 'row',
    gap: 10,
    backgroundColor: colors.warningLight,
    borderWidth: 1,
    borderColor: '#F0D9A0',
    borderRadius: radius.sm,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  returnedTitle: { fontWeight: '700', color: '#7C5A08', fontSize: 13 },
  returnedText: { color: '#7C5A08', fontSize: 12, marginTop: 3, fontStyle: 'italic' },
  split: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, alignItems: 'flex-start' },
  twoCol: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  half: { flex: 1, minWidth: 240 },
  sideCol: { flex: 1, minWidth: 260, maxWidth: 340 },
  infoCell: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md, paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: colors.border },
  infoLabel: { color: colors.textMuted, fontSize: 12 },
  infoValue: { color: colors.text, fontSize: 12, fontWeight: '600', flexShrink: 1 },
  replyBox: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, padding: spacing.sm, minHeight: 70, fontSize: 13, color: colors.text, textAlignVertical: 'top' },
  replyHint: { color: colors.textMuted, fontSize: 11, marginTop: 6 },
});
