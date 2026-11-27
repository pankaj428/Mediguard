import { pool } from '../config/db';
import { computeExpiryStatus, getTodayIST } from '../utils/date';

type AlertType = '30_DAYS' | '7_DAYS' | '1_DAY' | 'ON_EXPIRY' | 'EXPIRED';
type Severity = 'INFO' | 'WARNING' | 'CRITICAL';

interface NotificationSettingsRow {
  remind_30_days: number;
  remind_7_days: number;
  remind_1_day: number;
  remind_on_expiry: number;
  remind_after_expiry: number;
}

function determineAlertForDays(
  medicineName: string,
  daysRemaining: number,
  settings: NotificationSettingsRow
): { alertType: AlertType; severity: Severity; message: string } | null {
  if (daysRemaining < 0) {
    if (!settings.remind_after_expiry) return null;
    return {
      alertType: 'EXPIRED',
      severity: 'CRITICAL',
      message: `Alert! ${medicineName} medicine has expired.`,
    };
  }
  if (daysRemaining === 0) {
    if (!settings.remind_on_expiry) return null;
    return {
      alertType: 'ON_EXPIRY',
      severity: 'CRITICAL',
      message: `Alert! ${medicineName} expires today.`,
    };
  }
  if (daysRemaining === 1) {
    if (!settings.remind_1_day) return null;
    return {
      alertType: '1_DAY',
      severity: 'CRITICAL',
      message: `Warning! ${medicineName} is expiring in 1 day.`,
    };
  }
  if (daysRemaining <= 7) {
    if (!settings.remind_7_days) return null;
    return {
      alertType: '7_DAYS',
      severity: 'WARNING',
      message: `Warning! ${medicineName} is expiring in ${daysRemaining} days.`,
    };
  }
  if (daysRemaining <= 30) {
    if (!settings.remind_30_days) return null;
    return {
      alertType: '30_DAYS',
      severity: 'INFO',
      message: `Notice: ${medicineName} is expiring in ${daysRemaining} days.`,
    };
  }
  return null;
}

export async function syncAlertsForMedicine(medicineId: number, userId: number): Promise<void> {
  const [medRows] = await pool.query<any[]>(
    'SELECT id, name, expiry_date FROM medicines WHERE id = ? AND user_id = ? LIMIT 1',
    [medicineId, userId]
  );
  if (medRows.length === 0) return;

  const med = medRows[0];
  const todayIST = getTodayIST();
  const { daysRemaining } = computeExpiryStatus(med.expiry_date, todayIST);

  // If medicine expiry was updated to safe (>30 days), remove stale alerts
  if (daysRemaining > 30) {
    await pool.query('DELETE FROM alert_history WHERE medicine_id = ?', [med.id]);
    return;
  }

  const [settingRows] = await pool.query<any[]>(
    'SELECT remind_30_days, remind_7_days, remind_1_day, remind_on_expiry, remind_after_expiry FROM notification_settings WHERE user_id = ? LIMIT 1',
    [userId]
  );

  const settings: NotificationSettingsRow = settingRows[0] ?? {
    remind_30_days: 1,
    remind_7_days: 1,
    remind_1_day: 1,
    remind_on_expiry: 1,
    remind_after_expiry: 1,
  };

  const candidate = determineAlertForDays(med.name, daysRemaining, settings);
  if (!candidate) return;

  // Unique key (medicine_id, alert_type) prevents duplicate notifications
  await pool.query(
    `INSERT IGNORE INTO alert_history (medicine_id, alert_type, severity, message, alert_date)
     VALUES (?, ?, ?, ?, ?)`,
    [med.id, candidate.alertType, candidate.severity, candidate.message, todayIST]
  );
}

export async function syncAllMedicineAlerts(): Promise<void> {
  const [rows] = await pool.query<any[]>('SELECT id, user_id FROM medicines');
  for (const row of rows) {
    await syncAlertsForMedicine(row.id, row.user_id);
  }
}
