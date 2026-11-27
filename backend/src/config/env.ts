import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

export const env = {
  port: Number(process.env.PORT) || 4000,
  nodeEnv: process.env.NODE_ENV || 'development',
  tz: process.env.TZ || 'Asia/Kolkata',
  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT) || 3306,
    name: process.env.DB_NAME || 'mediguard',
    user: process.env.DB_USER || 'mediguard_user',
    password: process.env.DB_PASSWORD || 'mediguard_pass',
    ssl: process.env.DB_SSL === 'true',
    sslRejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED === 'true',
  },
  jwtSecret: process.env.JWT_SECRET || 'dev_insecure_jwt_secret_replace_in_env',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  corsOrigin: process.env.CORS_ORIGIN || '*',
  seed: {
    adminName: process.env.SEED_ADMIN_NAME || 'MediGuard Demo',
    adminEmail: process.env.SEED_ADMIN_EMAIL || 'demo@mediguard.local',
    adminPassword: process.env.SEED_ADMIN_PASSWORD || 'mediguard123',
    deviceCode: process.env.ESP32_DEVICE_CODE || 'CABINET-01',
    deviceName: process.env.ESP32_DEVICE_NAME || 'Smart Cabinet Prototype',
    deviceToken: process.env.ESP32_DEVICE_TOKEN || 'mediguard_esp32_local_token_change_me',
  },
};
