import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Settings as SettingsIcon,
  Bell,
  Sun,
  Moon,
  CheckCircle2,
  Download,
  Upload,
  History,
  Trash2,
  RotateCcw,
  HardDrive,
  AlertTriangle,
  BookmarkPlus,
} from 'lucide-react';
import { NotificationSettings, AuditLog } from '../types';
import {
  RecoverySnapshot,
  getSettingsFromIndexedDb,
  saveSettingsToIndexedDb,
  listRecoverySnapshots,
  deleteRecoverySnapshot,
} from '../storage/indexedDb';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  isDarkMode: boolean;
  onToggleTheme: () => void;
  onResetSeed: () => void;
  onSettingsSaved?: () => void;
  onExportBackup: () => Promise<void>;
  onImportBackup: (rawJson: string) => Promise<{ productCount: number }>;
  onCreateSnapshot: (label?: string) => Promise<void>;
  onRestoreSnapshot: (snapshotId: string) => Promise<void>;
  onRequestBrowserNotifications: () => Promise<void>;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  isDarkMode,
  onToggleTheme,
  onResetSeed,
  onSettingsSaved,
  onExportBackup,
  onImportBackup,
  onCreateSnapshot,
  onRestoreSnapshot,
  onRequestBrowserNotifications,
}) => {
  const [settings, setSettings] = useState<NotificationSettings>({
    enabled: true,
    notificationTime: '08:00',
    expiryDayEnabled: true,
    postExpiryEnabled: true,
    remindDaysBefore: 5,
    customIntervalDays: 10,
  });

  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [snapshots, setSnapshots] = useState<RecoverySnapshot[]>([]);
  const [showLogs, setShowLogs] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [backupMessage, setBackupMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notificationPerm, setNotificationPerm] = useState<string>('default');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const refreshLocalLists = async () => {
    try {
      const snaps = await listRecoverySnapshots();
      setSnapshots(snaps);
    } catch {
      setSnapshots([]);
    }
  };

  useEffect(() => {
    if (!isOpen) return;

    setBackupMessage(null);
    if (typeof window !== 'undefined' && 'Notification' in window) {
      setNotificationPerm(window.Notification.permission);
    } else {
      setNotificationPerm('unsupported');
    }

    getSettingsFromIndexedDb()
      .then((localSettings) => setSettings(localSettings))
      .catch(() => {});

    fetch('/api/settings')
      .then((res) => res.json())
      .then((data) => {
        if (data.settings) setSettings(data.settings);
      })
      .catch(() => {});

    fetch('/api/audit-logs')
      .then((res) => res.json())
      .then((data) => {
        if (data.logs) setAuditLogs(data.logs);
      })
      .catch(() => {});

    refreshLocalLists();
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSaveSettings = async () => {
    try {
      await saveSettingsToIndexedDb(settings);
      await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      }).catch(() => {});
      onSettingsSaved?.();
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 2000);
    } catch (e) {
      console.error(e);
    }
  };

  const handleExportClick = async () => {
    setBusyAction('export');
    setBackupMessage(null);
    try {
      await onExportBackup();
      setBackupMessage({ type: 'success', text: 'JSON backup downloaded successfully.' });
    } catch (err: any) {
      setBackupMessage({ type: 'error', text: err?.message || 'Failed to export JSON backup.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setBusyAction('import');
    setBackupMessage(null);
    try {
      const text = await file.text();
      const res = await onImportBackup(text);
      await refreshLocalLists();
      setBackupMessage({
        type: 'success',
        text: `Imported ${res.productCount} product(s) from JSON backup. Previous state saved as a recovery snapshot.`,
      });
    } catch (err: any) {
      setBackupMessage({ type: 'error', text: err?.message || 'Failed to import JSON backup.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateManualSnapshot = async () => {
    setBusyAction('snapshot');
    setBackupMessage(null);
    try {
      await onCreateSnapshot(`Manual checkpoint (${new Date().toLocaleTimeString()})`);
      await refreshLocalLists();
      setBackupMessage({ type: 'success', text: 'Recovery snapshot saved to IndexedDB.' });
    } catch (err: any) {
      setBackupMessage({ type: 'error', text: err?.message || 'Failed to create recovery snapshot.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRestoreSnap = async (snap: RecoverySnapshot) => {
    setBusyAction(`restore-${snap.id}`);
    setBackupMessage(null);
    try {
      await onRestoreSnapshot(snap.id);
      await refreshLocalLists();
      setBackupMessage({
        type: 'success',
        text: `Restored ${snap.productCount} product(s) from "${snap.label}".`,
      });
    } catch (err: any) {
      setBackupMessage({ type: 'error', text: err?.message || 'Failed to restore recovery snapshot.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteSnap = async (snapId: string) => {
    await deleteRecoverySnapshot(snapId);
    await refreshLocalLists();
  };

  const handleEnableNotifications = async () => {
    await onRequestBrowserNotifications();
    if (typeof window !== 'undefined' && 'Notification' in window) {
      setNotificationPerm(window.Notification.permission);
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <div className="p-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300">
              <SettingsIcon className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-bold text-zinc-900 dark:text-zinc-100 text-base">
                ExpiryBox Settings
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Reminders, IndexedDB recovery snapshots & JSON backups
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-xl text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-6 flex-1 text-sm">
          {/* Appearance Section */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Appearance
            </h3>
            <div className="flex items-center justify-between p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-700/60">
              <div className="flex items-center space-x-3">
                {isDarkMode ? (
                  <Moon className="w-5 h-5 text-indigo-400" />
                ) : (
                  <Sun className="w-5 h-5 text-amber-500" />
                )}
                <div>
                  <span className="font-semibold text-zinc-900 dark:text-zinc-100 block">
                    Dark Mode
                  </span>
                  <span className="text-xs text-zinc-500 dark:text-zinc-400">
                    {isDarkMode ? 'Currently using dark theme' : 'Currently using light theme'}
                  </span>
                </div>
              </div>
              <button
                onClick={onToggleTheme}
                className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 font-semibold text-xs text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
              >
                Switch to {isDarkMode ? 'Light' : 'Dark'}
              </button>
            </div>
          </div>

          {/* Browser Notifications */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Browser Notifications
            </h3>
            <div className="flex items-center justify-between p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-700/60 gap-3">
              <div className="flex items-center space-x-3">
                <Bell className="w-5 h-5 text-emerald-500 shrink-0" />
                <div>
                  <span className="font-semibold text-zinc-900 dark:text-zinc-100 block">
                    Desktop / Browser Alerts
                  </span>
                  <span className="text-xs text-zinc-500 dark:text-zinc-400">
                    {notificationPerm === 'granted'
                      ? 'Active — due reminders trigger native browser notifications automatically.'
                      : notificationPerm === 'denied'
                      ? 'Blocked in browser settings — allow site notifications to enable.'
                      : notificationPerm === 'unsupported'
                      ? 'Notifications API is unavailable in this browser.'
                      : 'Allow browser notifications for automatic 5-day expiry alerts.'}
                  </span>
                </div>
              </div>
              {notificationPerm !== 'unsupported' && notificationPerm !== 'denied' && (
                <button
                  onClick={handleEnableNotifications}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs shrink-0 transition-colors cursor-pointer"
                >
                  {notificationPerm === 'granted' ? 'Test Alert' : 'Enable'}
                </button>
              )}
            </div>
          </div>

          {/* Notification Settings */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              5-Day Reminder Engine Configuration
            </h3>

            <div className="space-y-2">
              <label className="flex items-center justify-between p-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-700/60 cursor-pointer">
                <div>
                  <span className="font-semibold text-zinc-900 dark:text-zinc-100 block">
                    Automated Notifications
                  </span>
                  <span className="text-xs text-zinc-500 dark:text-zinc-400">
                    Send daily alerts during the 5-day expiry window
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={settings.enabled}
                  onChange={(e) => setSettings({ ...settings, enabled: e.target.checked })}
                  className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
                />
              </label>

              <div className="flex items-center justify-between p-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-700/60">
                <div>
                  <span className="font-semibold text-zinc-900 dark:text-zinc-100 block">
                    Custom Advance Reminder Interval
                  </span>
                  <span className="text-xs text-zinc-500 dark:text-zinc-400">
                    Notify once X days before expiry (e.g. 10, 15, or 30 days)
                  </span>
                </div>
                <select
                  value={settings.customIntervalDays || 10}
                  onChange={(e) => setSettings({ ...settings, customIntervalDays: parseInt(e.target.value, 10) || 10 })}
                  className="px-2.5 py-1 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 font-semibold text-xs"
                >
                  <option value={7}>7 days before</option>
                  <option value={10}>10 days before</option>
                  <option value={15}>15 days before</option>
                  <option value={30}>30 days before</option>
                  <option value={60}>60 days before</option>
                </select>
              </div>

              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-900 dark:text-emerald-200">
                <strong>Mandatory 5-Day Window:</strong> Daily reminders during the final 5 days before expiry (5, 4, 3, 2, 1, and expiry day) remain active automatically.
              </div>

              <label className="flex items-center justify-between p-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-700/60 cursor-pointer">
                <div>
                  <span className="font-semibold text-zinc-900 dark:text-zinc-100 block">
                    Expiry-Day Urgent Alert
                  </span>
                  <span className="text-xs text-zinc-500 dark:text-zinc-400">
                    Send high-priority warning on the exact expiry day
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={settings.expiryDayEnabled}
                  onChange={(e) => setSettings({ ...settings, expiryDayEnabled: e.target.checked })}
                  className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
                />
              </label>

              <label className="flex items-center justify-between p-3 rounded-xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-700/60 cursor-pointer">
                <div>
                  <span className="font-semibold text-zinc-900 dark:text-zinc-100 block">
                    Post-Expiry Followup
                  </span>
                  <span className="text-xs text-zinc-500 dark:text-zinc-400">
                    Alert if an item expired yesterday to prompt disposal
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={settings.postExpiryEnabled}
                  onChange={(e) => setSettings({ ...settings, postExpiryEnabled: e.target.checked })}
                  className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
                />
              </label>
            </div>

            <button
              onClick={handleSaveSettings}
              className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center space-x-1.5 shadow-sm transition-colors cursor-pointer"
            >
              {savedSuccess ? (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Settings Saved!</span>
                </>
              ) : (
                <span>Save Notification Settings</span>
              )}
            </button>
          </div>

          {/* JSON Backup & Restore + IndexedDB Recovery Snapshots */}
          <div className="space-y-3 pt-1">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 flex items-center space-x-1.5">
                <HardDrive className="w-3.5 h-3.5 text-emerald-500" />
                <span>JSON Backup & Recovery Snapshots (IndexedDB)</span>
              </h3>
            </div>

            {backupMessage && (
              <div
                className={`p-3 rounded-xl border text-xs flex items-start space-x-2 ${
                  backupMessage.type === 'success'
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                    : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                }`}
              >
                {backupMessage.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>{backupMessage.text}</span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handleExportClick}
                disabled={busyAction !== null}
                className="flex items-center justify-center space-x-1.5 py-2.5 px-3 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 font-bold text-xs hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{busyAction === 'export' ? 'Exporting...' : 'Export JSON Backup'}</span>
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={busyAction !== null}
                className="flex items-center justify-center space-x-1.5 py-2.5 px-3 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-800 dark:text-zinc-100 font-bold text-xs hover:bg-zinc-50 dark:hover:bg-zinc-700 disabled:opacity-50 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{busyAction === 'import' ? 'Importing...' : 'Import JSON Backup'}</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleImportFile}
                className="hidden"
              />
            </div>

            <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-700/60 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="font-semibold text-zinc-900 dark:text-zinc-100 text-xs flex items-center space-x-1.5">
                    <History className="w-3.5 h-3.5 text-emerald-500" />
                    <span>Recovery Snapshots ({snapshots.length})</span>
                  </span>
                  <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block mt-0.5">
                    Saved locally in IndexedDB to recover after refreshes or accidental resets.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleCreateManualSnapshot}
                  disabled={busyAction !== null}
                  className="inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] shrink-0 cursor-pointer"
                >
                  <BookmarkPlus className="w-3.5 h-3.5" />
                  <span>{busyAction === 'snapshot' ? 'Saving...' : 'Save Snapshot'}</span>
                </button>
              </div>

              {snapshots.length === 0 ? (
                <p className="text-xs text-zinc-400 dark:text-zinc-500 italic">
                  No snapshots recorded yet. Snapshots are saved automatically as you add or edit products.
                </p>
              ) : (
                <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                  {snapshots.map((snap) => (
                    <div
                      key={snap.id}
                      className="p-2.5 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700/70 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center space-x-1.5">
                          <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                            {snap.label}
                          </span>
                          <span className="px-1.5 py-0.2 rounded bg-zinc-100 dark:bg-zinc-800 text-[10px] font-medium text-zinc-600 dark:text-zinc-300 uppercase">
                            {snap.reason.replace('_', ' ')}
                          </span>
                        </div>
                        <span className="text-[10px] text-zinc-500 dark:text-zinc-400 block">
                          {snap.productCount} products • {new Date(snap.createdAt).toLocaleString()}
                        </span>
                      </div>

                      <div className="flex items-center space-x-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleRestoreSnap(snap)}
                          disabled={busyAction !== null}
                          className="inline-flex items-center space-x-1 px-2 py-1 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[11px] font-bold hover:bg-emerald-100 cursor-pointer"
                          title="Restore this snapshot"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Restore</span>
                        </button>
                        {snap.id !== 'auto-latest' && (
                          <button
                            type="button"
                            onClick={() => handleDeleteSnap(snap.id)}
                            className="p-1 rounded-md text-zinc-400 hover:text-rose-500 cursor-pointer"
                            title="Delete snapshot"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Demo Data & Testing Reset */}
          <div className="space-y-3 pt-1">
            <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Demo Data & System Reset
            </h3>
            <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-700/60 flex items-center justify-between gap-2">
              <div>
                <span className="font-semibold text-zinc-900 dark:text-zinc-100 block">
                  Reload Demo Products
                </span>
                <span className="text-xs text-zinc-500 dark:text-zinc-400">
                  Milk (tomorrow), Bread (3d), Cream (5d), Dog Food (12d), Tomatoes (expired)
                </span>
              </div>
              <button
                onClick={() => {
                  onResetSeed();
                  onClose();
                }}
                className="px-3 py-1.5 rounded-lg bg-zinc-200 dark:bg-zinc-700 hover:bg-zinc-300 dark:hover:bg-zinc-600 text-zinc-800 dark:text-zinc-200 font-bold text-xs transition-colors shrink-0 cursor-pointer"
              >
                Reset Demo
              </button>
            </div>
          </div>

          {/* Audit Logs Viewer */}
          <div className="space-y-3 pt-1">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                Audit Trail ({auditLogs.length} events)
              </h3>
              <button
                onClick={() => setShowLogs(!showLogs)}
                className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
              >
                {showLogs ? 'Hide Logs' : 'View Audit Logs'}
              </button>
            </div>

            {showLogs && (
              <div className="p-3 rounded-xl bg-zinc-900 text-zinc-200 font-mono text-[11px] max-h-48 overflow-y-auto space-y-1.5 border border-zinc-800">
                {auditLogs.map((log) => (
                  <div key={log.id} className="border-b border-zinc-800/80 pb-1">
                    <span className="text-emerald-400 font-bold">[{log.action}]</span>{' '}
                    <span className="text-zinc-400">{log.description}</span>
                    <span className="text-zinc-600 block text-[9px]">{log.createdAt}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
