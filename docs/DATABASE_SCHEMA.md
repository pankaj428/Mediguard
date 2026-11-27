# MediGuard – Database Schema (MySQL 8.0)

All tables use `InnoDB`, `utf8mb4`, primary keys, foreign keys, indexes, and `created_at` / `updated_at` timestamps.

## Entities
1. **users**: Authenticated dashboard users (`id`, `name`, `email`, `password_hash`, `role`).
2. **compartments**: Physical cabinet slots (`id`, `code`, `name`, `description`). Seeded with `COMP-A`, `COMP-B`, `COMP-C`.
3. **medicines**: Individual medicine batches (`id`, `user_id`, `compartment_id`, `name`, `batch_number`, `mfg_date`, `expiry_date`, `quantity`, `notes`, `added_date`).
4. **notification_settings**: Per-user reminder intervals (`30`, `7`, `1`, `0`, `after expiry`), voice toggle, browser push toggle, and `lcd_cycle_seconds`.
5. **alert_history**: Generated alerts with unique `(medicine_id, alert_type)` constraint to prevent duplicate reminders, plus `acknowledged_at`.
6. **devices**: Registered ESP32 cabinets (`id`, `device_name`, `device_code`, `token_hash`, `status`, `last_seen_at`, `firmware_version`, `ip_address`).
7. **device_events**: Audit log of ESP32 polls, buzzer triggers, reconnects, and errors.
