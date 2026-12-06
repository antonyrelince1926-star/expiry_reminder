import { NotificationItem, NotificationSettings, Product } from '../types';

const DB_NAME = 'expirybox_client_db';
const DB_VERSION = 1;

const STORE_PRODUCTS = 'products';
const STORE_NOTIFICATIONS = 'notifications';
const STORE_SETTINGS = 'settings';
const STORE_SNAPSHOTS = 'snapshots';
const STORE_META = 'meta';

const SETTINGS_KEY = 'default';
const MAX_SNAPSHOTS = 15;

export interface RecoverySnapshot {
  id: string;
  label: string;
  reason: 'auto' | 'manual' | 'pre_import' | 'pre_reset' | 'restore';
  createdAt: string;
  productCount: number;
  products: Product[];
  notifications: NotificationItem[];
  settings: NotificationSettings;
}

export interface ExpiryBoxBackupPayload {
  app: 'ExpiryBox';
  schemaVersion: number;
  exportedAt: string;
  products: Product[];
  notifications: NotificationItem[];
  settings: NotificationSettings;
  snapshots?: RecoverySnapshot[];
}

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  enabled: true,
  notificationTime: '08:00',
  expiryDayEnabled: true,
  postExpiryEnabled: true,
  remindDaysBefore: 5,
  customIntervalDays: 10,
};

function isIndexedDbSupported(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function openDatabase(): Promise<IDBDatabase | null> {
  if (!isIndexedDbSupported()) {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_PRODUCTS)) {
          db.createObjectStore(STORE_PRODUCTS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_NOTIFICATIONS)) {
          db.createObjectStore(STORE_NOTIFICATIONS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
          db.createObjectStore(STORE_SETTINGS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
          db.createObjectStore(STORE_SNAPSHOTS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META, { keyPath: 'key' });
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        console.warn('[ExpiryBox IndexedDB] Open failed:', request.error);
        resolve(null);
      };
      request.onblocked = () => resolve(null);
    } catch (err) {
      console.warn('[ExpiryBox IndexedDB] Unavailable:', err);
      resolve(null);
    }
  });
}

async function readAllFromStore<T>(storeName: string): Promise<T[]> {
  const db = await openDatabase();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => resolve([]);
      tx.oncomplete = () => db.close();
      tx.onabort = () => db.close();
    } catch {
      db.close();
      resolve([]);
    }
  });
}

async function replaceStoreItems<T>(storeName: string, items: T[]): Promise<void> {
  const db = await openDatabase();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      store.clear();
      for (const item of items) {
        store.put(item);
      }
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

async function putRecord<T>(storeName: string, value: T): Promise<void> {
  const db = await openDatabase();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(value);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

async function getRecord<T>(storeName: string, key: IDBValidKey): Promise<T | null> {
  const db = await openDatabase();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
    } catch {
      db.close();
      resolve(null);
    }
  });
}

