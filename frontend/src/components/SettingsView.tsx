import { useEffect, useState, type FormEvent } from 'react';
import { Bell, BellRing, Save, Wifi } from 'lucide-react';
import { api } from '../services/api';
import type { NotificationSettings } from '../types';

interface SettingsViewProps {
  settings: NotificationSettings;
  onSave: (updated: NotificationSettings) => Promise<void>;
  onTestNotification: () => void;
}

export function SettingsView({ settings, onSave, onTestNotification }: SettingsViewProps) {
  const [form, setForm] = useState<NotificationSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [permStatus, setPermStatus] = useState<string>(
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );
  const [wifiSsid, setWifiSsid] = useState('');
  const [wifiPassword, setWifiPassword] = useState('');
  const [wifiSaving, setWifiSaving] = useState(false);
  const [wifiMsg, setWifiMsg] = useState<string | null>(null);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSavedMsg(null);
    try {
      await onSave(form);
      setSavedMsg('Settings saved and synced to ESP32 cabinet.');
    } finally {
      setSaving(false);
    }
  }

  async function requestBrowserPermission() {
    if (typeof Notification === 'undefined') return;
    const perm = await Notification.requestPermission();
    setPermStatus(perm);
  }

  async function handleWifiUpdate() {
    if (!wifiSsid.trim()) return;
    setWifiSaving(true);
    setWifiMsg(null);
    try {
      const res = await api.updateCabinetWifi(wifiSsid.trim(), wifiPassword);
      setWifiMsg(res.message);
      setWifiPassword('');
    } catch (err) {
      setWifiMsg(err instanceof Error ? err.message : 'Failed to update Wi-Fi');
    } finally {
      setWifiSaving(false);
    }
  }

  async function handleOpenPortal() {
    setWifiSaving(true);
    setWifiMsg(null);
    try {
      await api.sendHardwareCommand('RESET_WIFI');
      setWifiMsg('Cabinet will open "MediGuard-Setup" hotspot within 3 seconds.');
    } catch (err) {
      setWifiMsg(err instanceof Error ? err.message : 'Failed to send reset command');
    } finally {
      setWifiSaving(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
    >
      <h2 className="text-base font-semibold text-slate-900">Reminder &amp; Cabinet Settings</h2>
      <p className="mt-1 text-xs text-slate-500">
        Configure expiry intervals, phone/browser notifications, and ESP32 LCD &amp; buzzer behavior.
      </p>

      {savedMsg && (
        <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
          {savedMsg}
        </div>
      )}

      <div className="mt-5 space-y-5">
        <div>
          <h3 className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">
            Expiry Reminder Intervals
          </h3>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {[
              { key: 'remind30Days', label: '30 days before expiry' },
              { key: 'remind7Days', label: '7 days before expiry' },
              { key: 'remind1Day', label: '1 day before expiry' },
              { key: 'remindOnExpiry', label: 'On expiry date' },
              { key: 'remindAfterExpiry', label: 'After expiry (Expired)' },
            ].map((item) => (
              <label
                key={item.key}
                className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
              >
                <span className="text-slate-700">{item.label}</span>
                <input
                  type="checkbox"
                  checked={Boolean(form[item.key as keyof NotificationSettings])}
                  onChange={(e) => setForm({ ...form, [item.key]: e.target.checked })}
                  className="h-4 w-4 accent-teal-600"
                />
              </label>
            ))}
          </div>
        </div>

        <div>
          <h3 className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">
            ESP32 Hardware &amp; Repeat Buzzer Controls
          </h3>
          <div className="space-y-2.5">
            <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm">
              <span className="text-slate-700">LCD Backlight ON</span>
              <input
                type="checkbox"
                checked={form.lcdBacklight}
                onChange={(e) => setForm({ ...form, lcdBacklight: e.target.checked })}
                className="h-4 w-4 accent-teal-600"
              />
            </label>

            <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm">
              <span className="text-slate-700">Show All Medicines Slideshow on LCD</span>
              <input
                type="checkbox"
                checked={form.lcdShowAllMedicines}
                onChange={(e) => setForm({ ...form, lcdShowAllMedicines: e.target.checked })}
                className="h-4 w-4 accent-teal-600"
              />
            </label>

            <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm">
              <span className="text-slate-700">Mute Cabinet Buzzer</span>
              <input
                type="checkbox"
                checked={form.buzzerMuted}
                onChange={(e) => setForm({ ...form, buzzerMuted: e.target.checked })}
                className="h-4 w-4 accent-teal-600"
              />
            </label>
          </div>

          <div className="mt-3">
            <label className="mb-1 block text-xs font-medium text-slate-600">
              LCD Slide Speed (sec)
            </label>
            <input
              type="number"
              min={2}
              max={30}
              value={form.lcdCycleSeconds}
              onChange={(e) => setForm({ ...form, lcdCycleSeconds: Number(e.target.value) || 4 })}
              className="w-32 rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>
        </div>

        <div>
          <h3 className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">
            Device &amp; Browser Notifications
          </h3>
          <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm">
            <span className="text-slate-700">Enable System / Browser Notifications</span>
            <input
              type="checkbox"
              checked={form.browserPushEnabled}
              onChange={(e) => setForm({ ...form, browserPushEnabled: e.target.checked })}
              className="h-4 w-4 accent-teal-600"
            />
          </label>

          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={requestBrowserPermission}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Bell className="h-3.5 w-3.5 text-teal-600" />
              Notification Permission: {permStatus}
            </button>

            <button
              type="button"
              onClick={onTestNotification}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <BellRing className="h-3.5 w-3.5 text-teal-600" />
              Send Test Notification
            </button>
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
        >
          <Save className="h-4 w-4" />
          {saving ? 'Saving...' : 'Save Settings'}
        </button>

        <div className="border-t border-slate-200 pt-5">
          <div className="flex items-center gap-2">
            <Wifi className="h-4 w-4 text-teal-600" />
            <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Cabinet Wi-Fi Settings (When Cabinet Is Online)
            </h3>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Switch your online smart cabinet to a new Wi-Fi network, or reopen the MediGuard-Setup portal.
          </p>

          {wifiMsg && (
            <div className="mt-3 rounded-xl border border-teal-200 bg-teal-50 px-3 py-2 text-xs text-teal-800">
              {wifiMsg}
            </div>
          )}

          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <input
              type="text"
              value={wifiSsid}
              onChange={(e) => setWifiSsid(e.target.value)}
              placeholder="New Wi-Fi / Hotspot Name"
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            />
            <input
              type="password"
              value={wifiPassword}
              onChange={(e) => setWifiPassword(e.target.value)}
              placeholder="Wi-Fi Password"
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={wifiSaving || !wifiSsid.trim()}
              onClick={handleWifiUpdate}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-900 disabled:opacity-50"
            >
              <Wifi className="h-3.5 w-3.5" />
              Switch Cabinet Wi-Fi
            </button>
            <button
              type="button"
              disabled={wifiSaving}
              onClick={handleOpenPortal}
              className="rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Reopen Setup Hotspot (MediGuard-Setup)
            </button>
          </div>
        </div>
      </div>
    </form>
  );
}
