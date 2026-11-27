import crypto from 'crypto';
import { NextFunction, Request, Response, Router } from 'express';
import { z } from 'zod';
import { pool } from '../config/db';
import { AuthRequest, requireAuth } from '../middleware/auth';
import { computeExpiryStatus, getTodayIST } from '../utils/date';

const router = Router();

interface DeviceRequest extends Request {
  device?: {
    id: number;
    device_code: string;
    device_name: string;
  };
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function formatLcdLine(text: string): string {
  return text.toUpperCase().replace(/[^A-Z0-9 :\-./!\[\]]/g, '').slice(0, 16);
}

function shortBoxCode(code: string): string {
  const parts = code.split('-');
  return parts[parts.length - 1] || code.slice(0, 2);
}

async function requireDeviceToken(req: DeviceRequest, res: Response, next: NextFunction): Promise<void> {
  const token = req.header('X-Device-Token')?.trim();
  if (!token) {
    res.status(401).json({ error: 'Missing X-Device-Token header' });
    return;
  }

  const tokenHash = hashToken(token);
  const [rows] = await pool.query<any[]>(
    'SELECT id, device_code, device_name FROM devices WHERE token_hash = ? LIMIT 1',
    [tokenHash]
  );

  if (rows.length === 0) {
    res.status(401).json({ error: 'Invalid device token' });
    return;
  }

  req.device = rows[0];
  next();
}

router.get('/alerts', requireDeviceToken, async (req: DeviceRequest, res) => {
  const device = req.device!;
  const clientIp = req.ip || null;

  await pool.query(
    `UPDATE devices SET status = 'ONLINE', last_seen_at = CURRENT_TIMESTAMP, ip_address = COALESCE(?, ip_address) WHERE id = ?`,
    [clientIp, device.id]
  );

  const [deviceRows] = await pool.query<any[]>(
    `SELECT pending_command, pending_command_id, pending_wifi_ssid, pending_wifi_password, pending_wifi_id
     FROM devices WHERE id = ? LIMIT 1`,
    [device.id]
  );
  const pendingCommand = deviceRows[0]?.pending_command ?? null;
  const pendingCommandId = deviceRows[0]?.pending_command_id ?? 0;
  const pendingWifiSsid = deviceRows[0]?.pending_wifi_ssid ?? null;
  const pendingWifiPassword = deviceRows[0]?.pending_wifi_password ?? null;
  const pendingWifiId = deviceRows[0]?.pending_wifi_id ?? 0;

  const [settingsRows] = await pool.query<any[]>(
    `SELECT lcd_cycle_seconds, buzzer_muted, lcd_backlight, lcd_show_all_medicines, lcd_display_mode
     FROM notification_settings ORDER BY id ASC LIMIT 1`
  );
  const s = settingsRows[0] ?? {};
  const cycleSeconds = s.lcd_cycle_seconds ?? 4;
  const buzzerMuted = Boolean(s.buzzer_muted);
  const lcdBacklight = s.lcd_backlight !== undefined ? Boolean(s.lcd_backlight) : true;
  const showAllMedicines = s.lcd_show_all_medicines !== undefined ? Boolean(s.lcd_show_all_medicines) : true;
  const lcdDisplayMode: 'AUTO' | 'NORMAL' | 'ALERT' = s.lcd_display_mode ?? 'AUTO';

  const [allMeds] = await pool.query<any[]>(
    `SELECT m.id, m.name, m.expiry_date, m.quantity, c.code AS compartment_code
     FROM medicines m
     JOIN compartments c ON c.id = m.compartment_id
     ORDER BY m.expiry_date ASC`
  );

  const todayIST = getTodayIST();
  let safeCount = 0;
  let expiringSoonCount = 0;
  let expiredCount = 0;

  const normalMeds: Array<{ name: string; compartmentCode: string; daysRemaining: number }> = [];
  const urgentMeds: Array<{
    medicineId: number;
    medicineName: string;
    compartmentCode: string;
    daysRemaining: number;
    beeps: number;
    line1: string;
    line2: string;
  }> = [];

  for (const m of allMeds) {
    const { status, daysRemaining } = computeExpiryStatus(m.expiry_date, todayIST);
    if (status === 'SAFE') safeCount += 1;
    else if (status === 'EXPIRING_SOON') expiringSoonCount += 1;
    else expiredCount += 1;

    // Alert Mode includes ONLY Expired (<0) or Expiring within 7 days (0..7)
    if (daysRemaining <= 7) {
      let line1: string;
      let line2: string;
      let beeps: number;

      if (daysRemaining < 0) {
        beeps = 3;
        line1 = formatLcdLine(`!EXP:${m.name}`);
        line2 = formatLcdLine(`${m.compartment_code} EXPIRED!`);
      } else if (daysRemaining === 0) {
        beeps = 2;
        line1 = formatLcdLine(`!EXP:${m.name}`);
        line2 = formatLcdLine(`${m.compartment_code} EXP TODAY`);
      } else if (daysRemaining === 1) {
        beeps = 2;
        line1 = formatLcdLine(`!1D:${m.name}`);
        line2 = formatLcdLine(`${m.compartment_code} 1D LEFT!`);
      } else {
        beeps = 2;
        line1 = formatLcdLine(`!${daysRemaining}D:${m.name}`);
        line2 = formatLcdLine(`${m.compartment_code} ${daysRemaining}D LEFT`);
      }

      urgentMeds.push({
        medicineId: m.id,
        medicineName: m.name,
        compartmentCode: m.compartment_code,
        daysRemaining,
        beeps,
        line1,
        line2,
      });
    } else {
      normalMeds.push({
        name: m.name,
        compartmentCode: m.compartment_code,
        daysRemaining,
      });
    }
  }

  // Slideshow frames: each ALERT slide carries exact beep count (3=expired, 2=expiring <=7d)
  const slides: Array<{ kind: string; beeps: number; line1: string; line2: string }> = [];
  const hasUrgentAlert = urgentMeds.length > 0;

  const pushNormalSlides = () => {
    slides.push({
      kind: 'NORMAL',
      beeps: 0,
      line1: formatLcdLine(`NORMAL:${normalMeds.length} MEDS`),
      line2: normalMeds.length > 0 ? 'SAFE MEDS SLIDE ' : 'NO NORMAL MEDS  ',
    });
    if (showAllMedicines) {
      for (const m of normalMeds.slice(0, 10)) {
        const box = shortBoxCode(m.compartmentCode);
        slides.push({
          kind: 'MEDICINE',
          beeps: 0,
          line1: formatLcdLine(`${m.name.slice(0, 12)} [${box}]`),
          line2: formatLcdLine(`SAFE: ${m.daysRemaining}D LEFT`),
        });
      }
    }
  };

  const pushAlertSlides = () => {
    if (!hasUrgentAlert) {
      slides.push({
        kind: 'SUMMARY',
        beeps: 0,
        line1: 'ALERT MODE: OK  ',
        line2: 'NO EXPIRING <=7D',
      });
      return;
    }
    slides.push({
      kind: 'SUMMARY',
      beeps: 0,
      line1: formatLcdLine(`ALERT MODE:${urgentMeds.length}`),
      line2: formatLcdLine(`OK:${safeCount} WN:${expiringSoonCount} EX:${expiredCount}`),
    });
    for (const u of urgentMeds.slice(0, 12)) {
      slides.push({
        kind: 'ALERT',
        beeps: u.beeps,
        line1: u.line1,
        line2: u.line2,
      });
    }
  };

  if (allMeds.length === 0) {
    slides.push({
      kind: 'SUMMARY',
      beeps: 0,
      line1: 'MEDIGUARD READY ',
      line2: 'NO MEDS ADDED   ',
    });
  } else if (lcdDisplayMode === 'NORMAL') {
    pushNormalSlides();
  } else if (lcdDisplayMode === 'ALERT') {
    pushAlertSlides();
  } else {
    // AUTO (Both): Normal slideshow first, then Alert Mode slideshow
    if (normalMeds.length > 0) {
      pushNormalSlides();
    }
    if (hasUrgentAlert) {
      pushAlertSlides();
    }
  }

  const topUrgent = urgentMeds[0] ?? null;

  res.json({
    deviceCode: device.device_code,
    todayIST,
    cycleSeconds,
    buzzerMuted,
    lcdBacklight,
    showAllMedicines,
    lcdDisplayMode,
    pendingCommand,
    pendingCommandId,
    pendingWifiSsid,
    pendingWifiPassword,
    pendingWifiId,
    hasUrgentAlert,
    urgentBeeps: topUrgent ? topUrgent.beeps : 2,
    urgentLine1: topUrgent ? topUrgent.line1 : 'MEDIGUARD ALERT',
    urgentLine2: topUrgent ? topUrgent.line2 : 'NO EXPIRING MEDS',
    summary: {
      total: allMeds.length,
      safe: safeCount,
      expiringSoon: expiringSoonCount,
      expired: expiredCount,
    },
    alertCount: urgentMeds.length,
    slides: slides.slice(0, 25),
  });
});

const commandSchema = z.object({
  action: z.enum([
    'RING_BUZZER',
    'NEXT_SLIDE',
    'TOGGLE_BACKLIGHT',
    'TOGGLE_MUTE',
    'RESET_WIFI',
    'SET_DISPLAY_MODE',
  ]),
  value: z.boolean().optional(),
  mode: z.enum(['AUTO', 'NORMAL', 'ALERT']).optional(),
});

router.post('/command', requireAuth, async (req: AuthRequest, res) => {
  const parsed = commandSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid hardware command' });
    return;
  }

  const userId = req.user!.id;
  const { action, value, mode } = parsed.data;

  await pool.query('INSERT IGNORE INTO notification_settings (user_id) VALUES (?)', [userId]);

  if (action === 'SET_DISPLAY_MODE') {
    await pool.query(
      'UPDATE notification_settings SET lcd_display_mode = ? WHERE user_id = ?',
      [mode ?? 'AUTO', userId]
    );
    res.json({ ok: true, message: `Display mode set to ${mode ?? 'AUTO'}` });
    return;
  }

  if (action === 'TOGGLE_BACKLIGHT') {
    await pool.query(
      'UPDATE notification_settings SET lcd_backlight = COALESCE(?, NOT lcd_backlight) WHERE user_id = ?',
      [value ?? null, userId]
    );
    res.json({ ok: true, message: 'LCD backlight setting updated' });
    return;
  }

  if (action === 'TOGGLE_MUTE') {
    await pool.query(
      'UPDATE notification_settings SET buzzer_muted = COALESCE(?, NOT buzzer_muted) WHERE user_id = ?',
      [value ?? null, userId]
    );
    res.json({ ok: true, message: 'Buzzer mute setting updated' });
    return;
  }

  await pool.query(
    `UPDATE devices
     SET pending_command = ?, pending_command_id = pending_command_id + 1
     ORDER BY id ASC LIMIT 1`,
    [action]
  );

  res.json({ ok: true, message: `Command ${action} queued for cabinet` });
});