async function deleteRecord(storeName: string, key: IDBValidKey): Promise<void> {
  const db = await openDatabase();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function getAllProductsFromIndexedDb(): Promise<Product[]> {
  return readAllFromStore<Product>(STORE_PRODUCTS);
}

export async function saveProductsToIndexedDb(products: Product[]): Promise<void> {
  await replaceStoreItems(STORE_PRODUCTS, products);
  await setMetaValue('lastProductsSyncAt', new Date().toISOString());
}

export async function upsertProductInIndexedDb(product: Product): Promise<void> {
  await putRecord(STORE_PRODUCTS, product);
}

export async function deleteProductFromIndexedDb(id: string): Promise<void> {
  await deleteRecord(STORE_PRODUCTS, id);
}

export async function getAllNotificationsFromIndexedDb(): Promise<NotificationItem[]> {
  return readAllFromStore<NotificationItem>(STORE_NOTIFICATIONS);
}

export async function saveNotificationsToIndexedDb(notifications: NotificationItem[]): Promise<void> {
  await replaceStoreItems(STORE_NOTIFICATIONS, notifications);
}

export async function getSettingsFromIndexedDb(): Promise<NotificationSettings> {
  const record = await getRecord<{ id: string } & NotificationSettings>(STORE_SETTINGS, SETTINGS_KEY);
  if (!record) {
    return { ...DEFAULT_NOTIFICATION_SETTINGS };
  }
  const { id: _ignored, ...rest } = record;
  return {
    ...DEFAULT_NOTIFICATION_SETTINGS,
    ...rest,
  };
}

export async function saveSettingsToIndexedDb(settings: NotificationSettings): Promise<void> {
  await putRecord(STORE_SETTINGS, { id: SETTINGS_KEY, ...settings });
}

export async function setMetaValue(key: string, value: unknown): Promise<void> {
  await putRecord(STORE_META, { key, value, updatedAt: new Date().toISOString() });
}

export async function getMetaValue<T = unknown>(key: string): Promise<T | null> {
  const rec = await getRecord<{ key: string; value: T }>(STORE_META, key);
  return rec ? rec.value : null;
}

export async function getNotifiedKeysFromIndexedDb(): Promise<Set<string>> {
  const list = await getMetaValue<string[]>('browserNotifiedKeys');
  return new Set(Array.isArray(list) ? list : []);
}

export async function markBrowserNotifiedInIndexedDb(notificationKey: string): Promise<void> {
  const current = await getNotifiedKeysFromIndexedDb();
  current.add(notificationKey);
  const trimmed = Array.from(current).slice(-400);
  await setMetaValue('browserNotifiedKeys', trimmed);
}

export async function listRecoverySnapshots(): Promise<RecoverySnapshot[]> {
  const list = await readAllFromStore<RecoverySnapshot>(STORE_SNAPSHOTS);
  return list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export async function getRecoverySnapshotById(id: string): Promise<RecoverySnapshot | null> {
  return getRecord<RecoverySnapshot>(STORE_SNAPSHOTS, id);
}

export async function deleteRecoverySnapshot(id: string): Promise<void> {
  await deleteRecord(STORE_SNAPSHOTS, id);
}

export async function createRecoverySnapshot(
  label: string,
  reason: RecoverySnapshot['reason'],
  state: {
    products: Product[];
    notifications: NotificationItem[];
    settings: NotificationSettings;
  },
  fixedId?: string
): Promise<RecoverySnapshot> {
  const snapshot: RecoverySnapshot = {
    id: fixedId || `snap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    label,
    reason,
    createdAt: new Date().toISOString(),
    productCount: state.products.length,
    products: state.products.map((p) => ({
      ...p,
      imageUrl: p.imageUrl && p.imageUrl.length > 80000 ? '' : p.imageUrl,
    })),
    notifications: [...state.notifications],
    settings: { ...state.settings },
  };

  await putRecord(STORE_SNAPSHOTS, snapshot);

  // Prune old timestamped snapshots while keeping the rolling auto checkpoint
  const all = await listRecoverySnapshots();
  const timestamped = all.filter((s) => s.id !== 'auto-latest');
  if (timestamped.length > MAX_SNAPSHOTS) {
    for (const stale of timestamped.slice(MAX_SNAPSHOTS)) {
      await deleteRecoverySnapshot(stale.id);
    }
  }

  return snapshot;
}

export async function buildBackupPayload(currentState?: {
  products?: Product[];
  notifications?: NotificationItem[];
  settings?: NotificationSettings;
}): Promise<ExpiryBoxBackupPayload> {
  const [products, notifications, settings, snapshots] = await Promise.all([
    currentState?.products ? Promise.resolve(currentState.products) : getAllProductsFromIndexedDb(),
    currentState?.notifications ? Promise.resolve(currentState.notifications) : getAllNotificationsFromIndexedDb(),
    currentState?.settings ? Promise.resolve(currentState.settings) : getSettingsFromIndexedDb(),
    listRecoverySnapshots(),
  ]);

  return {
    app: 'ExpiryBox',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    products,
    notifications,
    settings,
    snapshots,
  };
}

export function parseAndValidateBackupJson(rawText: string): {
  products: Product[];
  notifications: NotificationItem[];
  settings: NotificationSettings;
  snapshots: RecoverySnapshot[];
} {
  let parsed: any;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Invalid JSON file. Please select a valid ExpiryBox backup JSON file.');
  }

  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.products)) {
    throw new Error('Unrecognized backup format: missing products array.');
  }

  const now = new Date().toISOString();
  const products: Product[] = parsed.products
    .filter(
      (p: any) =>
        p &&
        typeof p.productName === 'string' &&
        p.productName.trim().length > 0 &&
        typeof p.expiryDate === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(p.expiryDate)
    )
    .map((p: any, idx: number) => ({
      id: String(p.id || `imported-${Date.now()}-${idx}`),
      userId: String(p.userId || '1'),
      productName: String(p.productName).trim(),
      brand: String(p.brand || ''),
      barcode: String(p.barcode || ''),
      category: String(p.category || 'Other'),
      packageSize: String(p.packageSize || '1 unit'),
      quantity: Math.max(1, Number(p.quantity) || 1),
      unit: String(p.unit || 'pcs'),
      batchNumber: String(p.batchNumber || ''),
      manufacturingDate:
        p.manufacturingDate && /^\d{4}-\d{2}-\d{2}$/.test(String(p.manufacturingDate))
          ? String(p.manufacturingDate)
          : null,
      expiryDate: String(p.expiryDate),
      expiryType: ['expiry', 'use_by', 'best_before', 'unknown'].includes(p.expiryType) ? p.expiryType : 'expiry',
      datePrecision: ['DAY', 'MONTH', 'YEAR'].includes(p.datePrecision) ? p.datePrecision : 'DAY',
      source: ['barcode', 'camera', 'uploaded_image', 'manual', 'combined'].includes(p.source) ? p.source : 'manual',
      notes: String(p.notes || ''),
      status: [
        'ACTIVE',
        'EXPIRING_SOON',
        'EXPIRING_TODAY',
        'EXPIRING_TOMORROW',
        'EXPIRED',
        'CONSUMED',
        'DISCARDED',
      ].includes(p.status)
        ? p.status
        : 'ACTIVE',
      confidenceScore: Number(p.confidenceScore ?? 1),
      imageUrl: typeof p.imageUrl === 'string' ? p.imageUrl : '',
      daysUntilExpiry: Number(p.daysUntilExpiry ?? 0),
      expiryDisplayText: String(p.expiryDisplayText || ''),
      createdAt: String(p.createdAt || now),
      updatedAt: String(p.updatedAt || now),
    }));

  if (parsed.products.length > 0 && products.length === 0) {
    throw new Error('No valid products found in the selected backup file.');
  }

  const notifications: NotificationItem[] = Array.isArray(parsed.notifications) ? parsed.notifications : [];
  const settings: NotificationSettings = {
    ...DEFAULT_NOTIFICATION_SETTINGS,
    ...(parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : {}),
  };
  const snapshots: RecoverySnapshot[] = Array.isArray(parsed.snapshots) ? parsed.snapshots : [];

  return { products, notifications, settings, snapshots };
}

export async function clearIndexedDbData(preserveSnapshots = true): Promise<void> {
  await replaceStoreItems(STORE_PRODUCTS, []);
  await replaceStoreItems(STORE_NOTIFICATIONS, []);
  await saveSettingsToIndexedDb({ ...DEFAULT_NOTIFICATION_SETTINGS });
  if (!preserveSnapshots) {
    await replaceStoreItems(STORE_SNAPSHOTS, []);
  }
}

export async function getIndexedDbSummary(): Promise<{
  supported: boolean;
  productCount: number;
  snapshotCount: number;
  lastProductsSyncAt: string | null;
}> {
  const supported = isIndexedDbSupported();
  if (!supported) {
    return { supported: false, productCount: 0, snapshotCount: 0, lastProductsSyncAt: null };
  }
  const [products, snapshots, lastSync] = await Promise.all([
    getAllProductsFromIndexedDb(),
    listRecoverySnapshots(),
    getMetaValue<string>('lastProductsSyncAt'),
  ]);
  return {
    supported: true,
    productCount: products.length,
    snapshotCount: snapshots.length,
    lastProductsSyncAt: lastSync,
  };
}
