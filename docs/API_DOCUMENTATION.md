# MediGuard – API Overview

Base URL: `http://localhost:4000/api` (or `http://<LAPTOP_LAN_IP>:4000/api` for mobile & ESP32).

## Health
- `GET /api/health` — Backend & MySQL connectivity check.

## Auth (JWT)
- `POST /api/auth/register` — Register a user.
- `POST /api/auth/login` — Login and receive JWT token.
- `GET /api/auth/me` — Get current user profile.

## Medicines & Dashboard (JWT Protected)
- `GET /api/dashboard/summary` — Counts (`total`, `safe`, `expiringSoon`, `expired`) + upcoming expiries + active alerts.
- `GET /api/compartments` — List 3 physical compartments with medicine counts.
- `GET /api/medicines` — Search & filter medicines (`q`, `status`, `compartmentId`).
- `POST /api/medicines` — Add medicine (triggers expiry check).
- `PUT /api/medicines/:id` — Update medicine.
- `DELETE /api/medicines/:id` — Delete medicine.

## Alerts & Settings (JWT Protected)
- `GET /api/alerts` — List alerts (filterable by unacknowledged).
- `PATCH /api/alerts/:id/acknowledge` — Acknowledge alert.
- `GET /api/settings/notifications` — Get user alert preferences.
- `PUT /api/settings/notifications` — Update alert preferences.

## ESP32 IoT Endpoints (`X-Device-Token` Header)
- `GET /api/iot/alerts` — Compact alert payload for 16x2 LCD + `latestAlertId` for buzzer deduplication.
- `POST /api/iot/heartbeat` — Update ESP32 online status & IP.
- `POST /api/iot/events` — Log hardware events (buzzer triggered, error, reconnect).
