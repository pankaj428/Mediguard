import express from 'express';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import cron from 'node-cron';
import { env } from './config/env';
import { testDbConnection } from './config/db';
import { getTodayIST } from './utils/date';
import authRoutes from './routes/auth.routes';
import compartmentsRoutes from './routes/compartments.routes';
import medicinesRoutes from './routes/medicines.routes';
import dashboardRoutes from './routes/dashboard.routes';
import alertsRoutes from './routes/alerts.routes';
import settingsRoutes from './routes/settings.routes';
import iotRoutes from './routes/iot.routes';
import ocrRoutes from './routes/ocr.routes';
import { initializeDatabase } from './db/init';
import { syncAllMedicineAlerts } from './services/expiry.service';

export function createApp() {
  const app = express();

  app.use(
    cors({
      origin: env.corsOrigin === '*' ? true : env.corsOrigin.split(',').map((s) => s.trim()),
      credentials: true,
    })
  );
  app.use(express.json({ limit: '6mb' }));

  app.use((req, _res, next) => {
    console.log(`[${new Date().toISOString()}] ${req.method} ${req.path}`);
    next();
  });

  app.use(
    '/api',
    rateLimit({
      windowMs: 60 * 1000,
      max: 240,
      standardHeaders: true,
      legacyHeaders: false,
      skip: (req) => req.path.startsWith('/iot'),
    })
  );

  app.get('/api/health', async (_req, res) => {
    let dbConnected = false;
    try {
      dbConnected = await testDbConnection();
    } catch {
      dbConnected = false;
    }

    res.status(dbConnected ? 200 : 503).json({
      status: dbConnected ? 'ok' : 'degraded',
      service: 'mediguard-backend',
      timezone: env.tz,
      todayIST: getTodayIST(),
      database: dbConnected ? 'connected' : 'disconnected',
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/compartments', compartmentsRoutes);
  app.use('/api/medicines', medicinesRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/alerts', alertsRoutes);
  app.use('/api/settings', settingsRoutes);
  app.use('/api/iot', iotRoutes);
  app.use('/api/ocr', ocrRoutes);

  app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('Unhandled API error:', err);
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}

if (require.main === module) {
  const app = createApp();
  app.listen(env.port, '0.0.0.0', () => {
    console.log(`MediGuard API listening on http://0.0.0.0:${env.port} (${env.tz})`);

    // Ensure schema & default seed rows exist on fresh cloud DBs, then sync expiry alerts
    initializeDatabase()
      .then(() => syncAllMedicineAlerts())
      .catch((err) => console.error('Initial DB init / expiry sync skipped:', err.message));
    cron.schedule(
      '0 * * * *',
      () => {
        syncAllMedicineAlerts().catch((err) => console.error('Scheduled expiry sync error:', err));
      },
      { timezone: 'Asia/Kolkata' }
    );
  });
}
