# MediGuard – Setup Guide

## 1. Prerequisites
- Docker Desktop (running)
- Node.js 20+ and npm

## 2. Start MySQL via Docker
```bash
docker compose up -d
```

## 3. Configure & Run Backend
```bash
cd backend
cp .env.example .env
npm install
npm run db:init
npm run dev
```

## 4. Configure & Run Frontend
```bash
cd frontend
cp .env.example .env
npm install
npm run dev
```

Frontend runs on `http://localhost:5173` and Backend on `http://localhost:4000`.
