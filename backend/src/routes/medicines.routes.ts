import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../config/db';
import { AuthRequest, requireAuth } from '../middleware/auth';
import { computeExpiryStatus, getTodayIST } from '../utils/date';
import { syncAlertsForMedicine } from '../services/expiry.service';

const router = Router();

const medicineSchema = z.object({
  name: z.string().trim().min(1).max(160),
  batchNumber: z
    .string()
    .trim()
    .max(80)
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  mfgDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expiry date must be YYYY-MM-DD'),
  quantity: z.coerce.number().int().min(1).max(100000),
  compartmentId: z.coerce.number().int().positive(),
  notes: z.string().trim().max(1000).nullable().optional(),
});

router.get('/', requireAuth, async (req: AuthRequest, res) => {
  const userId = req.user!.id;
  const search = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const statusFilter = typeof req.query.status === 'string' ? req.query.status.toUpperCase() : '';
  const compartmentId = req.query.compartmentId ? Number(req.query.compartmentId) : null;

  const [rows] = await pool.query<any[]>(
    `SELECT m.id, m.name, m.batch_number, m.mfg_date, m.expiry_date, m.quantity,
            m.compartment_id, m.notes, m.added_date, m.created_at, m.updated_at,
            c.code AS compartment_code, c.name AS compartment_name
     FROM medicines m
     JOIN compartments c ON c.id = m.compartment_id
     WHERE m.user_id = ?
     ORDER BY m.expiry_date ASC, m.id DESC`,
    [userId]
  );

  const today = getTodayIST();
  let items = rows.map((row) => {
    const { status, daysRemaining } = computeExpiryStatus(row.expiry_date, today);
    return {
      id: row.id,
      name: row.name,
      batchNumber: row.batch_number,
      mfgDate: row.mfg_date,
      expiryDate: row.expiry_date,
      quantity: row.quantity,
      compartmentId: row.compartment_id,
      compartmentCode: row.compartment_code,
      compartmentName: row.compartment_name,
      notes: row.notes,
      addedDate: row.added_date,
      status,
      daysRemaining,
    };
  });

  if (search) {
    items = items.filter(
      (item) =>
        item.name.toLowerCase().includes(search) ||
        (item.batchNumber ?? '').toLowerCase().includes(search) ||
        item.compartmentCode.toLowerCase().includes(search)
    );
  }
  if (statusFilter && ['SAFE', 'EXPIRING_SOON', 'EXPIRED'].includes(statusFilter)) {
    items = items.filter((item) => item.status === statusFilter);
  }
  if (compartmentId && !Number.isNaN(compartmentId)) {
    items = items.filter((item) => item.compartmentId === compartmentId);
  }

  res.json({ medicines: items });
});

router.post('/', requireAuth, async (req: AuthRequest, res) => {
  const parsed = medicineSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid medicine data', details: parsed.error.flatten() });
    return;
  }

  const userId = req.user!.id;
  const data = parsed.data;
  const todayIST = getTodayIST();

  const [compRows] = await pool.query<any[]>(
    'SELECT id FROM compartments WHERE id = ? LIMIT 1',
    [data.compartmentId]
  );
  if (compRows.length === 0) {
    res.status(400).json({ error: 'Selected compartment does not exist' });
    return;
  }

  const [result] = await pool.query<any>(
    `INSERT INTO medicines (user_id, compartment_id, name, batch_number, mfg_date, expiry_date, quantity, notes, added_date)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      userId,
      data.compartmentId,
      data.name,
      data.batchNumber,
      data.mfgDate ?? null,
      data.expiryDate,
      data.quantity,
      data.notes ?? null,
      todayIST,
    ]
  );

  await syncAlertsForMedicine(result.insertId, userId);

  res.status(201).json({ id: result.insertId, message: 'Medicine saved successfully' });
});

router.put('/:id', requireAuth, async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (Number.isNaN(id)) {
    res.status(400).json({ error: 'Invalid medicine ID' });
    return;
  }

  const parsed = medicineSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid medicine data', details: parsed.error.flatten() });
    return;
  }

  const userId = req.user!.id;
  const data = parsed.data;

  const [result] = await pool.query<any>(
    `UPDATE medicines
     SET compartment_id = ?, name = ?, batch_number = ?, mfg_date = ?, expiry_date = ?, quantity = ?, notes = ?
     WHERE id = ? AND user_id = ?`,
    [
      data.compartmentId,
      data.name,
      data.batchNumber,
      data.mfgDate ?? null,
      data.expiryDate,
      data.quantity,
      data.notes ?? null,
      id,
      userId,
    ]
  );

  if (result.affectedRows === 0) {
    res.status(404).json({ error: 'Medicine not found' });
    return;
  }

  await syncAlertsForMedicine(id, userId);
  res.json({ message: 'Medicine updated successfully' });
});

router.delete('/:id', requireAuth, async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (Number.isNaN(id)) {
    res.status(400).json({ error: 'Invalid medicine ID' });
    return;
  }

  const [result] = await pool.query<any>('DELETE FROM medicines WHERE id = ? AND user_id = ?', [
    id,
    req.user!.id,
  ]);
  if (result.affectedRows === 0) {
    res.status(404).json({ error: 'Medicine not found' });
    return;
  }

  res.json({ message: 'Medicine deleted successfully' });
});

export default router;
