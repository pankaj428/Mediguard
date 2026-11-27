import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bell,
  Box,
  Cpu,
  LayoutDashboard,
  Lightbulb,
  LogOut,
  Pencil,
  Pill,
  Plus,
  ScanLine,
  Search,
  Settings,
  ShieldCheck,
  SkipForward,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { api, getStoredToken, setStoredToken } from './services/api';
import type {
  AlertItem,
  Compartment,
  DashboardSummary,
  ExpiryStatus,
  Medicine,
  NotificationSettings,
  User,
} from './types';
import { LoginView } from './components/LoginView';
import { MedicineModal } from './components/MedicineModal';
import { ScannerView } from './components/ScannerView';
import { AlertsView } from './components/AlertsView';
import { SettingsView } from './components/SettingsView';
import { useNotifications } from './hooks/useNotifications';

type Tab = 'dashboard' | 'medicines' | 'scanner' | 'alerts' | 'settings';

const VALID_TABS: Tab[] = ['dashboard', 'medicines', 'scanner', 'alerts', 'settings'];
const ACTIVE_TAB_KEY = 'mediguard_active_tab';

function getInitialTab(): Tab {
  if (typeof window !== 'undefined') {
    const hashTab = window.location.hash.replace('#', '') as Tab;
    if (VALID_TABS.includes(hashTab)) return hashTab;
    const saved = localStorage.getItem(ACTIVE_TAB_KEY) as Tab | null;
    if (saved && VALID_TABS.includes(saved)) return saved;
  }
  return 'dashboard';
}

