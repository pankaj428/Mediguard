import { useCallback, useEffect, useRef, useState } from 'react';
import type { AlertItem, NotificationSettings } from '../types';

const NOTIFIED_STORAGE_KEY = 'mediguard_notified_alert_ids';

function getNotifiedSet(): Set<number> {
  try {
    const raw = localStorage.getItem(NOTIFIED_STORAGE_KEY);
    if (!raw) return new Set();
    return new Set(JSON.parse(raw) as number[]);
  } catch {
    return new Set();
  }
}

function saveNotifiedSet(set: Set<number>): void {
  try {
    localStorage.setItem(NOTIFIED_STORAGE_KEY, JSON.stringify(Array.from(set).slice(-100)));
  } catch {
    // Ignore storage quota errors
  }
}

export interface NotificationToast {
  id: string;
  alertId?: number;
  title: string;
  message: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  compartmentCode?: string;
}

export function triggerOsNotification(title: string, body: string): boolean {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission === 'granted') {
    new Notification(title, { body });
    return true;
  }
  return false;
}

export function useNotifications(
  alerts: AlertItem[],
  settings: NotificationSettings | null
) {
  const notifiedRef = useRef<Set<number>>(getNotifiedSet());
  const [toasts, setToasts] = useState<NotificationToast[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback((toast: Omit<NotificationToast, 'id'>) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [{ ...toast, id }, ...prev].slice(0, 3));
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 8000);
  }, []);

  const sendTestNotification = useCallback(() => {
    const title = 'MediGuard Expiry Alert';
    const message = 'Warning! Amoxicillin 500mg (COMP-B) is expiring in 5 days.';
    triggerOsNotification(title, message);
    pushToast({
      title,
      message,
      severity: 'WARNING',
      compartmentCode: 'COMP-B',
    });
  }, [pushToast]);

  useEffect(() => {
    if (!settings) return;
    const unacknowledged = alerts.filter((a) => !a.acknowledgedAt);
    const fresh = unacknowledged.filter((a) => !notifiedRef.current.has(a.id));
    if (fresh.length === 0) return;

    const latest = fresh[0];
    if (settings.browserPushEnabled) {
      triggerOsNotification('MediGuard Expiry Alert', latest.message);
    }

    pushToast({
      alertId: latest.id,
      title: latest.severity === 'CRITICAL' ? 'Medicine Expiry Alert' : 'Medicine Reminder',
      message: latest.message,
      severity: latest.severity,
      compartmentCode: latest.compartmentCode,
    });

    for (const a of fresh) {
      notifiedRef.current.add(a.id);
    }
    saveNotifiedSet(notifiedRef.current);
  }, [alerts, settings, pushToast]);

  return { toasts, dismissToast, sendTestNotification };
}
