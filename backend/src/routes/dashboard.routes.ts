import { Router } from 'express';
import { pool } from '../config/db';
import { AuthRequest, requireAuth } from '../middleware/auth';
import { computeExpiryStatus, getTodayIST } from '../utils/date';
import { syncAlertsForMedicine } from '../services/expiry.service';

const router = Router();

function addDaysIST(dateStr: string, offsetDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offsetDays));
  return dt.toISOString().slice(0, 10);
}

router.get('/summary', requireAuth, async (req: AuthRequest, res) => {
  const userId = req.user!.id;
  const today = getTodayIST();

  const [meds] = await pool.query<any[]>(
    `SELECT m.id, m.name, m.batch_number, m.expiry_date, m.quantity, c.code AS compartment_code
     FROM medicines m
     JOIN compartments c ON c.id = m.compartment_id
     WHERE m.user_id = ?
     ORDER BY m.expiry_date ASC`,
    [userId]
  );

  let safe = 0;
  let expiringSoon = 0;
  let expired = 0;

  const upcomingExpiries: any[] = [];
  for (const m of meds) {
    const { status, daysRemaining } = computeExpiryStatus(m.expiry_date, today);
    if (status === 'SAFE') safe += 1;
    else if (status === 'EXPIRING_SOON') expiringSoon += 1;
    else expired += 1;

    if (upcomingExpiries.length < 6 && daysRemaining <= 30) {
      upcomingExpiries.push({
        id: m.id,
        name: m.name,
        batchNumber: m.batch_number,
        expiryDate: m.expiry_date,
        compartmentCode: m.compartment_code,
        status,
        daysRemaining,
      });
    }
  }

  const [alerts] = await pool.query<any[]>(
    `SELECT a.id, a.medicine_id, a.alert_type, a.severity, a.message, a.alert_date, a.acknowledged_at, a.created_at,
            m.name AS medicine_name, m.expiry_date, c.code AS compartment_code
     FROM alert_history a
     JOIN medicines m ON m.id = a.medicine_id
     JOIN compartments c ON c.id = m.compartment_id
     WHERE m.user_id = ?
     ORDER BY a.acknowledged_at IS NULL DESC, a.created_at DESC
     LIMIT 10`,
    [userId]
  );

  const [devices] = await pool.query<any[]>(
    `SELECT id, device_name, device_code, status, last_seen_at, ip_address,
            TIMESTAMPDIFF(SECOND, last_seen_at, NOW()) AS seconds_since_seen
     FROM devices ORDER BY id ASC LIMIT 1`
  );

  const rawDevice = devices[0] ?? null;
  const device = rawDevice
    ? {
        id: rawDevice.id,
        device_name: rawDevice.device_name,
        device_code: rawDevice.device_code,
        status:
          rawDevice.seconds_since_seen !== null && rawDevice.seconds_since_seen <= 20
            ? 'ONLINE'
            : 'OFFLINE',
        last_seen_at: rawDevice.last_seen_at,
        ip_address: rawDevice.ip_address,
      }
    : null;

  res.json({
    todayIST: today,
    counts: {
      total: meds.length,
      safe,
      expiringSoon,
      expired,
      unacknowledgedAlerts: alerts.filter((a) => !a.acknowledged_at).length,
    },
    upcomingExpiries,
    recentAlerts: alerts.map((a) => ({
      id: a.id,
      medicineId: a.medicine_id,
      medicineName: a.medicine_name,
      compartmentCode: a.compartment_code,
      alertType: a.alert_type,
      severity: a.severity,
      message: a.message,
      alertDate: a.alert_date,
      acknowledgedAt: a.acknowledged_at,
      createdAt: a.created_at,
    })),
    device,
  });
});

// Quick helper to load 3 realistic sample medicines for live science exhibition demo
router.post('/demo-samples', requireAuth, async (req: AuthRequest, res) => {
  const userId = req.user!.id;
  const today = getTodayIST();

  const [comps] = await pool.query<any[]>('SELECT id FROM compartments ORDER BY id ASC');
  if (comps.length < 3) {
    res.status(400).json({ error: 'Compartments not seeded yet' });
    return;
  }

  const samples = [
    {
      name: 'Paracetamol 650mg',
      batch: 'PCM-2026-A1',
      expiry: addDaysIST(today, 180),
      qty: 20,
      compId: comps[0].id,
      notes: 'Fever & pain relief tablet strip',
    },
    {
      name: 'Amoxicillin 500mg',
      batch: 'AMX-2026-B4',
      expiry: addDaysIST(today, 5),
      qty: 10,
      compId: comps[1].id,
      notes: 'Expiring soon demonstration sample',
    },
    {
      name: 'Crocin Advance',
      batch: 'CRC-2024-C9',
      expiry: addDaysIST(today, -2),
      qty: 8,
      compId: comps[2].id,
      notes: 'Expired demonstration sample',
    },
  ];

  for (const s of samples) {
    const [result] = await pool.query<any>(
      `INSERT INTO medicines (user_id, compartment_id, name, batch_number, expiry_date, quantity, notes, added_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [userId, s.compId, s.name, s.batch, s.expiry, s.qty, s.notes, today]
    );
    await syncAlertsForMedicine(result.insertId, userId);
  }

  res.status(201).json({ message: 'Exhibition sample medicines loaded' });
});

export default router;
