import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';

import { notificationService } from '@/services/systemService';
import type { AppNotification } from '@/services/types';
import { humanize } from '@/utils/format';
import { useAuth } from './AuthContext';

const POLL_INTERVAL_MS = 60000;

// Present local notifications as banners while the app is in the foreground.
if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldPlaySound: true,
      shouldSetBadge: true,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });
}

type NotificationContextValue = {
  unreadCount: number;
  refreshUnread: () => Promise<void>;
};

const NotificationContext = createContext<NotificationContextValue>({ unreadCount: 0, refreshUnread: async () => undefined });

/** Fire a device/browser notification for a newly-arrived app notification. */
async function pushLocal(n: AppNotification) {
  const title = n.data.title ?? humanize(n.type);
  const body = n.data.message ?? '';
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && 'Notification' in window && window.Notification.permission === 'granted') {
      new window.Notification(title, { body });
    }
    return;
  }
  await Notifications.scheduleNotificationAsync({
    content: { title, body, sound: true, data: n.data },
    trigger: null,
  });
}

export function NotificationProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [unreadCount, setUnreadCount] = useState(0);
  const seenIds = useRef<Set<string>>(new Set());
  const primed = useRef(false);

  // Native: ask permission once and create the Android channel.
  useEffect(() => {
    if (!user || Platform.OS === 'web') return;
    void (async () => {
      try {
        if (Platform.OS === 'android') {
          await Notifications.setNotificationChannelAsync('default', {
            name: 'Notifications',
            importance: Notifications.AndroidImportance.HIGH,
          });
        }
        await Notifications.requestPermissionsAsync();
      } catch {
        // Notifications are best-effort; the badge still works without permission.
      }
    })();
  }, [user]);

  const refreshUnread = useCallback(async () => {
    if (!user) return;
    try {
      const page = await notificationService.list({ unread: true });
      const unread = page.data;
      setUnreadCount(page.meta?.total ?? unread.length);
      const fresh = unread.filter((n) => !seenIds.current.has(n.id));
      fresh.forEach((n) => seenIds.current.add(n.id));
      // First load only primes the seen set — existing unread items are old news.
      if (primed.current) {
        for (const n of fresh.slice(0, 5)) {
          void pushLocal(n).catch(() => {});
        }
      }
      primed.current = true;
    } catch {
      // Indicator is best-effort; the Notifications screen surfaces real errors.
    }
  }, [user]);

  useEffect(() => {
    if (!user) {
      setUnreadCount(0);
      seenIds.current.clear();
      primed.current = false;
      return;
    }
    void refreshUnread();
    const timer = setInterval(refreshUnread, POLL_INTERVAL_MS);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshUnread();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [user, refreshUnread]);

  return <NotificationContext.Provider value={{ unreadCount, refreshUnread }}>{children}</NotificationContext.Provider>;
}

export function useNotifications() {
  return useContext(NotificationContext);
}
