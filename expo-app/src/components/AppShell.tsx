import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { router, useGlobalSearchParams, usePathname, type Href } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { UserAvatar } from '@/components/UserAvatar';
import { useDialog } from '@/components/Dialog';
import { useAuth } from '@/context/AuthContext';
import { useNotifications } from '@/context/NotificationContext';
import { cachedFetch } from '@/services/requestCache';
import { dashboardService, notificationService } from '@/services/systemService';
import type { AppNotification, Role } from '@/services/types';
import { colors, radius, spacing, WIDE_BREAKPOINT } from '@/theme';
import { formatDateTime, humanize } from '@/utils/format';

type Icon = keyof typeof Ionicons.glyphMap;
type NavItem = { label: string; href: string; icon: Icon; match?: string; badgeKey?: string };
type NavSection = { title: string; items: NavItem[] };

const NAVIGATION: Record<Role, NavSection[]> = {
  faculty: [
    {
      title: 'Main',
      items: [
        { label: 'Dashboard', href: '/', icon: 'grid-outline' },
        { label: 'New Request', href: '/requests/new', icon: 'document-outline' },
        { label: 'My Requests', href: '/requests', match: '/requests', icon: 'documents-outline', badgeKey: 'revision' },
        { label: 'History', href: '/history', icon: 'time-outline' },
      ],
    },
    {
      title: 'Exam Checker',
      items: [
        { label: 'Checking Records', href: '/exams', match: '/exams', icon: 'checkbox-outline', badgeKey: 'needsReview' },
        { label: 'New Checking Record', href: '/exams/new', icon: 'add-circle-outline' },
        { label: 'Answered Papers', href: '/papers', icon: 'documents-outline' },
        { label: 'Results & Exports', href: '/results', icon: 'bar-chart-outline' },
      ],
    },
    {
      title: 'Account',
      items: [
        { label: 'Notifications', href: '/notifications', icon: 'notifications-outline', badgeKey: 'unread' },
        { label: 'Profile', href: '/profile', icon: 'person-outline' },
      ],
    },
  ],
  staff: [
    {
      title: 'Main',
      items: [
        { label: 'Dashboard', href: '/', icon: 'grid-outline' },
        { label: 'Requests for Review', href: '/reviews', match: '/reviews', icon: 'file-tray-full-outline', badgeKey: 'pending_review' },
        { label: 'Printing Queue', href: '/jobs', match: '/jobs', icon: 'print-outline' },
        { label: 'Printing Issues', href: '/issues', icon: 'warning-outline', badgeKey: 'issues' },
        { label: 'Liquidation', href: '/liquidations', icon: 'wallet-outline' },
        { label: 'History & Reports', href: '/reports', icon: 'stats-chart-outline' },
      ],
    },
    {
      title: 'Account',
      items: [
        { label: 'Notifications', href: '/notifications', icon: 'notifications-outline', badgeKey: 'unread' },
        { label: 'Profile', href: '/profile', icon: 'person-outline' },
      ],
    },
  ],
  admin: [
    {
      title: 'Overview',
      items: [
        { label: 'Dashboard', href: '/', icon: 'grid-outline' },
        { label: 'All Requests', href: '/requests', match: '/requests', icon: 'documents-outline' },
        { label: 'Liquidation', href: '/liquidations', icon: 'wallet-outline' },
        { label: 'Reports', href: '/reports', icon: 'stats-chart-outline' },
      ],
    },
    {
      title: 'Administration',
      items: [
        { label: 'User Accounts', href: '/users', match: '/users', icon: 'people-outline', badgeKey: 'pending_accounts' },

        { label: 'Printing Rates', href: '/rates', icon: 'pricetags-outline' },
        { label: 'Audit Logs', href: '/audit-logs', icon: 'receipt-outline' },
        { label: 'Audit Trail', href: '/audit-logs?tab=trail', icon: 'trail-sign-outline' },
        { label: 'System Settings', href: '/system-settings', icon: 'settings-outline' },
      ],
    },
  ],
};

