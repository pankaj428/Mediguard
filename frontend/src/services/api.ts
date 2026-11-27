import type {
  AlertItem,
  Compartment,
  DashboardSummary,
  Medicine,
  NotificationSettings,
  User,
} from '../types';

const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api';
const TOKEN_KEY = 'mediguard_token';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  login: (email: string, password: string) =>
    request<{ token: string; user: User }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  register: (name: string, email: string, password: string) =>
    request<{ token: string; user: User }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name, email, password }),
    }),
  me: () => request<{ user: User }>('/auth/me'),

  getDashboardSummary: () => request<DashboardSummary>('/dashboard/summary'),
  loadDemoSamples: () => request<{ message: string }>('/dashboard/demo-samples', { method: 'POST' }),

  getCompartments: () => request<{ compartments: Compartment[] }>('/compartments'),

  getMedicines: (params?: { q?: string; status?: string; compartmentId?: string }) => {
    const query = new URLSearchParams();
    if (params?.q) query.set('q', params.q);
    if (params?.status && params.status !== 'ALL') query.set('status', params.status);
    if (params?.compartmentId && params.compartmentId !== 'ALL') {
      query.set('compartmentId', params.compartmentId);
    }
    const qs = query.toString();
    return request<{ medicines: Medicine[] }>(`/medicines${qs ? `?${qs}` : ''}`);
  },
  createMedicine: (payload: {
    name: string;
    batchNumber?: string | null;
    mfgDate?: string | null;
    expiryDate: string;
    quantity: number;
    compartmentId: number;
    notes?: string | null;
  }) => request<{ id: number; message: string }>('/medicines', { method: 'POST', body: JSON.stringify(payload) }),
  updateMedicine: (
    id: number,
    payload: {
      name: string;
      batchNumber?: string | null;
      mfgDate?: string | null;
      expiryDate: string;
      quantity: number;
      compartmentId: number;
      notes?: string | null;
    }
  ) => request<{ message: string }>(`/medicines/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteMedicine: (id: number) => request<{ message: string }>(`/medicines/${id}`, { method: 'DELETE' }),

  getAlerts: (unacknowledgedOnly = false) =>
    request<{ alerts: AlertItem[] }>(`/alerts${unacknowledgedOnly ? '?unacknowledged=true' : ''}`),
  acknowledgeAlert: (id: number) =>
    request<{ message: string }>(`/alerts/${id}/acknowledge`, { method: 'PATCH' }),

  getNotificationSettings: () =>
    request<{ settings: NotificationSettings }>('/settings/notifications'),
  updateNotificationSettings: (settings: NotificationSettings) =>
    request<{ message: string }>('/settings/notifications', {
      method: 'PUT',
      body: JSON.stringify(settings),
    }),

  scanOcr: (imageBase64: string) =>
    request<{ engine: string; rawText: string }>('/ocr/scan', {
      method: 'POST',
      body: JSON.stringify({ imageBase64 }),
    }),

  sendHardwareCommand: (
    action:
      | 'RING_BUZZER'
      | 'NEXT_SLIDE'
      | 'TOGGLE_BACKLIGHT'
      | 'TOGGLE_MUTE'
      | 'RESET_WIFI'
      | 'SET_DISPLAY_MODE',
    value?: boolean,
    mode?: 'AUTO' | 'NORMAL' | 'ALERT'
  ) =>
    request<{ ok: boolean; message: string }>('/iot/command', {
      method: 'POST',
      body: JSON.stringify({ action, value, mode }),
    }),

  updateCabinetWifi: (ssid: string, password: string) =>
    request<{ ok: boolean; message: string }>('/iot/wifi', {
      method: 'POST',
      body: JSON.stringify({ ssid, password }),
    }),
};
