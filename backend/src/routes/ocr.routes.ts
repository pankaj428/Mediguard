import { execFile } from 'child_process';
import crypto from 'crypto';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { promisify } from 'util';
import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth';

const execFileAsync = promisify(execFile);
const router = Router();

const scanSchema = z.object({
  imageBase64: z.string().min(32),
});

const VISION_BIN = path.resolve(process.cwd(), 'bin', 'vision-ocr');

router.post('/scan', requireAuth, async (req, res) => {
  const parsed = scanSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid image data is required' });
    return;
  }

  // Only available on macOS when compiled vision-ocr binary exists
  if (process.platform !== 'darwin') {
    res.status(501).json({ error: 'Local Vision OCR binary unavailable on Linux', fallback: true });
    return;
  }
  try {
    await fs.access(VISION_BIN);
  } catch {
    res.status(501).json({ error: 'Local Vision OCR binary unavailable', fallback: true });
    return;
  }

  const match = parsed.data.imageBase64.match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/i);
  const ext = match ? (match[1].toLowerCase() === 'png' ? 'png' : 'jpg') : 'jpg';
  const base64Body = match ? match[2] : parsed.data.imageBase64;
  const tempFile = path.join(os.tmpdir(), `mediguard-ocr-${crypto.randomUUID()}.${ext}`);

  try {
    await fs.writeFile(tempFile, Buffer.from(base64Body, 'base64'));
    const { stdout } = await execFileAsync(VISION_BIN, [tempFile], { timeout: 45000 });
    res.json({
      engine: 'apple-vision',
      rawText: stdout.trim(),
    });
  } catch (err) {
    console.error('Vision OCR execution error:', err);
    res.status(500).json({ error: 'Vision OCR failed', fallback: true });
  } finally {
    await fs.unlink(tempFile).catch(() => undefined);
  }
});

export default router;
