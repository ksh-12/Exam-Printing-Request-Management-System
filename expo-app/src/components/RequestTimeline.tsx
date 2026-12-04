import { ScrollView, StyleSheet, Text, View } from 'react-native';

import type { RequestStatus, StatusHistoryItem } from '@/services/types';
import { colors, spacing } from '@/theme';
import { formatDateTime, humanize } from '@/utils/format';

// Staff decide directly — one Approval step (recommended + admin merged).
const STEPS = ['draft', 'submitted', 'under_review', 'approved', 'printing', 'completed'] as const;
const STEP_LABELS: Record<string, string> = {
  draft: 'Draft',
  submitted: 'Submitted',
  under_review: 'Staff Review',
  approved: 'Approval',
  printing: 'Printing',
  completed: 'Completed',
};
const STATUS_ALIAS: Record<string, (typeof STEPS)[number]> = {
  recommended_for_approval: 'under_review',
  queued: 'printing',
  released: 'completed',
};

/** Horizontal numbered step tracker across the workflow (mockup style). */
export function WorkflowProgress({ status }: { status: RequestStatus }) {
  const offPath = status === 'rejected' || status === 'revision_required';
  const effective = (STATUS_ALIAS[status as string] ?? status) as (typeof STEPS)[number];
  const currentIndex = STEPS.indexOf(effective);

  return (
    <View>
      {offPath ? (
        <View style={[styles.offPath, { backgroundColor: status === 'rejected' ? colors.dangerLight : colors.warningLight }]}>
          <Text style={{ color: status === 'rejected' ? colors.danger : colors.warning, fontWeight: '700', fontSize: 13 }}>
            {status === 'rejected' ? '⊘ This request was rejected.' : '⚠ Returned for correction — update the files and resubmit.'}
          </Text>
        </View>
      ) : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1 }}>
        <View style={styles.steps}>
          {STEPS.map((step, index) => {
            const done = !offPath && index < currentIndex;
            const current = !offPath && index === currentIndex;
            const reached = !offPath && index <= currentIndex;
            return (
              <View key={step} style={styles.stepWrap}>
                <View style={styles.stepRow}>
                  <View style={[styles.connector, index === 0 && styles.connectorHidden, reached && styles.connectorDone]} />
                  <View style={[styles.circle, done && styles.circleDone, current && styles.circleCurrent]}>
                    <Text style={{ color: done || current ? '#fff' : colors.textMuted, fontSize: 12, fontWeight: '700' }}>
                      {done ? '✓' : index + 1}
                    </Text>
                  </View>
                  <View style={[styles.connector, index === STEPS.length - 1 && styles.connectorHidden, done && styles.connectorDone]} />
                </View>
                <Text style={[styles.stepLabel, current && { color: colors.primary, fontWeight: '700' }]} numberOfLines={2}>
                  {STEP_LABELS[step] ?? humanize(step)}
                </Text>
                <Text style={styles.stepState}>{done || current ? '' : 'Waiting'}</Text>
              </View>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

/** Chronological status history from print_request_status_histories. */
export function StatusHistory({ items }: { items: StatusHistoryItem[] }) {
  if (items.length === 0) return <Text style={{ color: colors.textMuted }}>No status changes recorded yet.</Text>;
  return (
    <View>
      {items.map((item, index) => (
        <View key={item.id} style={styles.historyRow}>
          <View style={{ alignItems: 'center' }}>
            <View style={styles.historyDot} />
            {index < items.length - 1 ? <View style={styles.historyLine} /> : null}
          </View>
          <View style={{ flex: 1, paddingBottom: spacing.md }}>
            <Text style={{ fontWeight: '600', color: colors.text, fontSize: 13 }}>
              {item.fromStatus ? `${humanize(item.fromStatus)} → ` : ''}
              {humanize(item.toStatus)}
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: 11 }}>
              {formatDateTime(item.createdAt)}
              {item.changedBy ? ` · ${item.changedBy}` : ''}
            </Text>
            {item.remarks ? <Text style={{ color: colors.textMuted, marginTop: 2, fontSize: 12, fontStyle: 'italic' }}>“{item.remarks}”</Text> : null}
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  offPath: { padding: spacing.md, borderRadius: 8, marginBottom: spacing.md },
  steps: { flexDirection: 'row', flex: 1, paddingHorizontal: spacing.xs, paddingBottom: spacing.sm },
  stepWrap: { flex: 1, minWidth: 88 },
  stepRow: { flexDirection: 'row', alignItems: 'center' },
  circle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    zIndex: 1,
  },
  circleDone: { backgroundColor: colors.success, borderColor: colors.success },
  circleCurrent: { backgroundColor: colors.amber, borderColor: colors.amber },
  connector: { flex: 1, height: 3, backgroundColor: colors.border },
  connectorHidden: { backgroundColor: 'transparent' },
  connectorDone: { backgroundColor: colors.success },
  stepLabel: { fontSize: 11, textAlign: 'center', marginTop: 6, color: colors.text, fontWeight: '600' },
  stepState: { fontSize: 10, textAlign: 'center', color: colors.textMuted, marginTop: 1 },
  historyRow: { flexDirection: 'row', gap: spacing.md },
  historyDot: { width: 11, height: 11, borderRadius: 6, backgroundColor: colors.success, marginTop: 4 },
  historyLine: { width: 2, flex: 1, backgroundColor: colors.border, marginTop: 2 },
});
