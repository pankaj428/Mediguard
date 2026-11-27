import { Router } from 'express';
import { pool } from '../config/db';
import { AuthRequest, requireAuth } from '../middleware/auth';
import { computeExpiryStatus, getTodayIST } from '../utils/date';

const router = Router();

router.get('/', requireAuth, async (req: AuthRequest, res) => {
  const userId = req.user!.id;
  const [compartments] = await pool.query<any[]>(
    'SELECT id, code, name, description FROM compartments ORDER BY id ASC'
  );
  const [medicines] = await pool.query<any[]>(
    'SELECT id, compartment_id, expiry_date FROM medicines WHERE user_id = ?',
    [userId]
  );

  const today = getTodayIST();
  const enriched = compartments.map((comp) => {
    const compMeds = medicines.filter((m) => m.compartment_id === comp.id);
    let safe = 0;
    let expiringSoon = 0;
    let expired = 0;

    for (const m of compMeds) {
      const { status } = computeExpiryStatus(m.expiry_date, today);
      if (status === 'SAFE') safe += 1;
      else if (status === 'EXPIRING_SOON') expiringSoon += 1;
      else expired += 1;
    }

    return {
      ...comp,
      totalMedicines: compMeds.length,
      safeCount: safe,
      expiringSoonCount: expiringSoon,
      expiredCount: expired,
    };
  });

  res.json({ compartments: enriched });
});

export default router;