const wifiUpdateSchema = z.object({
  ssid: z.string().trim().min(1).max(64),
  password: z.string().max(64).default(''),
});

router.post('/wifi', requireAuth, async (req: AuthRequest, res) => {
  const parsed = wifiUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid Wi-Fi SSID is required' });
    return;
  }

  await pool.query(
    `UPDATE devices
     SET pending_wifi_ssid = ?, pending_wifi_password = ?, pending_wifi_id = pending_wifi_id + 1
     ORDER BY id ASC LIMIT 1`,
    [parsed.data.ssid, parsed.data.password]
  );

  res.json({
    ok: true,
    message: `Wi-Fi "${parsed.data.ssid}" queued. Cabinet will switch within 3 seconds.`,
  });
});

const heartbeatSchema = z.object({
  firmwareVersion: z.string().trim().max(32).optional(),
  ipAddress: z.string().trim().max(64).optional(),
});

router.post('/heartbeat', requireDeviceToken, async (req: DeviceRequest, res) => {
  const parsed = heartbeatSchema.safeParse(req.body ?? {});
  const data = parsed.success ? parsed.data : {};

  await pool.query(
    `UPDATE devices
     SET status = 'ONLINE',
         last_seen_at = CURRENT_TIMESTAMP,
         firmware_version = COALESCE(?, firmware_version),
         ip_address = COALESCE(?, ip_address)
     WHERE id = ?`,
    [data.firmwareVersion ?? null, data.ipAddress ?? req.ip ?? null, req.device!.id]
  );

  res.json({ ok: true });
});

const eventSchema = z.object({
  eventType: z.enum(['POLL', 'BUZZER_TRIGGERED', 'LCD_DISPLAYED', 'WIFI_RECONNECTED', 'ERROR']),
  alertId: z.number().int().positive().nullable().optional(),
  payloadSummary: z.string().trim().max(255).optional(),
});

router.post('/events', requireDeviceToken, async (req: DeviceRequest, res) => {
  const parsed = eventSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid device event' });
    return;
  }

  const deviceId = req.device!.id;
  const { eventType, alertId, payloadSummary } = parsed.data;

  await pool.query(
    `INSERT INTO device_events (device_id, alert_id, event_type, payload_summary)
     VALUES (?, ?, ?, ?)`,
    [deviceId, alertId ?? null, eventType, payloadSummary ?? null]
  );

  res.status(201).json({ ok: true });
});

export default router;
