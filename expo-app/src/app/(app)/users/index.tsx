import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { AppModal } from '@/components/AppModal';
import { useDialog } from '@/components/Dialog';
import { RoleGuard } from '@/components/RoleGuard';
import { UserForm } from '@/components/UserForm';
import { UserDetails } from './[id]';
import { ErrorBanner, Loading, Pagination, Screen, StatusBadge, Title } from '@/components/ui';
import { useApiData } from '@/hooks/useApiData';
import { errorMessage } from '@/services/api';
import { downloadTextFile } from '@/services/fileTransfer';
import type { ManagedUser, Role } from '@/services/types';
import { userService } from '@/services/userService';
import { colors, radius, spacing, WIDE_BREAKPOINT } from '@/theme';
import { formatDate, humanize } from '@/utils/format';

type TabKey = '' | Role | 'pending' | 'deactivated';

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase() || '??';
}

function isPending(u: ManagedUser) {
  return u.isActive !== false && u.emailVerifiedAt === null;
}

function UserManagement() {
  const { width } = useWindowDimensions();
  const isTable = width >= WIDE_BREAKPOINT - 200;
  const params = useLocalSearchParams<{ role?: Role }>();
  const [tab, setTab] = useState<TabKey>((params.role as TabKey) ?? '');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [detailId, setDetailId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { confirm } = useDialog();

  useEffect(() => {
    setTab((params.role as TabKey) ?? '');
    setPage(1);
  }, [params.role]);

  const { data, loading, error, reload } = useApiData(() => userService.list({ page, perPage: 10 }), [page], { key: `users:${page}` });
  const realRows = data?.data ?? [];
  const isDemo = false;
  const users = realRows;

  const counts = useMemo(() => ({
    '': data?.meta.total ?? users.length,
    faculty: users.filter((u) => u.role === 'faculty').length,
    staff: users.filter((u) => u.role === 'staff').length,
    admin: users.filter((u) => u.role === 'admin').length,
    pending: users.filter(isPending).length,
    deactivated: users.filter((u) => u.isActive === false).length,
  }), [users, data?.meta.total]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (q && !`${u.name} ${u.email ?? ''} ${u.employeeId ?? ''}`.toLowerCase().includes(q)) return false;
      if (tab === 'pending') return isPending(u);
      if (tab === 'deactivated') return u.isActive === false;
      return !tab || u.role === tab;
    });
  }, [users, search, tab]);

  const setActive = async (u: ManagedUser, active: boolean) => {
    setActionError(null);
    setNotice(null);
    if (!active && u.role === 'admin') {
      setActionError('Admin accounts cannot be deactivated.');
      return;
    }
    const ok = await confirm({
      title: active ? 'Reactivate account?' : 'Deactivate account?',
      message: active
        ? `${u.name} will be able to sign in again.`
        : `${u.name} will be signed out and blocked from signing in.`,
      confirmLabel: active ? 'Reactivate' : 'Deactivate',
      destructive: !active,
    });
    if (!ok) return;
    if (u.id.startsWith('demo')) {
      setNotice(active ? `${u.name} reactivated (preview).` : `${u.name} deactivated (preview).`);
      return;
    }
    setBusy(u.id);
    setActionError(null);
    setNotice(null);
    try {
      await userService.setActive(u.id, active);
      setNotice(active ? `${u.name} reactivated.` : `${u.name} deactivated.`);
      await reload();
    } catch (e) {
      setActionError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const exportCsv = () => {
    const header = 'Name,Email,Role,Employee ID,Office,Status';
    const rows = filtered.map((u) => `"${u.name}","${u.email ?? ''}",${u.role},"${u.employeeId ?? ''}","${u.department ?? ''}",${u.isActive === false ? 'deactivated' : 'active'}`);
    downloadTextFile(`user-accounts-${Date.now()}.csv`, [header, ...rows].join('\n'));
  };

  const statusOf = (u: ManagedUser) => (u.isActive === false ? 'deactivated' : isPending(u) ? 'pending' : 'active');

  const userActions = (u: ManagedUser, status: string) => (
    <>
      {status === 'pending' ? (
        <Pressable accessibilityRole="button" onPress={() => setActive(u, true)} disabled={busy === u.id} style={styles.verifyBtn}>
          <Ionicons name="person-add-outline" size={11} color="#fff" />
          <Text style={styles.verifyText}>{busy === u.id ? '…' : 'Verify'}</Text>
        </Pressable>
      ) : status === 'deactivated' ? (
        <Pressable accessibilityRole="button" onPress={() => setActive(u, true)} disabled={busy === u.id} style={styles.outlineBtnSm}>
          <Text style={styles.outlineBtnSmText}>{busy === u.id ? '…' : 'Reactivate'}</Text>
        </Pressable>
      ) : (
        <>
          <Pressable accessibilityRole="button" onPress={() => setDetailId(u.id)} style={styles.outlineBtnSm}>
            <Ionicons name="create-outline" size={11} color={colors.text} />
            <Text style={styles.outlineBtnSmText}>Edit</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => setActive(u, false)} disabled={busy === u.id} style={styles.iconBtn}>
            <Ionicons name="person-remove-outline" size={13} color={colors.danger} />
          </Pressable>
        </>
      )}
    </>
  );

  const TABS: { key: TabKey; label: string }[] = [
    { key: '', label: 'All' },
    { key: 'faculty', label: 'Faculty' },
    { key: 'staff', label: 'Staff' },
    { key: 'admin', label: 'Admin' },
    { key: 'pending', label: 'Pending verification' },
    { key: 'deactivated', label: 'Deactivated' },
  ];

  return (
    <Screen refreshing={loading} onRefresh={reload}>
      <Title subtitle="Manage Faculty and Staff accounts">User Accounts</Title>
      <ErrorBanner message={error ?? actionError} onRetry={error ? reload : undefined} />
      {notice ? <Text style={styles.notice}>{notice}</Text> : null}

      <View style={styles.tabs}>
        {TABS.map((t) => (
          <Pressable key={t.key} accessibilityRole="button" onPress={() => setTab(t.key)} style={[styles.tab, tab === t.key && styles.tabActive]}>
            <Text style={[styles.tabText, tab === t.key && { color: colors.primaryDark, fontWeight: '700' }]}>{t.label}</Text>
            <View style={[styles.tabCount, tab === t.key && { backgroundColor: colors.primary }]}>
              <Text style={[styles.tabCountText, tab === t.key && { color: '#fff' }]}>{counts[t.key]}</Text>
            </View>
          </Pressable>
        ))}
      </View>

      <View style={styles.toolbar}>
        <View style={styles.searchBox}>
          <Ionicons name="search" size={14} color={colors.textMuted} />
          <TextInput value={search} onChangeText={setSearch} placeholder="Search name, email, or ID" placeholderTextColor={colors.textMuted} style={styles.searchInput} />
        </View>
        <View style={{ flex: 1 }} />
        <Pressable accessibilityRole="button" onPress={exportCsv} style={styles.outlineBtn}>
          <Ionicons name="download-outline" size={13} color={colors.text} />
          <Text style={styles.outlineBtnText}>Export</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => setShowCreate(true)} style={styles.greenBtn}>
          <Ionicons name="person-add-outline" size={13} color="#fff" />
          <Text style={styles.greenBtnText}>Create Account</Text>
        </Pressable>
      </View>

      {loading && !data ? (
        <Loading />
      ) : !isTable ? (
        <View style={{ gap: spacing.sm }}>
          {filtered.length === 0 ? (
            <View style={styles.card}>
              <Text style={styles.muted}>No accounts found.</Text>
            </View>
          ) : (
            filtered.map((u) => {
              const status = statusOf(u);
              return (
                <View key={u.id} style={styles.mCard}>
                  <View style={styles.mHead}>
                    <View style={styles.avatar}><Text style={styles.avatarText}>{initials(u.name)}</Text></View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.nameText} numberOfLines={1}>{u.name}</Text>
                      <Text style={styles.emailText} numberOfLines={1}>{u.email ?? '—'}</Text>
                    </View>
                    <StatusBadge status={status} />
                  </View>
                  <Text style={styles.mMeta} numberOfLines={1}>
                    {humanize(u.role)}{u.employeeId ? ` · ${u.employeeId}` : ''}{u.department ? ` · ${u.department}` : ''}
                  </Text>
                  <View style={styles.mFoot}>
                    <Text style={styles.mMeta}>Last login: {u.lastLoginAt ? formatDate(u.lastLoginAt) : '—'}</Text>
                    <View style={styles.actionsCell}>{userActions(u, status)}</View>
                  </View>
                </View>
              );
            })
          )}
        </View>
      ) : (
        <View style={styles.card}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1 }}>
            <View style={{ minWidth: 720, flexGrow: 1 }}>
              <View style={styles.tHead}>
                {([
                  ['NAME', 1.6],
                  ['ROLE', 1],
                  ['EMPLOYEE ID', 1],
                  ['OFFICE', 1.4],
                  ['LAST LOGIN', 1],
                  ['STATUS', 1],
                  ['', 1],
                ] as [string, number][]).map(([h, f]) => (
                  <Text key={h} style={[styles.tHeadCell, { flex: f }]}>{h}</Text>
                ))}
              </View>
              {filtered.length === 0 ? (
                <Text style={styles.muted}>No accounts found.</Text>
              ) : (
                filtered.map((u) => {
                  const status = statusOf(u);
                  return (
                    <View key={u.id} style={styles.tRow}>
                      <View style={[styles.tCell, styles.nameCell]}>
                        <View style={styles.avatar}><Text style={styles.avatarText}>{initials(u.name)}</Text></View>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.nameText} numberOfLines={1}>{u.name}</Text>
                          <Text style={styles.emailText} numberOfLines={1}>{u.email ?? '—'}</Text>
                        </View>
                      </View>
                      <Text style={styles.tCell}>{humanize(u.role)}</Text>
                      <Text style={styles.tCell}>{u.employeeId ?? '—'}</Text>
                      <Text style={[styles.tCell, { flex: 1.4 }]} numberOfLines={1}>{u.department ?? '—'}</Text>
                      <Text style={styles.tCell}>{u.lastLoginAt ? formatDate(u.lastLoginAt) : '—'}</Text>
                      <View style={styles.tCell}>
                        <StatusBadge status={status} />
                      </View>
                      <View style={[styles.tCell, styles.actionsCell]}>
                        {userActions(u, status)}
                      </View>
                    </View>
                  );
                })
              )}
            </View>
          </ScrollView>
        </View>
      )}

      {data && !isDemo ? <Pagination page={data.meta.current_page} lastPage={data.meta.last_page} total={data.meta.total} loading={loading} onChange={setPage} /> : null}

      <AppModal visible={!!detailId} onClose={() => setDetailId(null)} title="Account details" wide>
        {detailId ? <UserDetails id={detailId} /> : null}
      </AppModal>

      <AppModal visible={showCreate} onClose={() => setShowCreate(false)} title="Create Account" subtitle="The account action is recorded in the audit log.">
        <UserForm
          defaultRole={(tab === 'faculty' || tab === 'staff' || tab === 'admin' ? tab : undefined) as Role | undefined}
          onSaved={(user) => {
            setShowCreate(false);
            reload();
            setDetailId(user.id);
          }}
          onCancel={() => setShowCreate(false)}
        />
      </AppModal>
    </Screen>
  );
}