function StatusBadge({ status, daysRemaining }: { status: ExpiryStatus; daysRemaining: number }) {
  if (status === 'EXPIRED') {
    return (
      <span className="inline-flex items-center rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-semibold text-rose-800">
        Expired ({Math.abs(daysRemaining)}d ago)
      </span>
    );
  }
  if (status === 'EXPIRING_SOON') {
    return (
      <span className="inline-flex items-center rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
        {daysRemaining === 0 ? 'Expires Today' : `Expiring in ${daysRemaining}d`}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
      Safe ({daysRemaining}d left)
    </span>
  );
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [activeTab, setActiveTabState] = useState<Tab>(getInitialTab);

  const setActiveTab = useCallback((tab: Tab) => {
    setActiveTabState(tab);
    localStorage.setItem(ACTIVE_TAB_KEY, tab);
    if (window.location.hash !== `#${tab}`) {
      window.history.replaceState(null, '', `#${tab}`);
    }
  }, []);

  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [compartments, setCompartments] = useState<Compartment[]>([]);
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [settings, setSettings] = useState<NotificationSettings | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [compartmentFilter, setCompartmentFilter] = useState('ALL');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingMedicine, setEditingMedicine] = useState<Medicine | null>(null);
  const [lcdIndex, setLcdIndex] = useState(0);
  const [hardwareStatusMsg, setHardwareStatusMsg] = useState<string | null>(null);

  const { toasts, dismissToast, sendTestNotification } = useNotifications(alerts, settings);

  const loadAllData = useCallback(async () => {
    const [sumRes, compRes, medRes, alertRes, setRes] = await Promise.all([
      api.getDashboardSummary(),
      api.getCompartments(),
      api.getMedicines(),
      api.getAlerts(),
      api.getNotificationSettings(),
    ]);
    setSummary(sumRes);
    setCompartments(compRes.compartments);
    setMedicines(medRes.medicines);
    setAlerts(alertRes.alerts);
    setSettings(setRes.settings);
  }, []);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setAuthChecking(false);
      return;
    }
    api
      .me()
      .then((res) => setUser(res.user))
      .catch(() => setStoredToken(null))
      .finally(() => setAuthChecking(false));
  }, []);

  useEffect(() => {
    if (!user) return;
    loadAllData().catch((err) => console.error('Load data error:', err));
    const interval = setInterval(() => {
      loadAllData().catch(() => undefined);
    }, 10000);
    return () => clearInterval(interval);
  }, [user, loadAllData]);

  // Build synchronized 16x2 LCD slideshow matching physical ESP32 Display Mode (AUTO / NORMAL / ALERT)
  const activeAlerts = useMemo(() => alerts.filter((a) => !a.acknowledgedAt), [alerts]);
  const lcdSlides = useMemo(() => {
    if (medicines.length === 0) {
      return [{ line1: 'MEDIGUARD READY ', line2: 'NO MEDS ADDED   ' }];
    }

    const displayMode = settings?.lcdDisplayMode ?? 'AUTO';
    const normalMeds = medicines.filter((m) => m.daysRemaining > 7);
    const urgentMeds = medicines.filter((m) => m.daysRemaining <= 7);
    const slides: Array<{ line1: string; line2: string }> = [];

    const pushNormalSlides = () => {
      slides.push({
        line1: `NORMAL:${normalMeds.length} MEDS`,
        line2: normalMeds.length > 0 ? 'SAFE MEDS SLIDE ' : 'NO NORMAL MEDS  ',
      });
      if (settings?.lcdShowAllMedicines ?? true) {
        for (const m of normalMeds.slice(0, 10)) {
          const box = m.compartmentCode.split('-').pop() || 'A';
          slides.push({
            line1: `${m.name.toUpperCase().slice(0, 12)} [${box}]`,
            line2: `SAFE: ${m.daysRemaining}D LEFT`,
          });
        }
      }
    };

    const pushAlertSlides = () => {
      if (urgentMeds.length === 0) {
        slides.push({ line1: 'ALERT MODE: OK  ', line2: 'NO EXPIRING <=7D' });
        return;
      }
      slides.push({
        line1: `ALERT MODE:${urgentMeds.length}`,
        line2: `OK:${summary?.counts.safe ?? 0} WN:${summary?.counts.expiringSoon ?? 0} EX:${summary?.counts.expired ?? 0}`,
      });
      for (const m of urgentMeds.slice(0, 10)) {
        const med = m.name.toUpperCase().slice(0, 11);
        if (m.daysRemaining < 0) {
          slides.push({ line1: `!EXP:${med}`, line2: `${m.compartmentCode} EXPIRED!` });
        } else if (m.daysRemaining === 0) {
          slides.push({ line1: `!EXP:${med}`, line2: `${m.compartmentCode} EXP TODAY` });
        } else if (m.daysRemaining === 1) {
          slides.push({ line1: `!1D:${med}`, line2: `${m.compartmentCode} 1D LEFT!` });
        } else {
          slides.push({
            line1: `!${m.daysRemaining}D:${med}`,
            line2: `${m.compartmentCode} ${m.daysRemaining}D LEFT`,
          });
        }
      }
    };

    if (displayMode === 'NORMAL') {
      pushNormalSlides();
    } else if (displayMode === 'ALERT') {
      pushAlertSlides();
    } else {
      if (normalMeds.length > 0) {
        pushNormalSlides();
      }
      if (urgentMeds.length > 0) {
        pushAlertSlides();
      }
    }

    return slides;
  }, [medicines, summary, settings?.lcdShowAllMedicines, settings?.lcdDisplayMode]);

  useEffect(() => {
    if (lcdSlides.length <= 1) return;
    const ms = (settings?.lcdCycleSeconds ?? 4) * 1000;
    const timer = setInterval(() => {
      setLcdIndex((prev) => (prev + 1) % lcdSlides.length);
    }, ms);
    return () => clearInterval(timer);
  }, [lcdSlides.length, settings?.lcdCycleSeconds]);

  const filteredMedicines = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return medicines.filter((m) => {
      if (statusFilter !== 'ALL' && m.status !== statusFilter) return false;
      if (compartmentFilter !== 'ALL' && String(m.compartmentId) !== compartmentFilter) return false;
      if (
        q &&
        !m.name.toLowerCase().includes(q) &&
        !(m.batchNumber ?? '').toLowerCase().includes(q) &&
        !m.compartmentCode.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [medicines, searchQuery, statusFilter, compartmentFilter]);

  const lcdLines = useMemo(() => {
    return lcdSlides[lcdIndex % lcdSlides.length] || { line1: 'MEDIGUARD READY ', line2: 'ALL MEDS SAFE   ' };
  }, [lcdSlides, lcdIndex]);

  async function handleHardwareAction(
    action: 'RING_BUZZER' | 'NEXT_SLIDE' | 'TOGGLE_BACKLIGHT' | 'TOGGLE_MUTE' | 'SET_DISPLAY_MODE',
    value?: boolean,
    mode?: 'AUTO' | 'NORMAL' | 'ALERT'
  ) {
    try {
      await api.sendHardwareCommand(action, value, mode);
      if (action === 'NEXT_SLIDE') {
        setLcdIndex((prev) => (prev + 1) % Math.max(1, lcdSlides.length));
      } else if (action === 'SET_DISPLAY_MODE') {
        setLcdIndex(0);
      }
      const labels: Record<typeof action, string> = {
        RING_BUZZER: 'Alert triggered on cabinet (syncs within 3s)',
        NEXT_SLIDE: 'Next slide queued for cabinet LCD',
        TOGGLE_BACKLIGHT: 'LCD backlight updated (syncs within 3s)',
        TOGGLE_MUTE: 'Buzzer mute updated (syncs within 3s)',
        SET_DISPLAY_MODE: `Display mode switched to ${mode} (syncs within 3s)`,
      };
      setHardwareStatusMsg(labels[action]);
      setTimeout(() => setHardwareStatusMsg(null), 4000);
      await loadAllData();
    } catch (err) {
      setHardwareStatusMsg(err instanceof Error ? err.message : 'Hardware command failed');
    }
  }

  function handleLogout() {
    setStoredToken(null);
    setUser(null);
  }

  async function handleSaveMedicine(payload: Parameters<typeof api.createMedicine>[0]) {
    if (editingMedicine) {
      await api.updateMedicine(editingMedicine.id, payload);
    } else {
      await api.createMedicine(payload);
    }
    setEditingMedicine(null);
    await loadAllData();
  }

  async function handleDeleteMedicine(id: number) {
    if (!window.confirm('Delete this medicine record?')) return;
    await api.deleteMedicine(id);
    await loadAllData();
  }

  async function handleAcknowledgeAlert(id: number) {
    await api.acknowledgeAlert(id);
    await loadAllData();
  }

  async function handleLoadDemoSamples() {
    await api.loadDemoSamples();
    await loadAllData();
  }

  if (authChecking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        Loading MediGuard...
      </div>
    );
  }

  if (!user) {
    return <LoginView onSuccess={(loggedInUser) => setUser(loggedInUser)} />;
  }

  const navItems: Array<{ id: Tab; label: string; icon: typeof LayoutDashboard; badge?: number }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'medicines', label: 'Medicines', icon: Pill },
    { id: 'scanner', label: 'Scan OCR', icon: ScanLine },
    {
      id: 'alerts',
      label: 'Alerts',
      icon: Bell,
      badge: summary?.counts.unacknowledgedAlerts || undefined,
    },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  return (
    <div className="min-h-screen bg-slate-50 pb-20 text-slate-900 sm:pb-8">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-600 text-white">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold text-slate-900">MediGuard</h1>
              <p className="text-[11px] text-slate-500">Smart Medicine Expiry System</p>
            </div>
          </div>

          <nav className="hidden items-center gap-1 md:flex">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-medium transition ${
                    active
                      ? 'bg-teal-50 text-teal-700'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                  {item.badge ? (
                    <span className="rounded-full bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                      {item.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <span className="hidden text-xs text-slate-500 sm:inline">{user.name}</span>
            <button
              type="button"
              onClick={handleLogout}
              title="Sign out"
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-6xl px-4 py-6">
        {activeTab === 'dashboard' && (
          <div className="space-y-6">
            {/* Quick Action Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Overview</h2>
                <p className="text-xs text-slate-500">
                  IST Date: {summary?.todayIST || '--'} • Live Cabinet & Expiry Monitor
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {medicines.length === 0 && (
                  <button
                    type="button"
                    onClick={handleLoadDemoSamples}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-teal-300 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-700 hover:bg-teal-100"
                  >
                    <Sparkles className="h-4 w-4" />
                    Load Sample Medicines
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActiveTab('scanner')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <ScanLine className="h-4 w-4 text-teal-600" />
                  Scan Medicine
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingMedicine(null);
                    setModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700"
                >
                  <Plus className="h-4 w-4" />
                  Add Medicine
                </button>
              </div>
            </div>

            {/* 4 Summary Cards */}
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <p className="text-xs font-medium text-slate-500">Total Medicines</p>
                <p className="mt-2 text-2xl font-bold text-slate-900">{summary?.counts.total ?? 0}</p>
              </div>
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 shadow-sm">
                <p className="text-xs font-medium text-emerald-700">Safe (&gt;30 days)</p>
                <p className="mt-2 text-2xl font-bold text-emerald-800">{summary?.counts.safe ?? 0}</p>
              </div>
              <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 shadow-sm">
                <p className="text-xs font-medium text-amber-800">Expiring Soon</p>
                <p className="mt-2 text-2xl font-bold text-amber-900">
                  {summary?.counts.expiringSoon ?? 0}
                </p>
              </div>
              <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-4 shadow-sm">
                <p className="text-xs font-medium text-rose-700">Expired</p>
                <p className="mt-2 text-2xl font-bold text-rose-800">{summary?.counts.expired ?? 0}</p>
              </div>
            </div>

            {/* Physical Smart Cabinet Status + Live 16x2 LCD Preview */}
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Cpu className="h-5 w-5 text-teal-600" />
                    <h3 className="text-sm font-semibold text-slate-900">
                      Smart Cabinet (16×2 LCD Preview)
                    </h3>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                      summary?.device?.status === 'ONLINE'
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    <Activity className="h-3 w-3" />
                    ESP32 {summary?.device?.status ?? 'OFFLINE'}
                  </span>
                </div>

                {/* Realistic 16x2 LCD Screen (mirrors physical backlight state) */}
                <div
                  className={`mt-4 rounded-xl border-4 border-slate-800 p-4 font-mono shadow-inner transition ${
                    settings?.lcdBacklight ?? true
                      ? 'bg-emerald-900 text-emerald-100'
                      : 'bg-slate-950 text-slate-600'
                  }`}
                >
                  <div className="text-base tracking-widest uppercase sm:text-lg">
                    {lcdLines.line1}
                  </div>
                  <div className="mt-1 text-base tracking-widest uppercase sm:text-lg">
                    {lcdLines.line2}
                  </div>
                </div>

                {/* Display Mode Selector (Normal / Alert / Both) */}
                <div className="mt-4">
                  <p className="mb-1.5 text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
                    Cabinet Display Mode
                  </p>
                  <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-100 p-1">
                    {(
                      [
                        { id: 'AUTO', label: 'Both (Auto)' },
                        { id: 'NORMAL', label: 'Normal Only' },
                        { id: 'ALERT', label: 'Alert Only' },
                      ] as const
                    ).map((m) => {
                      const active = (settings?.lcdDisplayMode ?? 'AUTO') === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => handleHardwareAction('SET_DISPLAY_MODE', undefined, m.id)}
                          className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                            active
                              ? 'bg-white text-teal-700 shadow-sm'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {m.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Full Hardware Remote Controls */}
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      handleHardwareAction('TOGGLE_BACKLIGHT', !(settings?.lcdBacklight ?? true))
                    }
                    className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                      settings?.lcdBacklight ?? true
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                        : 'border-slate-300 bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    <Lightbulb className="h-3.5 w-3.5" />
                    LCD Light: {settings?.lcdBacklight ?? true ? 'ON' : 'OFF'}
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      handleHardwareAction('TOGGLE_MUTE', !(settings?.buzzerMuted ?? false))
                    }
                    className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                      settings?.buzzerMuted
                        ? 'border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100'
                        : 'border-teal-300 bg-teal-50 text-teal-800 hover:bg-teal-100'
                    }`}
                  >
                    {settings?.buzzerMuted ? (
                      <VolumeX className="h-3.5 w-3.5" />
                    ) : (
                      <Volume2 className="h-3.5 w-3.5" />
                    )}
                    Buzzer: {settings?.buzzerMuted ? 'Muted' : 'Active'}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleHardwareAction('RING_BUZZER')}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-700"
                  >
                    <Bell className="h-3.5 w-3.5" />
                    Trigger Alert
                  </button>

                  <button
                    type="button"
                    onClick={() => handleHardwareAction('NEXT_SLIDE')}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <SkipForward className="h-3.5 w-3.5 text-teal-600" />
                    Next LCD Slide
                  </button>
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <span>
                    {hardwareStatusMsg ||
                      `Slideshow: ${lcdSlides.length} slide(s) • Expired: 3 beeps • ≤7d: 2 beeps`}
                  </span>
                  <button
                    type="button"
                    onClick={sendTestNotification}
                    className="font-medium text-teal-600 hover:underline"
                  >
                    Test Phone Alert
                  </button>
                </div>
              </div>

              {/* 3 Physical Compartments */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="mb-3 flex items-center gap-2">
                  <Box className="h-5 w-5 text-teal-600" />
                  <h3 className="text-sm font-semibold text-slate-900">
                    3 Cabinet Compartments
                  </h3>
                </div>
                <div className="space-y-3">
                  {compartments.map((c) => (
                    <div
                      key={c.id}
                      className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5"
                    >
                      <div>
                        <p className="text-sm font-semibold text-slate-900">
                          {c.code} — {c.name}
                        </p>
                        <p className="text-xs text-slate-500">{c.description}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-bold text-slate-900">{c.totalMedicines} meds</p>
                        <p className="text-[11px] text-slate-500">
                          {c.expiredCount > 0 ? `${c.expiredCount} expired` : `${c.expiringSoonCount} soon`}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Upcoming Expiries & Recent Alerts */}
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h3 className="mb-3 text-sm font-semibold text-slate-900">
                  Upcoming & Expired Medicines
                </h3>
                {!summary?.upcomingExpiries.length ? (
                  <p className="text-xs text-slate-500">No medicines expiring within 30 days.</p>
                ) : (
                  <div className="space-y-2.5">
                    {summary.upcomingExpiries.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2.5"
                      >
                        <div>
                          <p className="text-sm font-medium text-slate-900">{item.name}</p>
                          <p className="text-xs text-slate-500">
                            {item.compartmentCode} • Exp: {item.expiryDate}
                          </p>
                        </div>
                        <StatusBadge status={item.status} daysRemaining={item.daysRemaining} />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-900">Recent Alerts</h3>
                  <button
                    type="button"
                    onClick={() => setActiveTab('alerts')}
                    className="text-xs font-medium text-teal-600 hover:underline"
                  >
                    View all
                  </button>
                </div>
                {!summary?.recentAlerts.length ? (
                  <p className="text-xs text-slate-500">No alerts yet.</p>
                ) : (
                  <div className="space-y-2.5">
                    {summary.recentAlerts.slice(0, 5).map((a) => (
                      <div
                        key={a.id}
                        className="flex items-start justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2.5"
                      >
                        <div className="flex items-start gap-2">
                          <AlertTriangle
                            className={`mt-0.5 h-4 w-4 shrink-0 ${
                              a.severity === 'CRITICAL' ? 'text-rose-600' : 'text-amber-600'
                            }`}
                          />
                          <div>
                            <p className="text-xs font-medium text-slate-900">{a.message}</p>
                            <p className="text-[11px] text-slate-500">
                              {a.compartmentCode} • {a.acknowledgedAt ? 'Acknowledged' : 'Active'}
                            </p>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'medicines' && (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-slate-900">Medicine Inventory</h2>
              <button
                type="button"
                onClick={() => {
                  setEditingMedicine(null);
                  setModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700"
              >
                <Plus className="h-4 w-4" />
                Add Medicine
              </button>
            </div>

            {/* Search & Filters */}
            <div className="mb-4 grid gap-3 sm:grid-cols-3">
              <div className="relative">
                <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search medicine or batch..."
                  className="w-full rounded-xl border border-slate-300 py-2 pr-3 pl-9 text-sm focus:border-teal-600 focus:outline-none"
                />
              </div>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              >
                <option value="ALL">All Statuses</option>
                <option value="SAFE">Safe</option>
                <option value="EXPIRING_SOON">Expiring Soon</option>
                <option value="EXPIRED">Expired</option>
              </select>

              <select
                value={compartmentFilter}
                onChange={(e) => setCompartmentFilter(e.target.value)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              >
                <option value="ALL">All Compartments</option>
                {compartments.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.code} — {c.name}
                  </option>
                ))}
              </select>
            </div>

            {filteredMedicines.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-10 text-center">
                <Pill className="mx-auto h-8 w-8 text-slate-400" />
                <p className="mt-2 text-sm font-medium text-slate-700">No medicines found</p>
                <p className="mt-1 text-xs text-slate-500">
                  Add a medicine manually or scan packaging with the OCR scanner.
                </p>
              </div>
            ) : (
              <>
                {/* Mobile Card Layout (prevents table clipping on phones) */}
                <div className="space-y-3 md:hidden">
                  {filteredMedicines.map((med) => (
                    <div
                      key={med.id}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-slate-900">{med.name}</p>
                          <p className="text-xs text-slate-500">
                            {med.batchNumber ? `Batch: ${med.batchNumber} • ` : ''}Qty: {med.quantity}
                          </p>
                        </div>
                        <StatusBadge status={med.status} daysRemaining={med.daysRemaining} />
                      </div>
                      <div className="mt-2.5 flex items-center justify-between text-xs text-slate-600">
                        <span>
                          <span className="rounded bg-white px-2 py-0.5 font-medium text-slate-700 ring-1 ring-slate-200">
                            {med.compartmentCode}
                          </span>{' '}
                          • Exp: {med.expiryDate}
                        </span>
                        <div className="inline-flex gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingMedicine(med);
                              setModalOpen(true);
                            }}
                            className="rounded-lg bg-white p-1.5 text-slate-600 ring-1 ring-slate-200"
                            title="Edit"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteMedicine(med.id)}
                            className="rounded-lg bg-white p-1.5 text-rose-600 ring-1 ring-slate-200"
                            title="Delete"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop Table Layout */}
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500 uppercase">
                        <th className="py-3 pr-3">Medicine</th>
                        <th className="py-3 pr-3">Batch</th>
                        <th className="py-3 pr-3">Compartment</th>
                        <th className="py-3 pr-3">Qty</th>
                        <th className="py-3 pr-3">Expiry Date</th>
                        <th className="py-3 pr-3">Status</th>
                        <th className="py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredMedicines.map((med) => (
                        <tr key={med.id} className="hover:bg-slate-50">
                          <td className="py-3 pr-3 font-medium text-slate-900">{med.name}</td>
                          <td className="py-3 pr-3 text-slate-600">{med.batchNumber || '—'}</td>
                          <td className="py-3 pr-3">
                            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                              {med.compartmentCode}
                            </span>
                          </td>
                          <td className="py-3 pr-3 text-slate-700">{med.quantity}</td>
                          <td className="py-3 pr-3 text-slate-700">{med.expiryDate}</td>
                          <td className="py-3 pr-3">
                            <StatusBadge status={med.status} daysRemaining={med.daysRemaining} />
                          </td>
                          <td className="py-3 text-right">
                            <div className="inline-flex gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingMedicine(med);
                                  setModalOpen(true);
                                }}
                                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                                title="Edit"
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteMedicine(med.id)}
                                className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                                title="Delete"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}

        {activeTab === 'scanner' && (
          <ScannerView
            compartments={compartments}
            onSaveMedicine={async (payload) => {
              await api.createMedicine(payload);
              await loadAllData();
            }}
            onSavedNavigate={() => setActiveTab('medicines')}
          />
        )}

        {activeTab === 'alerts' && (
          <AlertsView alerts={alerts} onAcknowledge={handleAcknowledgeAlert} />
        )}

        {activeTab === 'settings' && settings && (
          <SettingsView
            settings={settings}
            onSave={async (updated) => {
              await api.updateNotificationSettings(updated);
              await loadAllData();
            }}
            onTestNotification={sendTestNotification}
          />
        )}
      </main>

      {/* Phone-style Notification Banner Stack */}
      {toasts.length > 0 && (
        <div className="fixed top-16 right-4 left-4 z-50 flex flex-col gap-2 sm:left-auto sm:w-96">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className="rounded-2xl border border-slate-200 bg-white/95 p-3.5 shadow-lg backdrop-blur"
            >
              <div className="flex items-start justify-between gap-2.5">
                <div className="flex items-start gap-2.5">
                  <div
                    className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-white ${
                      toast.severity === 'CRITICAL'
                        ? 'bg-rose-600'
                        : toast.severity === 'WARNING'
                        ? 'bg-amber-500'
                        : 'bg-teal-600'
                    }`}
                  >
                    <Bell className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-bold tracking-wide text-slate-500 uppercase">
                        MediGuard • Now
                      </span>
                      {toast.compartmentCode && (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                          {toast.compartmentCode}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs font-semibold text-slate-900">{toast.title}</p>
                    <p className="mt-0.5 text-xs text-slate-600">{toast.message}</p>
                    {toast.alertId && (
                      <button
                        type="button"
                        onClick={() => {
                          handleAcknowledgeAlert(toast.alertId!);
                          dismissToast(toast.id);
                        }}
                        className="mt-2 rounded-lg bg-teal-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-teal-700"
                      >
                        Acknowledge
                      </button>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => dismissToast(toast.id)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Mobile Bottom Navigation */}
      <nav className="fixed right-0 bottom-0 left-0 z-30 grid grid-cols-5 border-t border-slate-200 bg-white md:hidden">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`relative flex flex-col items-center justify-center py-2 text-[11px] font-medium ${
                active ? 'text-teal-600' : 'text-slate-500'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span className="mt-0.5">{item.label}</span>
              {item.badge ? (
                <span className="absolute top-1.5 right-3 rounded-full bg-rose-600 px-1.5 text-[9px] font-bold text-white">
                  {item.badge}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>

      {modalOpen && (
        <MedicineModal
          compartments={compartments}
          editing={editingMedicine}
          onClose={() => {
            setModalOpen(false);
            setEditingMedicine(null);
          }}
          onSave={handleSaveMedicine}
        />
      )}
    </div>
  );
}
