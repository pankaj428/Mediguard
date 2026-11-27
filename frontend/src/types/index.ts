export type ExpiryStatus = 'SAFE' | 'EXPIRING_SOON' | 'EXPIRED';

export interface User {
  id: number;
  name: string;
  email: string;
  role: string;
}

export interface Compartment {
  id: number;
  code: string;
  name: string;
  description: string | null;
  totalMedicines: number;
  safeCount: number;
  expiringSoonCount: number;
  expiredCount: number;
}

export interface Medicine {
  id: number;
  name: string;
  batchNumber: string | null;
  mfgDate: string | null;
  expiryDate: string;
  quantity: number;
  compartmentId: number;
  compartmentCode: string;
  compartmentName: string;
  notes: string | null;
  addedDate: string;
  status: ExpiryStatus;
  daysRemaining: number;
}

export interface AlertItem {
  id: number;
  medicineId: number;
  medicineName: string;
  batchNumber?: string;
  expiryDate?: string;
  compartmentCode: string;
  alertType: '30_DAYS' | '7_DAYS' | '1_DAY' | 'ON_EXPIRY' | 'EXPIRED';
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  message: string;
  alertDate: string;
  acknowledgedAt: string | null;
  createdAt: string;
}

export interface NotificationSettings {
  remind30Days: boolean;
  remind7Days: boolean;
  remind1Day: boolean;
  remindOnExpiry: boolean;
  remindAfterExpiry: boolean;
  voiceEnabled: boolean;
  browserPushEnabled: boolean;
  lcdCycleSeconds: number;
  buzzerMuted: boolean;
  lcdBacklight: boolean;
  lcdShowAllMedicines: boolean;
  expiredRepeatMinutes: number;
  expiringRepeatMinutes: number;
  lcdDisplayMode: 'AUTO' | 'NORMAL' | 'ALERT';
}

export interface DashboardSummary {
  todayIST: string;
  counts: {
    total: number;
    safe: number;
    expiringSoon: number;
    expired: number;
    unacknowledgedAlerts: number;
  };
  upcomingExpiries: Array<{
    id: number;
    name: string;
    batchNumber: string | null;
    expiryDate: string;
    compartmentCode: string;
    status: ExpiryStatus;
    daysRemaining: number;
  }>;
  recentAlerts: AlertItem[];
  device: {
    id: number;
    device_name: string;
    device_code: string;
    status: 'ONLINE' | 'OFFLINE';
    last_seen_at: string | null;
    ip_address: string | null;
  } | null;
}