/** Bottom tab bar for narrow screens (mockup: Home, Requests, Checker, Alerts, Profile). */
const TABS: Record<Role, { label: string; href: string; match?: string; icon: Icon; badgeKey?: string }[]> = {
  faculty: [
    { label: 'Home', href: '/', icon: 'home-outline' },
    { label: 'Requests', href: '/requests', match: '/requests', icon: 'document-text-outline' },
    { label: 'Checker', href: '/exams', match: '/exams', icon: 'checkbox-outline' },
    { label: 'Alerts', href: '/notifications', icon: 'notifications-outline', badgeKey: 'unread' },
    { label: 'Profile', href: '/profile', icon: 'person-outline' },
  ],
  staff: [
    { label: 'Home', href: '/', icon: 'home-outline' },
    { label: 'Review', href: '/reviews', match: '/reviews', icon: 'file-tray-full-outline' },
    { label: 'Queue', href: '/jobs', match: '/jobs', icon: 'print-outline' },
    { label: 'Alerts', href: '/notifications', icon: 'notifications-outline', badgeKey: 'unread' },
    { label: 'Profile', href: '/profile', icon: 'person-outline' },
  ],
  admin: [
    { label: 'Home', href: '/', icon: 'home-outline' },
    { label: 'Requests', href: '/requests', match: '/requests', icon: 'documents-outline' },
    { label: 'Reports', href: '/reports', icon: 'stats-chart-outline' },
    { label: 'Alerts', href: '/notifications', icon: 'notifications-outline', badgeKey: 'unread' },
    { label: 'Profile', href: '/profile', icon: 'person-outline' },
  ],
};

const ROLE_CHIP: Record<Role, { label: string; color: string; icon: Icon }> = {
  faculty: { label: 'Faculty', color: colors.purple, icon: 'person-circle-outline' },
  staff: { label: 'Staff', color: colors.teal, icon: 'person-circle-outline' },
  admin: { label: 'Admin', color: colors.danger, icon: 'person-circle-outline' },
};

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
}

/** Page-scoped context so each screen can set the top-bar title + subtitle and take over the top-bar search. */
type ShellHeader = {
  setHeader: (title: string, subtitle?: string, onBack?: () => void) => void;
  setPageSearch: (placeholder?: string, onSubmit?: (q: string) => void, hidden?: boolean) => void;
};
const ShellContext = createContext<ShellHeader>({ setHeader: () => {}, setPageSearch: () => {} });
export const useShellHeader = () => useContext(ShellContext);

