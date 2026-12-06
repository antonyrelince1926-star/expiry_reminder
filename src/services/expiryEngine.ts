import { NotificationItem, NotificationSettings, Product } from '../types';

export interface ExpiryComputationResult {
  daysRemaining: number;
  status: Product['status'];
  displayText: string;
}

export function formatIsoDateLocal(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function computeDaysUntilExpiry(expiryDateStr: string, referenceDate: Date = new Date()): number {
  const today = new Date(referenceDate);
  today.setHours(0, 0, 0, 0);

  const [year, month, day] = expiryDateStr.split('-').map(Number);
  if (!year || !month || !day) return 0;

  const exp = new Date(year, month - 1, day);
  exp.setHours(0, 0, 0, 0);

  return Math.round((exp.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

export function computeExpiryStatus(
  expiryDateStr: string,
  currentStatus?: Product['status'],
  referenceDate: Date = new Date()
): ExpiryComputationResult {
  const daysRemaining = computeDaysUntilExpiry(expiryDateStr, referenceDate);

  let displayText = `Expires in ${daysRemaining} days.`;
  let status: Product['status'] = 'ACTIVE';

  if (daysRemaining < 0) {
    status = 'EXPIRED';
    const absDays = Math.abs(daysRemaining);
    displayText = absDays === 1 ? 'Expired yesterday.' : `Expired ${absDays} days ago.`;
  } else if (daysRemaining === 0) {
    status = 'EXPIRING_TODAY';
    displayText = 'Expires today!';
  } else if (daysRemaining === 1) {
    status = 'EXPIRING_TOMORROW';
    displayText = 'Expires tomorrow.';
  } else if (daysRemaining <= 5) {
    status = 'EXPIRING_SOON';
    displayText = `Expires in ${daysRemaining} days.`;
  }

  if (currentStatus === 'CONSUMED' || currentStatus === 'DISCARDED') {
    status = currentStatus;
  }

  return { daysRemaining, status, displayText };
}

export function enrichProductWithExpiry(product: Product, referenceDate: Date = new Date()): Product {
  const calc = computeExpiryStatus(product.expiryDate, product.status, referenceDate);
  return {
    ...product,
    status: calc.status,
    daysUntilExpiry: calc.daysRemaining,
    expiryDisplayText: calc.displayText,
  };
}

export function evaluateReminders(
  products: Product[],
  settings: NotificationSettings,
  existingNotifications: NotificationItem[] = [],
  referenceDate: Date = new Date()
): NotificationItem[] {
  const todayStr = formatIsoDateLocal(referenceDate);
  const merged = [...existingNotifications];

  if (!settings.enabled) {
    return merged;
  }

  const existingKeys = new Set(
    existingNotifications.map((n) => `${n.productId}:${n.notificationDate}:${n.notificationType}`)
  );

  for (const product of products) {
    if (product.status === 'CONSUMED' || product.status === 'DISCARDED') {
      continue;
    }

    const daysRemaining = computeDaysUntilExpiry(product.expiryDate, referenceDate);
    let notifType: NotificationItem['notificationType'] | null = null;
    let message = '';

    if (daysRemaining === 5) {
      notifType = 'EXPIRING_IN_5_DAYS';
      message = `${product.productName} expires in 5 days.`;
    } else if (daysRemaining === 4) {
      notifType = 'EXPIRING_IN_4_DAYS';
      message = `${product.productName} expires in 4 days.`;
    } else if (daysRemaining === 3) {
      notifType = 'EXPIRING_IN_3_DAYS';
      message = `${product.productName} expires in 3 days.`;
    } else if (daysRemaining === 2) {
      notifType = 'EXPIRING_IN_2_DAYS';
      message = `${product.productName} expires in 2 days.`;
    } else if (daysRemaining === 1) {
      notifType = 'EXPIRING_TOMORROW';
      message = `${product.productName} expires tomorrow.`;
    } else if (daysRemaining === 0 && settings.expiryDayEnabled) {
      notifType = 'EXPIRING_TODAY';
      message = `${product.productName} expires today!`;
    } else if (daysRemaining === -1 && settings.postExpiryEnabled) {
      notifType = 'EXPIRED';
      message = `${product.productName} expired yesterday.`;
    } else if (settings.customIntervalDays > 5 && daysRemaining === settings.customIntervalDays) {
      notifType = 'EXPIRING_IN_5_DAYS';
      message = `${product.productName} expires in ${daysRemaining} days (advance reminder).`;
    }

    if (!notifType) continue;

    const dedupKey = `${product.id}:${todayStr}:${notifType}`;
    if (!existingKeys.has(dedupKey)) {
      existingKeys.add(dedupKey);
      merged.unshift({
        id: `local-notif-${product.id}-${todayStr}-${notifType}`,
        userId: product.userId || '1',
        productId: product.id,
        productName: product.productName,
        notificationDate: todayStr,
        notificationType: notifType,
        message,
        isRead: false,
        sent: true,
        createdAt: new Date().toISOString(),
      });
    }
  }

  return merged;
}

export async function dispatchDueBrowserNotifications(
  notifications: NotificationItem[],
  settings: NotificationSettings,
  alreadyNotifiedKeys: Set<string>,
  markNotified: (key: string) => Promise<void>
): Promise<number> {
  if (
    typeof window === 'undefined' ||
    !('Notification' in window) ||
    window.Notification.permission !== 'granted' ||
    !settings.enabled
  ) {
    return 0;
  }

  const todayStr = formatIsoDateLocal();
  let dispatched = 0;

  for (const notif of notifications) {
    if (notif.isRead || notif.notificationDate !== todayStr) continue;
    const key = `${notif.productId}:${notif.notificationDate}:${notif.notificationType}`;
    if (alreadyNotifiedKeys.has(key)) continue;

    try {
      new window.Notification(`ExpiryBox Alert: ${notif.productName}`, {
        body: notif.message,
        tag: key,
      });
      await markNotified(key);
      alreadyNotifiedKeys.add(key);
      dispatched++;
    } catch {
      // Ignore Notification constructor failures in restricted contexts
    }
  }

  return dispatched;
}

export async function requestBrowserNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  const permission = await window.Notification.requestPermission();
  if (permission === 'granted') {
    try {
      new window.Notification('ExpiryBox Reminders Enabled', {
        body: 'You will receive 5-day expiry alerts directly in your browser.',
      });
    } catch {
      // ignore
    }
  }
  return permission;
}
