import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { pool } from '../config/db';
import { env } from '../config/env';

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

async function ensureColumn(table: string, column: string, definition: string): Promise<void> {
  const [cols] = await pool.query<any[]>(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, column]
  );
  if (cols.length === 0) {
    await pool.query(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export async function initializeDatabase(): Promise<void> {
  const migrationPath = path.join(__dirname, 'migrations', '001_initial_schema.sql');
  const sql = fs.readFileSync(migrationPath, 'utf-8');

  await pool.query(sql);

  // Additive hardware-control columns (safe for existing databases)
  await ensureColumn('notification_settings', 'buzzer_muted', 'BOOLEAN NOT NULL DEFAULT FALSE');
  await ensureColumn('notification_settings', 'lcd_backlight', 'BOOLEAN NOT NULL DEFAULT TRUE');
  await ensureColumn('notification_settings', 'lcd_show_all_medicines', 'BOOLEAN NOT NULL DEFAULT TRUE');
  await ensureColumn('notification_settings', 'expired_repeat_minutes', 'INT UNSIGNED NOT NULL DEFAULT 5');
  await ensureColumn('notification_settings', 'expiring_repeat_minutes', 'INT UNSIGNED NOT NULL DEFAULT 10');
  await ensureColumn(
    'notification_settings',
    'lcd_display_mode',
    "ENUM('AUTO', 'NORMAL', 'ALERT') NOT NULL DEFAULT 'AUTO'"
  );
  await pool.query('ALTER TABLE medicines MODIFY COLUMN batch_number VARCHAR(80) NULL');

  await ensureColumn('devices', 'pending_command', 'VARCHAR(64) NULL');
  await ensureColumn('devices', 'pending_command_id', 'INT UNSIGNED NOT NULL DEFAULT 0');
  await ensureColumn('devices', 'pending_wifi_ssid', 'VARCHAR(100) NULL');
  await ensureColumn('devices', 'pending_wifi_password', 'VARCHAR(100) NULL');
  await ensureColumn('devices', 'pending_wifi_id', 'INT UNSIGNED NOT NULL DEFAULT 0');

  // Seed 3 physical cabinet compartments
  const compartments = [
    ['COMP-A', 'Compartment A (Top Shelf)', 'General & Fever / Pain Relief Medicines'],
    ['COMP-B', 'Compartment B (Middle Shelf)', 'Antibiotics & Prescription Medicines'],
    ['COMP-C', 'Compartment C (Bottom Shelf)', 'First Aid, Syrups & Emergency Care'],
  ];

  for (const [code, name, description] of compartments) {
    await pool.query(
      `INSERT INTO compartments (code, name, description)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE name = VALUES(name), description = VALUES(description)`,
      [code, name, description]
    );
  }

  // Seed default exhibition user if not exists
  const [existingUsers] = await pool.query<any[]>(
    'SELECT id FROM users WHERE email = ? LIMIT 1',
    [env.seed.adminEmail]
  );

  let adminUserId: number;
  if (existingUsers.length === 0) {
    const passwordHash = await bcrypt.hash(env.seed.adminPassword, 10);
    const [result] = await pool.query<any>(
      'INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)',
      [env.seed.adminName, env.seed.adminEmail, passwordHash, 'ADMIN']
    );
    adminUserId = result.insertId;
  } else {
    adminUserId = existingUsers[0].id;
  }

  // Seed notification settings for user
  await pool.query(
    `INSERT IGNORE INTO notification_settings (user_id) VALUES (?)`,
    [adminUserId]
  );

  // Seed default ESP32 smart cabinet device
  const tokenHash = hashToken(env.seed.deviceToken);
  await pool.query(
    `INSERT INTO devices (device_name, device_code, token_hash, status)
     VALUES (?, ?, ?, 'OFFLINE')
     ON DUPLICATE KEY UPDATE device_name = VALUES(device_name), token_hash = VALUES(token_hash)`,
    [env.seed.deviceName, env.seed.deviceCode, tokenHash]
  );
}

if (require.main === module) {
  initializeDatabase()
    .then(() => {
      console.log('Database schema initialized and seeded successfully.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Database initialization failed:', err);
      process.exit(1);
    });
}