export function AppShell({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const { confirm } = useDialog();
  const { unreadCount, refreshUnread } = useNotifications();
  const { width } = useWindowDimensions();
  const pathname = usePathname();
  const params = useGlobalSearchParams<{ role?: string; tab?: string }>();
  const [menuOpen, setMenuOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [header, setHeaderState] = useState<{ title: string; subtitle?: string; onBack?: () => void }>({ title: '' });
  const [pageSearch, setPageSearchConfig] = useState<{ placeholder?: string; onSubmit?: (q: string) => void; hidden?: boolean }>({});
  const [badges, setBadges] = useState<Record<string, number>>({});
  const [bellOpen, setBellOpen] = useState(false);
  const [recent, setRecent] = useState<AppNotification[] | null>(null);
  const isWide = width >= WIDE_BREAKPOINT;

  const setHeader = useCallback((title: string, subtitle?: string, onBack?: () => void) => setHeaderState({ title, subtitle, onBack }), []);
  const setPageSearch = useCallback((placeholder?: string, onSubmit?: (q: string) => void, hidden?: boolean) => setPageSearchConfig({ placeholder, onSubmit, hidden }), []);

  useEffect(() => {
    setMenuOpen(false);
    setSearch('');
    setBellOpen(false);
  }, [pathname]);

  // Counts for sidebar badges, from the same data the dashboard shows.
  // Cached per user — navigation reuses the entry instead of refetching.
  useEffect(() => {
    let alive = true;
    cachedFetch('dashboard', () => dashboardService.get(), 45_000)
      .then((d) => {
        if (!alive) return;
        const map: Record<string, number> = { unread: unreadCount };
        d.cards?.forEach((c) => (map[c.key] = Number(c.value) || 0));
        if (d.examSummary?.needsReview != null) map.needsReview = Number(d.examSummary.needsReview);
        const pending = (d as Record<string, unknown>).pendingAccounts;
        if (typeof pending === 'number') map.pending_accounts = pending;
        setBadges(map);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [pathname, unreadCount, user?.role]);

  const current = params.role && pathname === '/users' ? `/users?role=${params.role}` : pathname;

  const isActive = useCallback(
    (item: NavItem) => {
      if (item.href === '/') return current === '/';
      if (item.href === '/audit-logs?tab=trail') return current === '/audit-logs' && params.tab === 'trail';
      if (item.href === '/audit-logs') return current === '/audit-logs' && params.tab !== 'trail';
      if (item.match === '/users') return current === '/users' || current.startsWith('/users?');
      if (item.href === '/papers') return current === '/papers' || current.startsWith('/papers/') || current.endsWith('/scan');
      if (item.href === '/results') return current === '/results' || current.endsWith('/results');
      if (item.match) return current === item.match || (current.startsWith(`${item.match}/`) && !current.endsWith('/new') && !current.endsWith('/scan') && !current.endsWith('/results'));
      return current === item.href;
    },
    [current, params.tab],
  );

  if (!user) return null;

  const sections = NAVIGATION[user.role];
  const chip = ROLE_CHIP[user.role];

  const submitSearch = () => {
    const q = search.trim();
    if (pageSearch.onSubmit) {
      pageSearch.onSubmit(q);
      return;
    }
    if (!q) return;
    const target = user.role === 'faculty' ? '/requests' : user.role === 'staff' ? '/reviews' : '/requests';
    router.navigate({ pathname: target as never, params: { search: q } });
    setSearch('');
  };

  const toggleBell = () => {
    setBellOpen((open) => {
      if (open) return false;
      setRecent(null);
      notificationService
        .list()
        .then((page) => setRecent(page.data.slice(0, 6)))
        .catch(() => setRecent([]));
      return true;
    });
  };

  const openNotification = async (n: AppNotification) => {
    setBellOpen(false);
    try {
      if (!n.readAt) {
        await notificationService.markRead(n.id);
        void refreshUnread();
      }
    } catch {
      // Marking read is best-effort; still navigate.
    }
    if (n.data.requestId) router.navigate(`/requests?open=${n.data.requestId}` as Href);
    else if (n.data.examinationId) router.navigate(`/exams/${n.data.examinationId}` as Href);
    else router.navigate('/notifications' as Href);
  };

  const markAllRead = async () => {
    try {
      await notificationService.markAllRead();
      setRecent((list) => list?.map((n) => ({ ...n, readAt: n.readAt ?? new Date().toISOString() })) ?? list);
      void refreshUnread();
    } catch {
      // Best-effort.
    }
  };

  const nav = (
    <View style={styles.sidebarInner}>
      <View style={styles.logoRow}>
        <View style={styles.logoBadge}>
          <Text style={styles.logoText}>EP</Text>
        </View>
        <View>
          <Text style={styles.appName}>EPRMS</Text>
          <Text style={styles.appSub}>Exam Printing &amp; Checker</Text>
        </View>
      </View>

      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: spacing.md }}>
        {sections.map((section) => (
          <View key={section.title} style={styles.section}>
            {section.items.map((item) => {
              const active = isActive(item);
              const count = item.badgeKey ? badges[item.badgeKey] ?? 0 : 0;
              return (
                <Pressable
                  key={item.label}
                  accessibilityRole="link"
                  onPress={() => router.navigate(item.href as Href)}
                  style={[styles.navItem, active && styles.navItemActive]}
                >
                  <Ionicons name={item.icon} size={17} color={active ? '#fff' : colors.sidebarText} style={{ width: 24 }} />
                  <Text style={[styles.navText, active && styles.navTextActive]} numberOfLines={1}>
                    {item.label}
                  </Text>
                  {count > 0 ? (
                    <View style={styles.badge}>
                      <Text style={styles.badgeText}>{count > 99 ? '99+' : count}</Text>
                    </View>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        ))}
      </ScrollView>

      <Pressable style={styles.userCard} onPress={() => router.navigate('/profile')}>
        <UserAvatar userId={user.id} name={user.name} version={user.avatar_version} size={34} color={colors.purple} />
        <View style={{ flex: 1 }}>
          <Text style={styles.userName} numberOfLines={1}>
            {user.name}
          </Text>
          <Text style={styles.userRole}>{chip.label}</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Log out"
          hitSlop={10}
          onPress={async () => {
            if (await confirm({ title: 'Log out', message: 'Are you sure you want to logout?', confirmLabel: 'Log out', destructive: true })) {
              await logout();
            }
          }}
        >
          <Ionicons name="log-out-outline" size={19} color="#9FD4B4" />
        </Pressable>
      </Pressable>
    </View>
  );

  return (
    <SafeAreaView style={styles.root} edges={['top', 'left', 'right']}>
      <ShellContext.Provider value={{ setHeader, setPageSearch }}>
        <View style={styles.body}>
          {isWide && <View style={styles.sidebar}>{nav}</View>}

          <View style={{ flex: 1 }}>
            <View style={styles.topbar}>
              {!isWide && (
                <Pressable accessibilityLabel="Toggle navigation menu" onPress={() => setMenuOpen((o) => !o)} style={styles.menuButton}>
                  <Ionicons name="menu" size={22} color={colors.text} />
                </Pressable>
              )}
              {header.onBack ? (
                <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={header.onBack} hitSlop={8} style={styles.headerBack}>
                  <Ionicons name="arrow-back" size={18} color={colors.primaryDark} />
                </Pressable>
              ) : null}
              <View style={{ flex: 1, minWidth: 120 }}>
                <Text style={styles.pageTitle} numberOfLines={1}>
                  {header.title}
                </Text>
                {header.subtitle ? (
                  <Text style={styles.pageSub} numberOfLines={1}>
                    {header.subtitle}
                  </Text>
                ) : null}
              </View>

              {isWide && !pageSearch.hidden ? (
                <View style={styles.searchBox}>
                  <Ionicons name="search" size={15} color={colors.textMuted} />
                  <TextInput
                    value={search}
                    onChangeText={setSearch}
                    onSubmitEditing={submitSearch}
                    placeholder={pageSearch.placeholder ?? 'Search...'}
                    placeholderTextColor={colors.textMuted}
                    style={styles.searchInput}
                    returnKeyType="search"
                  />
                </View>
              ) : null}

              <Pressable accessibilityLabel={`${unreadCount} unread notifications`} onPress={toggleBell} style={styles.bell}>
                <Ionicons name="notifications-outline" size={20} color={colors.textMuted} />
                {unreadCount > 0 ? (
                  <View style={[styles.badge, styles.bellBadge]}>
                    <Text style={styles.badgeText}>{unreadCount > 99 ? '99+' : unreadCount}</Text>
                  </View>
                ) : null}
              </Pressable>

              <Pressable onPress={() => router.navigate('/profile')} style={styles.roleChip}>
                <Ionicons name={chip.icon} size={15} color={chip.color} />
                <Text style={[styles.roleChipText, { color: chip.color }]}>{chip.label}</Text>
              </Pressable>
            </View>

            <View style={{ flex: 1 }}>{children}</View>

            {!isWide && (
              <View style={styles.tabBar}>
                {TABS[user.role].map((tab) => {
                  const active = isActive(tab);
                  const count = tab.badgeKey ? badges[tab.badgeKey] ?? 0 : 0;
                  return (
                    <Pressable key={tab.label} accessibilityRole="link" onPress={() => router.navigate(tab.href as Href)} style={styles.tabItem}>
                      <View>
                        <Ionicons name={tab.icon} size={21} color={active ? colors.primary : colors.textMuted} />
                        {count > 0 ? <View style={styles.tabDot} /> : null}
                      </View>
                      <Text style={[styles.tabLabel, active && { color: colors.primary, fontWeight: '700' }]}>{tab.label}</Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </View>
        </View>

        {!isWide && menuOpen && (
          <>
            <Pressable style={styles.scrim} onPress={() => setMenuOpen(false)} />
            <View style={styles.drawer}>{nav}</View>
          </>
        )}

        <Modal visible={bellOpen} transparent animationType="fade" onRequestClose={() => setBellOpen(false)}>
          <View style={styles.bellBackdrop}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setBellOpen(false)} accessibilityLabel="Close notifications" />
            <View style={styles.bellDropdown}>
              <View style={styles.bellDropHeader}>
                <Text style={styles.bellDropTitle}>Notifications</Text>
                {unreadCount > 0 ? (
                  <Pressable accessibilityRole="button" onPress={markAllRead} hitSlop={6}>
                    <Text style={styles.bellMarkAll}>Mark all read</Text>
                  </Pressable>
                ) : null}
              </View>
              {recent === null ? (
                <ActivityIndicator color={colors.primary} style={{ marginVertical: spacing.xl }} />
              ) : recent.length === 0 ? (
                <Text style={styles.bellEmpty}>No notifications yet.</Text>
              ) : (
                <ScrollView style={{ maxHeight: 340 }} keyboardShouldPersistTaps="handled">
                  {recent.map((n) => (
                    <Pressable key={n.id} accessibilityRole="button" onPress={() => void openNotification(n)} style={styles.bellItem}>
                      {!n.readAt ? <View style={styles.bellDot} /> : <View style={{ width: 8 }} />}
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.bellItemTitle, !n.readAt && { fontWeight: '700' }]} numberOfLines={1}>
                          {n.data.title ?? humanize(n.type)}
                        </Text>
                        {n.data.message ? (
                          <Text style={styles.bellItemMsg} numberOfLines={2}>{n.data.message}</Text>
                        ) : null}
                        <Text style={styles.bellItemTime}>{formatDateTime(n.createdAt)}</Text>
                      </View>
                    </Pressable>
                  ))}
                </ScrollView>
              )}
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setBellOpen(false);
                  router.navigate('/notifications' as Href);
                }}
                style={styles.bellFooter}
              >
                <Text style={styles.bellFooterText}>View all notifications</Text>
                <Ionicons name="chevron-forward" size={13} color={colors.primary} />
              </Pressable>
            </View>
          </View>
        </Modal>
      </ShellContext.Provider>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  body: { flex: 1, flexDirection: 'row' },
  sidebar: { width: 218, backgroundColor: colors.sidebar },
  sidebarInner: { flex: 1 },

  logoRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.12)' },
  logoBadge: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#0E8A4A', borderWidth: 3, borderColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  logoText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  appName: { color: '#fff', fontWeight: '800', fontSize: 15, letterSpacing: 0.5 },
  appSub: { color: '#9FD4B4', fontSize: 10 },

  section: { marginTop: 0 },
  navItem: { flexDirection: 'row', alignItems: 'center', gap: 6, marginHorizontal: 8, paddingVertical: 9, paddingHorizontal: 8, borderRadius: 6 },
  navItemActive: { backgroundColor: colors.navActive },
  navText: { color: colors.sidebarText, fontSize: 13, flex: 1 },
  navTextActive: { color: '#fff', fontWeight: '700' },
  badge: { minWidth: 18, height: 18, borderRadius: 9, backgroundColor: colors.danger, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  badgeText: { color: '#fff', fontSize: 10, fontWeight: '700' },

  userCard: { flexDirection: 'row', alignItems: 'center', gap: 10, margin: 10, padding: 10, borderRadius: 8, backgroundColor: 'rgba(255,255,255,0.08)' },
  userName: { color: '#fff', fontWeight: '700', fontSize: 12 },
  userRole: { color: '#9FD4B4', fontSize: 11 },

  topbar: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: '#fff', paddingHorizontal: spacing.lg, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border },
  menuButton: { padding: 4 },
  headerBack: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pageTitle: { fontSize: 19, fontWeight: '800', color: colors.text },
  pageSub: { fontSize: 12, color: colors.textMuted, marginTop: 1 },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 8, flexGrow: 0, flexBasis: 320, backgroundColor: colors.background, borderRadius: radius.md, paddingHorizontal: 12, height: 36, marginLeft: 'auto' },
  searchInput: { flex: 1, fontSize: 13, color: colors.text, height: '100%', outlineStyle: 'none' } as object,
  bell: { padding: 6 },
  bellBadge: { position: 'absolute', top: -2, right: -4 },
  bellBackdrop: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.15)', alignItems: 'flex-end' },
  bellDropdown: {
    width: 340,
    maxWidth: '92%',
    marginTop: 52,
    marginRight: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 12,
    overflow: 'hidden',
  },
  bellDropHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.md, paddingVertical: spacing.sm + 2, borderBottomWidth: 1, borderBottomColor: colors.border },
  bellDropTitle: { fontSize: 14, fontWeight: '700', color: colors.text },
  bellMarkAll: { fontSize: 12, fontWeight: '600', color: colors.primary },
  bellEmpty: { fontSize: 13, color: colors.textMuted, textAlign: 'center', paddingVertical: spacing.xl },
  bellItem: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm + 2, borderBottomWidth: 1, borderBottomColor: colors.border },
  bellDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary, marginTop: 5 },
  bellItemTitle: { fontSize: 13, color: colors.text },
  bellItemMsg: { fontSize: 12, color: colors.textMuted, marginTop: 1 },
  bellItemTime: { fontSize: 11, color: colors.textMuted, marginTop: 3 },
  bellFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingVertical: spacing.sm + 2, backgroundColor: colors.background },
  bellFooterText: { fontSize: 12, fontWeight: '700', color: colors.primary },
  roleChip: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 20, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 10, paddingVertical: 5, backgroundColor: '#fff' },
  roleChipText: { fontSize: 12, fontWeight: '600' },

  tabBar: { flexDirection: 'row', backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: 6, paddingBottom: 10 },
  tabItem: { flex: 1, alignItems: 'center', gap: 2, paddingVertical: 2 },
  tabLabel: { fontSize: 10, color: colors.textMuted },
  tabDot: { position: 'absolute', top: 0, right: -4, width: 7, height: 7, borderRadius: 4, backgroundColor: colors.danger },
  scrim: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.35)' },
  drawer: { position: 'absolute', top: 0, left: 0, bottom: 0, width: 230, maxWidth: '80%', backgroundColor: colors.sidebar, elevation: 8 },
});
