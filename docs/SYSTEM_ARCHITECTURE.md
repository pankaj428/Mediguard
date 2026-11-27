# MediGuard – System Architecture

Simple, exhibition-ready IoT architecture running locally on one laptop + local Wi-Fi/mobile hotspot (no cloud or paid APIs required).

```text
+--------------------------+       +---------------------------+
| Web & Mobile Browser     |       | ESP32 Smart Cabinet       |
| React + Vite + Tailwind  |       | - 16x2 I2C LCD (PCF8574)  |
| - Tesseract.js OCR       |       | - Buzzer (NPN Transistor) |
| - SpeechSynthesis Voice  |       | - Wi-Fi REST Polling      |
+------------+-------------+       +-------------+-------------+
             |                                   |
             | REST API (JWT Bearer)             | REST API (X-Device-Token)
             v                                   v
+--------------------------------------------------------------+
|          Backend API (Node.js + Express + TypeScript)        |
|  - Expiry Engine (Asia/Kolkata)                              |
|  - Duplicate-free Alert Engine                               |
|  - Validation, Rate Limiting, Request Logging                |
+------------------------------+-------------------------------+
                               |
                               v
+--------------------------------------------------------------+
|                MySQL 8.0 (Docker Container)                  |
+--------------------------------------------------------------+
```

## Key Design Choices
- **3 Physical Compartments, Unlimited Software Records**: Compartments (`COMP-A`, `COMP-B`, `COMP-C`) each store multiple medicines tracked independently in MySQL.
- **Offline-Friendly OCR**: Uses `Tesseract.js` in the browser with a mandatory verification form and manual entry fallback.
- **Safe Hardware Control**: ESP32 polls `GET /api/iot/alerts` over Wi-Fi and triggers the buzzer only once per new `alert_id`.
