import { Router } from 'express';
import { pool } from '../config/db';
import { AuthRequest, requireAuth } from '../middleware/auth';

const router = Router();

router.get('/', requireAuth, async (req: AuthRequest, res) => {
  const userId = req.user!.id;
  const onlyUnacknowledged = req.query.unacknowledged === 'true';

  const [rows] = await pool.query<any[]>(
    `SELECT a.id, a.medicine_id, a.alert_type, a.severity, a.message, a.alert_date, a.acknowledged_at, a.created_at,
            m.name AS medicine_name, m.expiry_date, m.batch_number, c.code AS compartment_code
     FROM alert_history a
     JOIN medicines m ON m.id = a.medicine_id
     JOIN compartments c ON c.id = m.compartment_id
     WHERE m.user_id = ? ${onlyUnacknowledged ? 'AND a.acknowledged_at IS NULL' : ''}
     ORDER BY a.acknowledged_at IS NULL DESC, a.created_at DESC`,
    [userId]
  );

  res.json({
    alerts: rows.map((r) => ({
      id: r.id,
      medicineId: r.medicine_id,
      medicineName: r.medicine_name,
      batchNumber: r.batch_number,
      expiryDate: r.expiry_date,
      compartmentCode: r.compartment_code,
      alertType: r.alert_type,
      severity: r.severity,
      message: r.message,
      alertDate: r.alert_date,
      acknowledgedAt: r.acknowledged_at,
      createdAt: r.created_at,
    })),
  });
});

router.patch('/:id/acknowledge', requireAuth, async (req: AuthRequest, res) => {
  const alertId = Number(req.params.id);
  if (Number.isNaN(alertId)) {
    res.status(400).json({ error: 'Invalid alert ID' });
    return;
  }

  const userId = req.user!.id;
  const [result] = await pool.query<any>(
    `UPDATE alert_history a
     JOIN medicines m ON m.id = a.medicine_id
     SET a.acknowledged_at = CURRENT_TIMESTAMP, a.acknowledged_by = ?
     WHERE a.id = ? AND m.user_id = ?`,
    [userId, alertId, userId]
  );

  if (result.affectedRows === 0) {
    res.status(404).json({ error: 'Alert not found' });
    return;
  }

  res.json({ message: 'Alert acknowledged' });
});

export default router;
