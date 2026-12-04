import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { AppModal } from '@/components/AppModal';
import { EmptyState, ErrorBanner, Loading, Pagination, Screen, SuccessBanner, Title } from '@/components/ui';
import { useNotifications } from '@/context/NotificationContext';
import { useApiData } from '@/hooks/useApiData';
import { errorMessage } from '@/services/api';
import { notificationService } from '@/services/systemService';
import type { AppNotification } from '@/services/types';
import { colors, radius, spacing } from '@/theme';
import { formatDateTime, humanize } from '@/utils/format';
import { RequestDetails } from './requests/[id]';

type IconName = keyof typeof Ionicons.glyphMap;

function iconFor(n: AppNotification): IconName {
  const t = `${n.type} ${n.data.title ?? ''}`.toLowerCase();
  if (t.includes('message') || t.includes('comment')) return 'chatbubble-ellipses-outline';
  if (t.includes('release') || t.includes('print')) return 'print-outline';
  if (t.includes('approv') || t.includes('complet')) return 'checkmark-circle-outline';
  if (t.includes('reject') || t.includes('return') || t.includes('issue')) return 'alert-circle-outline';
  if (t.includes('exam') || t.includes('paper')) return 'document-text-outline';
  return 'paper-plane-outline';
}

const TABS = [
  { key: '', label: 'All' },
  { key: 'unread', label: 'Unread' },
];

export default function NotificationsScreen() {
  const { refreshUnread } = useNotifications();
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);

  const { data, loading, error, reload } = useApiData(
    () => notificationService.list({ page, unread: filter === 'unread' }),
    [page, filter],
    { key: `notifications:${page}:${filter}`, ttlMs: 15_000 },
  );

  const open = async (n: AppNotification) => {
    setActionError(null);
    try {
      if (!n.readAt) {
        await notificationService.markRead(n.id);
        void refreshUnread();
      }
      if (n.data.requestId) setDetailId(String(n.data.requestId));
      else if (n.data.examinationId) router.navigate(`/exams/${n.data.examinationId}` as Href);
      else void reload();
    } catch (e) {
      setActionError(errorMessage(e));
    }
  };

  const markAll = async () => {
    setBusy(true);
    setActionError(null);
    setNotice(null);
    try {
      await notificationService.markAllRead();
      await Promise.all([reload(), refreshUnread()]);
      setNotice('All notifications marked as read.');
    } catch (e) {
      setActionError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const items = data?.data ?? [];

  return (
    <Screen refreshing={loading} onRefresh={reload}>
      <Title subtitle="Updates about your requests and printing jobs">Notifications</Title>
      <ErrorBanner message={error ?? actionError} onRetry={reload} />
      <SuccessBanner message={notice} />

      <View style={styles.panel}>
        <View style={styles.toolbar}>
          <View style={styles.tabs}>
            {TABS.map((t) => {
              const active = t.key === filter;
              return (
                <Pressable
                  key={t.key}
                  accessibilityRole="tab"
                  onPress={() => {
                    setPage(1);
                    setFilter(t.key);
                  }}
                  style={[styles.tab, active && styles.tabActive]}
                >
                  <Text style={[styles.tabText, active && styles.tabTextActive]}>{t.label}</Text>
                </Pressable>
              );
            })}
          </View>
          <Pressable accessibilityRole="button" onPress={markAll} disabled={busy} hitSlop={6} style={({ pressed }) => [styles.markAll, (pressed || busy) && { opacity: 0.6 }]}>
            {busy ? <ActivityIndicator size="small" color={colors.primary} /> : <Ionicons name="checkmark-done-outline" size={16} color={colors.primary} />}
            <Text style={styles.markAllText}>Mark all as read</Text>
          </Pressable>
        </View>

        {loading && !data ? (
          <Loading />
        ) : data && items.length === 0 ? (
          <EmptyState title="You're all caught up" message="No notifications to show." />
        ) : (
          items.map((n, i) => {
            const unread = !n.readAt;
            const linked = !!(n.data.requestId || n.data.examinationId);
            return (
              <Pressable
                key={n.id}
                onPress={() => open(n)}
                style={({ pressed }) => [styles.row, i === items.length - 1 && { borderBottomWidth: 0 }, unread && styles.rowUnread, pressed && { backgroundColor: colors.background }]}
              >
                <View style={[styles.icon, unread && styles.iconUnread]}>
                  <Ionicons name={iconFor(n)} size={17} color={unread ? colors.primary : colors.textMuted} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={styles.titleRow}>
                    <Text style={[styles.title, unread && styles.titleUnread]} numberOfLines={1}>
                      {n.data.title ?? humanize(n.type)}
                    </Text>
                    {unread ? <View style={styles.dot} /> : null}
                  </View>
                  {n.data.message ? <Text style={styles.message} numberOfLines={2}>{n.data.message}</Text> : null}
                  <Text style={styles.time}>{formatDateTime(n.createdAt)}</Text>
                </View>
                {linked ? <Ionicons name="chevron-forward" size={18} color={colors.textMuted} /> : null}
              </Pressable>
            );
          })
        )}
      </View>

      {data && items.length > 0 ? (
        <Pagination page={data.meta.current_page} lastPage={data.meta.last_page} total={data.meta.total} loading={loading} onChange={setPage} />
      ) : null}

      <AppModal visible={!!detailId} onClose={() => setDetailId(null)} title="Printing request details" wide>
        {detailId ? <RequestDetails id={detailId} inModal /> : null}
      </AppModal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  panel: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    marginBottom: spacing.md,
  },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  tabs: { flexDirection: 'row' },
  tab: { paddingHorizontal: spacing.md, paddingVertical: spacing.md, borderBottomWidth: 2, borderBottomColor: 'transparent', marginBottom: -1 },
  tabActive: { borderBottomColor: colors.primary },
  tabText: { fontSize: 13, color: colors.textMuted, fontWeight: '500' },
  tabTextActive: { color: colors.primaryDark, fontWeight: '700' },
  markAll: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  markAllText: { fontSize: 13, fontWeight: '600', color: colors.primary },

  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  rowUnread: { backgroundColor: '#F6FBF7' },
  icon: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center' },
  iconUnread: { backgroundColor: colors.primaryLight },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { flexShrink: 1, color: colors.text, fontSize: 14, fontWeight: '500' },
  titleUnread: { fontWeight: '700' },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.primary },
  message: { color: colors.textMuted, fontSize: 13, marginTop: 2 },
  time: { color: colors.textMuted, fontSize: 11, marginTop: 3 },
});