export default function UserManagementScreen() {
  return (
    <RoleGuard roles={['admin']}>
      <UserManagement />
    </RoleGuard>
  );
}

const styles = StyleSheet.create({
  notice: { color: colors.primary, fontSize: 13, fontWeight: '600', marginBottom: spacing.sm },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.md },
  tab: {
    flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: colors.border,
    borderRadius: radius.sm, paddingHorizontal: spacing.sm + 2, paddingVertical: 7, backgroundColor: colors.surface,
  },
  tabActive: { borderColor: colors.primary, backgroundColor: colors.primaryLight },
  tabText: { fontSize: 12, fontWeight: '600', color: colors.text },
  tabCount: { backgroundColor: '#E5EDF0', borderRadius: 999, paddingHorizontal: 6, paddingVertical: 1 },
  tabCountText: { fontSize: 10, fontWeight: '700', color: colors.text },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.md },
  searchBox: {
    flexDirection: 'row', alignItems: 'center', gap: 6, flexGrow: 1, flexBasis: 200, maxWidth: 320,
    borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: spacing.sm + 2,
    height: 34, backgroundColor: colors.surface,
  },
  searchInput: { flex: 1, fontSize: 12, color: colors.text, height: '100%', outlineStyle: 'none' } as object,
  outlineBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: colors.border,
    borderRadius: radius.sm, paddingHorizontal: spacing.md, paddingVertical: 7, backgroundColor: colors.surface,
  },
  outlineBtnText: { fontSize: 12, fontWeight: '600', color: colors.text },
  greenBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.primary,
    borderRadius: radius.sm, paddingHorizontal: spacing.md, paddingVertical: 8,
  },
  greenBtnText: { fontSize: 12, fontWeight: '700', color: '#fff' },
  card: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: spacing.md },
  tHead: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: colors.border, paddingBottom: 7, gap: spacing.sm },
  tHeadCell: { flex: 1, fontSize: 10, fontWeight: '700', color: colors.textMuted, letterSpacing: 0.4 },
  tRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border, gap: spacing.sm },
  tCell: { flex: 1, fontSize: 12, color: colors.text },
  nameCell: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flex: 1.6 },
  avatar: { width: 28, height: 28, borderRadius: 14, backgroundColor: '#B9E7C9', alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 10, fontWeight: '800', color: colors.primaryDark },
  nameText: { fontSize: 12, fontWeight: '600', color: colors.text },
  emailText: { fontSize: 10, color: colors.textMuted },
  actionsCell: { flexDirection: 'row', gap: 6, justifyContent: 'flex-end' },
  verifyBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.primary,
    borderRadius: radius.sm, paddingHorizontal: spacing.sm + 2, paddingVertical: 5,
  },
  verifyText: { fontSize: 11, fontWeight: '700', color: '#fff' },
  outlineBtnSm: {
    flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderColor: colors.border,
    borderRadius: radius.sm, paddingHorizontal: spacing.sm, paddingVertical: 5, backgroundColor: colors.surface,
  },
  outlineBtnSmText: { fontSize: 11, fontWeight: '600', color: colors.text },
  iconBtn: { padding: 5 },
  muted: { fontSize: 12, color: colors.textMuted, paddingVertical: spacing.sm },
  mCard: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: spacing.md, backgroundColor: colors.surface, gap: 6 },
  mHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  mMeta: { fontSize: 11, color: colors.textMuted },
  mFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
});
