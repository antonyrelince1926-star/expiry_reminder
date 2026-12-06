import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Navbar } from './components/Navbar';
import { BottomNav } from './components/BottomNav';
import { DashboardView } from './components/DashboardView';
import { ProductsView } from './components/ProductsView';
import { UseSoonView } from './components/UseSoonView';
import { AddProductModal } from './components/AddProductModal';
import { ScanModal } from './components/ScanModal';
import { DatabaseViewerModal } from './components/DatabaseViewerModal';
import { ProductDetailModal } from './components/ProductDetailModal';
import { NotificationsModal } from './components/NotificationsModal';
import { SettingsModal } from './components/SettingsModal';
import { EditProductModal } from './components/EditProductModal';
import { Product, NotificationItem, NotificationSettings } from './types';
import { WifiOff } from 'lucide-react';
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  getAllProductsFromIndexedDb,
  saveProductsToIndexedDb,
  upsertProductInIndexedDb,
  deleteProductFromIndexedDb,
  getAllNotificationsFromIndexedDb,
  saveNotificationsToIndexedDb,
  getSettingsFromIndexedDb,
  saveSettingsToIndexedDb,
  createRecoverySnapshot,
  listRecoverySnapshots,
  getRecoverySnapshotById,
  buildBackupPayload,
  parseAndValidateBackupJson,
  getNotifiedKeysFromIndexedDb,
  markBrowserNotifiedInIndexedDb,
} from './storage/indexedDb';
import {
  computeExpiryStatus,
  enrichProductWithExpiry,
  evaluateReminders,
  dispatchDueBrowserNotifications,
  requestBrowserNotificationPermission,
} from './services/expiryEngine';

