import { useState } from 'react';
import { Text, View } from 'react-native';
import { router, useLocalSearchParams, type Href } from 'expo-router';

import { useDialog } from '@/components/Dialog';
import { RoleGuard } from '@/components/RoleGuard';
import {
  Button,
  ButtonRow,
  Card,
  ErrorBanner,
  InfoRow,
  Loading,
  Screen,
  SectionTitle,
  SelectField,
  StatusBadge,
  SuccessBanner,
  TextField,
  Title,
} from '@/components/ui';
import { ISSUE_TYPES } from '@/constants/options';
import { useAuth } from '@/context/AuthContext';
import { useApiData } from '@/hooks/useApiData';
import { errorMessage } from '@/services/api';
import { printingIssueService, printingJobService } from '@/services/printingService';
import { colors, spacing } from '@/theme';
import { formatDateTime, humanize } from '@/utils/format';

export function JobDetails({ id, inModal, onUpdated }: { id: string; inModal?: boolean; onUpdated?: () => void }) {
  const { user } = useAuth();
  const canManage = user!.role === 'staff';
  const { confirm, prompt } = useDialog();
  const { data: job, loading, error, reload } = useApiData(() => printingJobService.show(id), [id], { key: `job:${id}` });
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [issueType, setIssueType] = useState('');
  const [issueDescription, setIssueDescription] = useState('');
  const [issueErrors, setIssueErrors] = useState<Record<string, string>>({});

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

  const changeStatus = async (status: 'printing' | 'on_hold' | 'completed', label: string) => {
    const notes = await prompt({
      title: `${label}?`,
      message: 'The faculty member will be notified of this update.',
      confirmLabel: label,
      input: { label: 'Notes', placeholder: 'Optional notes', multiline: true },
    });
    if (notes === null) return;
    const ok = await run(status, () => printingJobService.updateStatus(id, status, notes || undefined), `Job marked as ${humanize(status)}.`);
    if (ok) setTimeout(() => onUpdated?.(), 700);
  };

  const release = async () => {
    const receiver = await prompt({
      title: 'Record release of printed papers',
      message: 'Enter the name of the person who received the printed examinations.',
      confirmLabel: 'Record release',
      input: { label: 'Released to', placeholder: 'Full name of recipient', required: true },
    });
    if (receiver === null) return;
    const ok = await run('release', () => printingJobService.release(id, receiver), 'Release recorded and faculty notified.');
    if (ok) setTimeout(() => onUpdated?.(), 700);
  };

  const reportIssue = async () => {
    const errors: Record<string, string> = {};
    if (!issueType) errors.issueType = 'Select the issue type.';
    if (!issueDescription.trim()) errors.description = 'Describe the problem.';
    setIssueErrors(errors);
    if (Object.keys(errors).length) return;
    await run('issue', () => printingJobService.reportIssue(id, issueType, issueDescription.trim()), 'Printing issue recorded.');
    setIssueType('');
    setIssueDescription('');
  };

  const resolveIssue = async (issueId: string) => {
    const resolution = await prompt({
      title: 'Resolve issue',
      confirmLabel: 'Mark resolved',
      input: { label: 'Resolution', placeholder: 'How was the problem fixed?', required: true, multiline: true },
    });
    if (resolution === null) return;
    await run(`resolve-${issueId}`, () => printingIssueService.resolve(issueId, resolution), 'Issue resolved.');
  };

  const notify = async () => {
    const message = await prompt({
      title: 'Notify faculty',
      confirmLabel: 'Send notification',
      input: { label: 'Message', required: true, multiline: true },
    });
    if (message === null) return;
    await run('notify', () => printingJobService.notifyFaculty(id, message), 'Notification sent to the faculty member.');
  };

  const openIssues = job?.issues?.filter((i) => i.status === 'open').length ?? 0;

  return (
    <Screen refreshing={loading} onRefresh={reload}>
      <ErrorBanner message={error ?? actionError} onRetry={error ? reload : undefined} />
      <SuccessBanner message={success} />
      {loading && !job ? (
        <Loading />
      ) : job ? (
        <>
          <Title subtitle={`${job.requestNumber ?? `Request #${job.requestId}`} · ${job.facultyName}`} right={<StatusBadge status={job.status} />} onBack={inModal ? undefined : () => (router.canGoBack() ? router.back() : router.navigate('/jobs'))}>
            Printing Job Details
          </Title>

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md }}>
            <Card style={{ flexGrow: 1, flexBasis: 340 }}>
              <SectionTitle>Job</SectionTitle>
              <InfoRow label="Subject" value={job.subject} />
              <InfoRow label="Exam type" value={job.examType} />
              <InfoRow label="Queue position" value={job.queuePosition ?? '—'} />
              <InfoRow label="Assigned to" value={job.assignedTo ?? 'Unassigned'} />
              <InfoRow label="Pages × Copies" value={`${job.pages} × ${job.copies}`} />
              <InfoRow label="Paper" value={`${job.paperSize} · ${job.printingMode} · ${humanize(job.printingSides)}`} />
              <InfoRow label="Notes" value={job.notes} />
            </Card>
            <Card style={{ flexGrow: 1, flexBasis: 340 }}>
              <SectionTitle>Timeline</SectionTitle>
              <InfoRow label="Queued" value={formatDateTime(job.createdAt)} />
              <InfoRow label="Started" value={formatDateTime(job.startedAt)} />
              <InfoRow label="Completed" value={formatDateTime(job.completedAt)} />
              <InfoRow label="Released" value={formatDateTime(job.releasedAt)} />
              <InfoRow label="Released to" value={job.releasedTo} />
            </Card>
          </View>

          {canManage ? (
            <Card>
              <SectionTitle>Update printing status</SectionTitle>
              {openIssues > 0 && job.status !== 'released' ? (
                <Text style={{ color: colors.danger, marginBottom: spacing.sm }}>Resolve the {openIssues} open issue(s) before marking this job as completed.</Text>
              ) : null}
              <ButtonRow>
                {['queued', 'on_hold'].includes(job.status) ? (
                  <Button label={job.status === 'on_hold' ? 'Resume printing' : 'Start printing'} loading={busy === 'printing'} onPress={() => changeStatus('printing', 'Start printing')} />
                ) : null}
                {job.status === 'printing' ? (
                  <>
                    <Button label="Put on hold" variant="warning" loading={busy === 'on_hold'} onPress={() => changeStatus('on_hold', 'Put on hold')} />
                    <Button label="Mark completed" disabled={openIssues > 0} loading={busy === 'completed'} onPress={() => changeStatus('completed', 'Mark completed')} />
                  </>
                ) : null}
                {job.status === 'completed' ? <Button label="Record release" loading={busy === 'release'} onPress={release} /> : null}
                <Button label="Notify faculty" variant="secondary" loading={busy === 'notify'} onPress={notify} />
                <Button label="View request" variant="ghost" onPress={() => router.navigate(`/requests/${job.requestId}` as Href)} />
              </ButtonRow>
            </Card>
          ) : (
            <ButtonRow>
              <Button label="View request" variant="secondary" onPress={() => router.navigate(`/requests/${job.requestId}` as Href)} />
            </ButtonRow>
          )}

          <Card>
            <SectionTitle>Printing issues</SectionTitle>
            {(job.issues ?? []).length === 0 ? (
              <Text style={{ color: colors.textMuted }}>No issues recorded for this job.</Text>
            ) : (
              job.issues!.map((issue) => (
                <View key={issue.id} style={{ paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm }}>
                    <Text style={{ fontWeight: '700', color: colors.text }}>{humanize(issue.issueType)}</Text>
                    <StatusBadge status={issue.status} />
                  </View>
                  <Text style={{ color: colors.text }}>{issue.description}</Text>
                  <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                    Reported {formatDateTime(issue.createdAt)} {issue.reportedBy ? `by ${issue.reportedBy}` : ''}
                  </Text>
                  {issue.resolution ? (
                    <Text style={{ color: colors.success, marginTop: 2 }}>
                      Resolved: {issue.resolution} ({formatDateTime(issue.resolvedAt)}
                      {issue.resolvedBy ? `, ${issue.resolvedBy}` : ''})
                    </Text>
                  ) : null}
                  {canManage && issue.status === 'open' ? (
                    <ButtonRow>
                      <Button label="Resolve" compact loading={busy === `resolve-${issue.id}`} onPress={() => resolveIssue(issue.id)} />
                    </ButtonRow>
                  ) : null}
                </View>
              ))
            )}
          </Card>

          {canManage && !['released'].includes(job.status) ? (
            <Card>
              <SectionTitle>Record a printing problem</SectionTitle>
              <SelectField label="Issue type" required options={ISSUE_TYPES} value={issueType} onChange={setIssueType} error={issueErrors.issueType} />
              <TextField label="Description" required multiline value={issueDescription} onChangeText={setIssueDescription} error={issueErrors.description} />
              <ButtonRow>
                <Button
                  label="Record issue"
                  variant="warning"
                  loading={busy === 'issue'}
                  onPress={async () => {
                    if (await confirm({ title: 'Record this printing issue?', message: 'The faculty member will be notified.' })) await reportIssue();
                  }}
                />
              </ButtonRow>
            </Card>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}


export default function PrintingJobDetailsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <RoleGuard roles={['staff']}>
      <JobDetails id={id} />
    </RoleGuard>
  );
}
