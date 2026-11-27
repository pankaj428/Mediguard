import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../config/db';
import { AuthRequest, requireAuth } from '../middleware/auth';
import { syncAllMedicineAlerts } from '../services/expiry.service';

const router = Router();

const settingsSchema = z.object({
  remind30Days: z.boolean(),
  remind7Days: z.boolean(),
  remind1Day: z.boolean(),
  remindOnExpiry: z.boolean(),
  remindAfterExpiry: z.boolean(),
  voiceEnabled: z.boolean().optional(),
  browserPushEnabled: z.boolean(),
  lcdCycleSeconds: z.coerce.number().int().min(2).max(30),
  buzzerMuted: z.boolean(),
  lcdBacklight: z.boolean(),
  lcdShowAllMedicines: z.boolean(),
  expiredRepeatMinutes: z.coerce.number().int().min(0).max(60),
  expiringRepeatMinutes: z.coerce.number().int().min(0).max(60),
  lcdDisplayMode: z.enum(['AUTO', 'NORMAL', 'ALERT']).optional(),
});

router.get('/notifications', requireAuth, async (req: AuthRequest, res) => {
  const userId = req.user!.id;
  await pool.query('INSERT IGNORE INTO notification_settings (user_id) VALUES (?)', [userId]);

  const [rows] = await pool.query<any[]>(
    'SELECT * FROM notification_settings WHERE user_id = ? LIMIT 1',
    [userId]
  );
  const s = rows[0];
  res.json({
    settings: {
      remind30Days: Boolean(s.remind_30_days),
      remind7Days: Boolean(s.remind_7_days),
      remind1Day: Boolean(s.remind_1_day),
      remindOnExpiry: Boolean(s.remind_on_expiry),
      remindAfterExpiry: Boolean(s.remind_after_expiry),
      voiceEnabled: Boolean(s.voice_enabled),
      browserPushEnabled: Boolean(s.browser_push_enabled),
      lcdCycleSeconds: s.lcd_cycle_seconds,
      buzzerMuted: Boolean(s.buzzer_muted),
      lcdBacklight: Boolean(s.lcd_backlight),
      lcdShowAllMedicines: Boolean(s.lcd_show_all_medicines),
      expiredRepeatMinutes: s.expired_repeat_minutes ?? 5,
      expiringRepeatMinutes: s.expiring_repeat_minutes ?? 10,
      lcdDisplayMode: s.lcd_display_mode ?? 'AUTO',
    },
  });
});

router.put('/notifications', requireAuth, async (req: AuthRequest, res) => {
  const parsed = settingsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid notification settings' });
    return;
  }

  const userId = req.user!.id;
  const d = parsed.data;
  await pool.query(
    `UPDATE notification_settings
     SET remind_30_days = ?, remind_7_days = ?, remind_1_day = ?,
         remind_on_expiry = ?, remind_after_expiry = ?,
         voice_enabled = COALESCE(?, voice_enabled),
         browser_push_enabled = ?, lcd_cycle_seconds = ?,
         buzzer_muted = ?, lcd_backlight = ?, lcd_show_all_medicines = ?,
         expired_repeat_minutes = ?, expiring_repeat_minutes = ?,
         lcd_display_mode = COALESCE(?, lcd_display_mode)
     WHERE user_id = ?`,
    [
      d.remind30Days,
      d.remind7Days,
      d.remind1Day,
      d.remindOnExpiry,
      d.remindAfterExpiry,
      d.voiceEnabled ?? null,
      d.browserPushEnabled,
      d.lcdCycleSeconds,
      d.buzzerMuted,
      d.lcdBacklight,
      d.lcdShowAllMedicines,
      d.expiredRepeatMinutes,
      d.expiringRepeatMinutes,
      d.lcdDisplayMode ?? null,
      userId,
    ]
  );

  await syncAllMedicineAlerts();
  res.json({ message: 'Notification settings updated' });
});

export default router;