export default function App() {
  const [currentView, setCurrentView] = useState<'dashboard' | 'products' | 'usesoon' | 'settings'>('dashboard');
  const [products, setProducts] = useState<Product[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine);

  const productsRef = useRef<Product[]>([]);
  const notificationsRef = useRef<NotificationItem[]>([]);
  const settingsRef = useRef<NotificationSettings>({ ...DEFAULT_NOTIFICATION_SETTINGS });

  useEffect(() => {
    productsRef.current = products;
  }, [products]);

  useEffect(() => {
    notificationsRef.current = notifications;
  }, [notifications]);

  // Modals state
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [isScanOpen, setIsScanOpen] = useState(false);
  const [isDatabaseOpen, setIsDatabaseOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);

  // Dark Mode Theme
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    const saved = localStorage.getItem('expirybox_theme');
    if (saved) return saved === 'dark';
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
      localStorage.setItem('expirybox_theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('expirybox_theme', 'light');
    }
  }, [isDarkMode]);

  const toggleTheme = () => setIsDarkMode((prev) => !prev);

  // Online / Offline Detection
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Helper to apply state locally via Expiry Engine + IndexedDB + Browser Notifications
  const applyLocalEngineAndPersist = useCallback(
    async (
      rawProducts: Product[],
      rawNotifications: NotificationItem[],
      settings: NotificationSettings,
      updateAutoCheckpoint = false
    ) => {
      const enrichedProducts = rawProducts
        .map((p) => enrichProductWithExpiry(p))
        .sort((a, b) => new Date(a.expiryDate).getTime() - new Date(b.expiryDate).getTime());

      const evaluatedNotifications = evaluateReminders(enrichedProducts, settings, rawNotifications);
      settingsRef.current = settings;

      setProducts(enrichedProducts);
      setNotifications(evaluatedNotifications);
      setUnreadCount(evaluatedNotifications.filter((n) => !n.isRead).length);

      await Promise.all([
        saveProductsToIndexedDb(enrichedProducts),
        saveNotificationsToIndexedDb(evaluatedNotifications),
        saveSettingsToIndexedDb(settings),
      ]);

      if (updateAutoCheckpoint) {
        await createRecoverySnapshot(
          'Auto-Recovery Checkpoint',
          'auto',
          {
            products: enrichedProducts,
            notifications: evaluatedNotifications,
            settings,
          },
          'auto-latest'
        );
      }

      const notifiedKeys = await getNotifiedKeysFromIndexedDb();
      await dispatchDueBrowserNotifications(
        evaluatedNotifications,
        settings,
        notifiedKeys,
        markBrowserNotifiedInIndexedDb
      );

      return { enrichedProducts, evaluatedNotifications };
    },
    []
  );

  // Instant IndexedDB hydration before network sync completes
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [idbProducts, idbNotifications, idbSettings] = await Promise.all([
          getAllProductsFromIndexedDb(),
          getAllNotificationsFromIndexedDb(),
          getSettingsFromIndexedDb(),
        ]);
        if (!active || idbProducts.length === 0) return;

        const enriched = idbProducts
          .map((p) => enrichProductWithExpiry(p))
          .sort((a, b) => new Date(a.expiryDate).getTime() - new Date(b.expiryDate).getTime());
        const evaluated = evaluateReminders(enriched, idbSettings, idbNotifications);

        settingsRef.current = idbSettings;
        setProducts(enriched);
        setNotifications(evaluated);
        setUnreadCount(evaluated.filter((n) => !n.isRead).length);
        setLoading(false);
      } catch {
        // Ignore IndexedDB warm-hydration errors
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Fetch Products & Notifications from server and synchronize with IndexedDB + ExpiryEngine
  const loadData = useCallback(
    async (retries = 2) => {
      try {
        const statusRes = await fetch('/api/db/status');
        const statusData = statusRes.ok ? await statusRes.json() : null;

        // Recover automatically into local_persistent server store if container started pristine
        if (statusData?.mode === 'local_persistent' && statusData?.isPristineSeed) {
          const [idbProducts, idbSettings, snapshots] = await Promise.all([
            getAllProductsFromIndexedDb(),
            getSettingsFromIndexedDb(),
            listRecoverySnapshots(),
          ]);

          const autoSnap = snapshots.find((s) => s.id === 'auto-latest') || snapshots[0];
          const restoreProducts = idbProducts.length > 0 ? idbProducts : autoSnap?.products;
          const restoreSettings = idbProducts.length > 0 ? idbSettings : autoSnap?.settings;

          if (restoreProducts && restoreProducts.length > 0) {
            await fetch('/api/local/restore', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                products: restoreProducts,
                notificationSettings: restoreSettings,
              }),
            });
          } else {
            try {
              const rawBackup = localStorage.getItem('expirybox_backup_v1');
              if (rawBackup) {
                const parsedBackup = JSON.parse(rawBackup);
                if (parsedBackup && Array.isArray(parsedBackup.products) && parsedBackup.products.length > 0) {
                  await fetch('/api/local/restore', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(parsedBackup),
                  });
                }
              }
            } catch {
              // ignore legacy localStorage parse failures
            }
          }
        }

        const [prodRes, notifRes, settingsRes] = await Promise.all([
          fetch('/api/products'),
          fetch('/api/notifications'),
          fetch('/api/settings'),
        ]);

        const serverProducts: Product[] = prodRes.ok
          ? (await prodRes.json()).products || []
          : await getAllProductsFromIndexedDb();
        const serverNotifications: NotificationItem[] = notifRes.ok
          ? (await notifRes.json()).notifications || []
          : await getAllNotificationsFromIndexedDb();
        const serverSettings: NotificationSettings = settingsRes.ok
          ? (await settingsRes.json()).settings || (await getSettingsFromIndexedDb())
          : await getSettingsFromIndexedDb();

        const refreshedStatusRes = await fetch('/api/db/status').catch(() => null);
        const refreshedStatus =
          refreshedStatusRes && refreshedStatusRes.ok ? await refreshedStatusRes.json() : statusData;

        const hasUserMutations =
          refreshedStatus?.mode === 'local_persistent' && !refreshedStatus?.isPristineSeed;

        const { enrichedProducts } = await applyLocalEngineAndPersist(
          serverProducts,
          serverNotifications,
          serverSettings,
          hasUserMutations
        );

        if (hasUserMutations) {
          try {
            const compactProducts = enrichedProducts.map((p) => ({
              ...p,
              imageUrl: p.imageUrl && p.imageUrl.length > 60000 ? '' : p.imageUrl,
            }));
            localStorage.setItem(
              'expirybox_backup_v1',
              JSON.stringify({
                products: compactProducts,
                notificationSettings: serverSettings,
                savedAt: new Date().toISOString(),
              })
            );
          } catch {
            // ignore localStorage quota limits; IndexedDB holds full copy
          }
        }

        setLoading(false);
      } catch {
        if (retries > 0) {
          setTimeout(() => loadData(retries - 1), 1000);
        } else {
          const [idbProducts, idbNotifications, idbSettings] = await Promise.all([
            getAllProductsFromIndexedDb(),
            getAllNotificationsFromIndexedDb(),
            getSettingsFromIndexedDb(),
          ]);
          await applyLocalEngineAndPersist(idbProducts, idbNotifications, idbSettings, false);
          setLoading(false);
        }
      }
    },
    [applyLocalEngineAndPersist]
  );

  useEffect(() => {
    loadData();
    const interval = setInterval(() => loadData(0), 30000);
    return () => clearInterval(interval);
  }, [loadData]);

  // Product Actions (Server + IndexedDB + Expiry Engine)
  const handleSaveProduct = async (productData: any) => {
    try {
      const res = await fetch('/api/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(productData),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.message || 'Failed to save product.');
      }
      if (json.product) {
        await upsertProductInIndexedDb(enrichProductWithExpiry(json.product));
      }
      await loadData(0);
    } catch (err: any) {
      if (!navigator.onLine) {
        const now = new Date().toISOString();
        const calc = computeExpiryStatus(productData.expiryDate);
        const offlineProduct = enrichProductWithExpiry({
          id: `offline-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          userId: '1',
          productName: String(productData.productName).trim(),
          brand: productData.brand || '',
          barcode: productData.barcode || '',
          category: productData.category || 'Other',
          packageSize: productData.packageSize || '1 unit',
          quantity: Math.max(1, Number(productData.quantity) || 1),
          unit: productData.unit || 'pcs',
          batchNumber: productData.batchNumber || '',
          manufacturingDate: productData.manufacturingDate || null,
          expiryDate: productData.expiryDate,
          expiryType: productData.expiryType || 'expiry',
          datePrecision: productData.datePrecision || 'DAY',
          source: productData.source || 'manual',
          notes: productData.notes || '',
          status: calc.status,
          confidenceScore: Number(productData.confidenceScore ?? 1),
          imageUrl: productData.imageUrl || '',
          daysUntilExpiry: calc.daysRemaining,
          expiryDisplayText: calc.displayText,
          createdAt: now,
          updatedAt: now,
        });
        await applyLocalEngineAndPersist(
          [...productsRef.current, offlineProduct],
          notificationsRef.current,
          settingsRef.current,
          true
        );
        return;
      }
      throw err;
    }
  };

  const handleIncrementExisting = async (productId: string) => {
    const res = await fetch(`/api/products/${productId}/increment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ delta: 1 }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(json?.message || 'Failed to increment quantity.');
    }
    await loadData(0);
  };

  const handleUpdateProduct = async (id: string, updatedData: Partial<Product>) => {
    const res = await fetch(`/api/products/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updatedData),
    });
    if (res.ok) {
      await loadData(0);
      if (selectedProduct && selectedProduct.id === id) {
        setSelectedProduct((prev) => (prev ? enrichProductWithExpiry({ ...prev, ...updatedData }) : null));
      }
    }
  };

  const handleUpdateStatus = async (id: string, status: Product['status']) => {
    const res = await fetch(`/api/products/${id}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      await loadData(0);
      if (selectedProduct && selectedProduct.id === id) {
        setSelectedProduct((prev) => (prev ? { ...prev, status } : null));
      }
    }
  };

  const handleDeleteProduct = async (id: string) => {
    const res = await fetch(`/api/products/${id}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      await deleteProductFromIndexedDb(id);
      await loadData(0);
      if (selectedProduct && selectedProduct.id === id) {
        setSelectedProduct(null);
      }
    }
  };

  const handleResetSeed = async () => {
    try {
      if (productsRef.current.length > 0) {
        await createRecoverySnapshot(
          `Safety snapshot before reset (${new Date().toLocaleTimeString()})`,
          'pre_reset',
          {
            products: productsRef.current,
            notifications: notificationsRef.current,
            settings: settingsRef.current,
          }
        );
      }
      localStorage.removeItem('expirybox_backup_v1');
      await saveProductsToIndexedDb([]);
      await fetch('/api/seed/reset', { method: 'POST' });
      await loadData(0);
    } catch (e) {
      console.error(e);
    }
  };

  // JSON Backup Export & Import + Recovery Snapshot Management
  const handleExportBackup = async () => {
    const payload = await buildBackupPayload({
      products: productsRef.current,
      notifications: notificationsRef.current,
      settings: settingsRef.current,
    });
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `expirybox-backup-${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const restoreStateToBackendAndIndexedDb = async (
    nextProducts: Product[],
    nextNotifications: NotificationItem[],
    nextSettings: NotificationSettings
  ) => {
    // Attempt server-side local_persistent restore first; if server is in another mode or already dirty, reset & restore cleanly
    const statusRes = await fetch('/api/db/status').catch(() => null);
    const statusJson = statusRes && statusRes.ok ? await statusRes.json() : null;

    if (statusJson?.mode === 'local_persistent') {
      await fetch('/api/seed/reset', { method: 'POST' });
      await fetch('/api/local/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          products: nextProducts,
          notificationSettings: nextSettings,
        }),
      });
    } else {
      await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nextSettings),
      }).catch(() => {});
    }

    await applyLocalEngineAndPersist(nextProducts, nextNotifications, nextSettings, true);
    await loadData(0);
  };

  const handleImportBackup = async (rawJson: string): Promise<{ productCount: number }> => {
    const parsed = parseAndValidateBackupJson(rawJson);

    if (productsRef.current.length > 0) {
      await createRecoverySnapshot(
        `Before JSON import (${new Date().toLocaleTimeString()})`,
        'pre_import',
        {
          products: productsRef.current,
          notifications: notificationsRef.current,
          settings: settingsRef.current,
        }
      );
    }

    await restoreStateToBackendAndIndexedDb(parsed.products, parsed.notifications, parsed.settings);
    return { productCount: parsed.products.length };
  };

  const handleCreateSnapshot = async (label?: string) => {
    await createRecoverySnapshot(
      label || `Manual snapshot (${new Date().toLocaleTimeString()})`,
      'manual',
      {
        products: productsRef.current,
        notifications: notificationsRef.current,
        settings: settingsRef.current,
      }
    );
  };

  const handleRestoreSnapshot = async (snapshotId: string) => {
    const snap = await getRecoverySnapshotById(snapshotId);
    if (!snap) {
      throw new Error('Recovery snapshot not found in IndexedDB.');
    }

    if (productsRef.current.length > 0) {
      await createRecoverySnapshot(
        `Before snapshot restore (${new Date().toLocaleTimeString()})`,
        'restore',
        {
          products: productsRef.current,
          notifications: notificationsRef.current,
          settings: settingsRef.current,
        }
      );
    }

    await restoreStateToBackendAndIndexedDb(snap.products, snap.notifications, snap.settings);
  };

  // Notification Actions
  const handleMarkAsRead = async (id: string) => {
    await fetch(`/api/notifications/${id}/read`, { method: 'POST' }).catch(() => {});
    const updated = notifications.map((n) => (n.id === id ? { ...n, isRead: true } : n));
    setNotifications(updated);
    setUnreadCount(updated.filter((n) => !n.isRead).length);
    await saveNotificationsToIndexedDb(updated);
  };

  const handleMarkAllAsRead = async () => {
    await fetch('/api/notifications/read-all', { method: 'POST' }).catch(() => {});
    const updated = notifications.map((n) => ({ ...n, isRead: true }));
    setNotifications(updated);
    setUnreadCount(0);
    await saveNotificationsToIndexedDb(updated);
  };

  const handleRequestBrowserNotifications = async () => {
    await requestBrowserNotificationPermission();
    const notifiedKeys = await getNotifiedKeysFromIndexedDb();
    await dispatchDueBrowserNotifications(
      notificationsRef.current,
      settingsRef.current,
      notifiedKeys,
      markBrowserNotifiedInIndexedDb
    );
  };

  const expiringCount = products.filter(
    (p) =>
      p.status !== 'CONSUMED' &&
      p.status !== 'DISCARDED' &&
      p.daysUntilExpiry >= 0 &&
      p.daysUntilExpiry <= 5
  ).length;

  return (
    <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 flex flex-col font-sans transition-colors">
      {/* Offline Banner */}
      {!isOnline && (
        <div className="bg-amber-600 text-white text-xs font-semibold px-4 py-2 flex items-center justify-center space-x-2">
          <WifiOff className="w-4 h-4" />
          <span>You are currently offline. Viewing products from IndexedDB storage.</span>
        </div>
      )}

      {/* Main Navbar */}
      <Navbar
        currentView={currentView}
        setCurrentView={(view) => {
          if (view === 'settings') {
            setIsSettingsOpen(true);
          } else {
            setCurrentView(view);
          }
        }}
        onOpenScan={() => setIsScanOpen(true)}
        onOpenAdd={() => setIsAddOpen(true)}
        onOpenDatabase={() => setIsDatabaseOpen(true)}
        onOpenNotifications={() => setIsNotificationsOpen(true)}
        unreadCount={unreadCount}
        isDarkMode={isDarkMode}
        onToggleTheme={toggleTheme}
        onResetSeed={handleResetSeed}
        expiringCount={expiringCount}
      />

      {/* Main View Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-20 md:pb-12">
        {loading ? (
          <div className="py-24 text-center space-y-3">
            <div className="w-10 h-10 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-zinc-500 dark:text-zinc-400 text-sm">
              Loading your freshness tracker...
            </p>
          </div>
        ) : (
          <div className="w-full">
            {currentView === 'dashboard' && (
              <div key="dashboard-view">
                <DashboardView
                  products={products}
                  onOpenScan={() => setIsScanOpen(true)}
                  onOpenAdd={() => setIsAddOpen(true)}
                  onSelectProduct={(p) => setSelectedProduct(p)}
                  onUpdateStatus={handleUpdateStatus}
                  onViewAllProducts={() => setCurrentView('products')}
                  onViewUseSoon={() => setCurrentView('usesoon')}
                />
              </div>
            )}

            {currentView === 'products' && (
              <div key="products-view">
                <ProductsView
                  products={products}
                  onSelectProduct={(p) => setSelectedProduct(p)}
                  onOpenScan={() => setIsScanOpen(true)}
                  onOpenAdd={() => setIsAddOpen(true)}
                  onUpdateStatus={handleUpdateStatus}
                />
              </div>
            )}

            {currentView === 'usesoon' && (
              <div key="usesoon-view">
                <UseSoonView
                  products={products}
                  onSelectProduct={(p) => setSelectedProduct(p)}
                  onUpdateStatus={handleUpdateStatus}
                  onOpenScan={() => setIsScanOpen(true)}
                  onOpenAdd={() => setIsAddOpen(true)}
                />
              </div>
            )}
          </div>
        )}
      </main>

      {/* Mobile Bottom Navigation */}
      <BottomNav
        currentView={currentView}
        setCurrentView={(view) => {
          if (view === 'settings') {
            setIsSettingsOpen(true);
          } else {
            setCurrentView(view);
          }
        }}
        onOpenScan={() => setIsScanOpen(true)}
        expiringCount={expiringCount}
      />

      {/* Scanner Modal (Barcode/QR + Gemini OCR) */}
      <ScanModal
        isOpen={isScanOpen}
        onClose={() => setIsScanOpen(false)}
        onSaveProduct={handleSaveProduct}
        onIncrementExisting={handleIncrementExisting}
        onViewExistingProduct={(p) => setSelectedProduct(p)}
        onSwitchToManual={() => {
          setIsScanOpen(false);
          setIsAddOpen(true);
        }}
        existingProducts={products}
      />

      {/* Manual Entry Modal */}
      <AddProductModal
        isOpen={isAddOpen}
        onClose={() => setIsAddOpen(false)}
        onSaveProduct={handleSaveProduct}
        onIncrementExisting={handleIncrementExisting}
        onViewExistingProduct={(p) => setSelectedProduct(p)}
        onSwitchToScan={() => {
          setIsAddOpen(false);
          setIsScanOpen(true);
        }}
      />

      <DatabaseViewerModal
        isOpen={isDatabaseOpen}
        onClose={() => setIsDatabaseOpen(false)}
      />

      <ProductDetailModal
        product={selectedProduct}
        onClose={() => setSelectedProduct(null)}
        onUpdateStatus={handleUpdateStatus}
        onDeleteProduct={handleDeleteProduct}
        onEditProduct={(prod) => setEditingProduct(prod)}
      />

      <EditProductModal
        product={editingProduct}
        onClose={() => setEditingProduct(null)}
        onUpdateProduct={handleUpdateProduct}
      />

      <NotificationsModal
        isOpen={isNotificationsOpen}
        onClose={() => setIsNotificationsOpen(false)}
        notifications={notifications}
        onMarkAsRead={handleMarkAsRead}
        onMarkAllAsRead={handleMarkAllAsRead}
        onRequestBrowserNotifications={handleRequestBrowserNotifications}
      />

      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        isDarkMode={isDarkMode}
        onToggleTheme={toggleTheme}
        onResetSeed={handleResetSeed}
        onSettingsSaved={() => loadData(0)}
        onExportBackup={handleExportBackup}
        onImportBackup={handleImportBackup}
        onCreateSnapshot={handleCreateSnapshot}
        onRestoreSnapshot={handleRestoreSnapshot}
        onRequestBrowserNotifications={handleRequestBrowserNotifications}
      />
    </div>
  );
}
