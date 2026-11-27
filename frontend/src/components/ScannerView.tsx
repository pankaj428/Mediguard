import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Camera,
  Upload,
  ScanText,
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
  RotateCw,
} from 'lucide-react';
import { createWorker, type Worker } from 'tesseract.js';
import { api } from '../services/api';
import type { Compartment } from '../types';
import { parseMedicineOcrText, type ParsedOcrResult } from '../utils/ocrParser';
import { DatePicker } from './DatePicker';

interface ScannerViewProps {
  compartments: Compartment[];
  onSaveMedicine: (payload: {
    name: string;
    batchNumber?: string | null;
    mfgDate: string | null;
    expiryDate: string;
    quantity: number;
    compartmentId: number;
    notes: string | null;
  }) => Promise<void>;
  onSavedNavigate: () => void;
}

const SCANNER_DRAFT_KEY = 'mediguard_scanner_draft';

interface ScannerDraft {
  showVerifyForm: boolean;
  name: string;
  batchNumber: string;
  mfgDate: string;
  expiryDate: string;
  quantity: string;
  compartmentId: string;
  notes: string;
  rawText: string;
}

function loadScannerDraft(): Partial<ScannerDraft> {
  try {
    const raw = localStorage.getItem(SCANNER_DRAFT_KEY);
    return raw ? (JSON.parse(raw) as Partial<ScannerDraft>) : {};
  } catch {
    return {};
  }
}

function prepareImageCanvas(
  source: HTMLImageElement | HTMLVideoElement,
  rotationDeg = 0,
  enhanceContrast = false
): string {
  const srcW = source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth;
  const srcH = source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight;
  const maxDim = enhanceContrast ? 1100 : 1600;
  const scale = Math.min(1.2, maxDim / Math.max(srcW, srcH, 1));
  const w = Math.max(1, Math.round(srcW * scale));
  const h = Math.max(1, Math.round(srcH * scale));

  const swap = rotationDeg === 90 || rotationDeg === 270;
  const canvas = document.createElement('canvas');
  canvas.width = swap ? h : w;
  canvas.height = swap ? w : h;

  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((rotationDeg * Math.PI) / 180);
  ctx.drawImage(source, -w / 2, -h / 2, w, h);
  ctx.restore();

  if (enhanceContrast) {
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = imageData.data;
    const contrast = 1.5;
    for (let i = 0; i < d.length; i += 4) {
      const gray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      const adjusted = Math.max(0, Math.min(255, (gray - 128) * contrast + 128));
      d[i] = adjusted;
      d[i + 1] = adjusted;
      d[i + 2] = adjusted;
    }
    ctx.putImageData(imageData, 0, 0);
  }

  return canvas.toDataURL('image/jpeg', 0.92);
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function scoreParsedResult(r: ParsedOcrResult): number {
  return (
    (r.expiryDate ? 4 : 0) +
    (r.batchNumber ? 2 : 0) +
    (r.mfgDate ? 1 : 0) +
    (r.name ? 1 : 0)
  );
}

export function ScannerView({ compartments, onSaveMedicine, onSavedNavigate }: ScannerViewProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const workerRef = useRef<Promise<Worker> | null>(null);
  const initialDraft = useRef<Partial<ScannerDraft>>(loadScannerDraft()).current;

  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [originalUrl, setOriginalUrl] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [rotation, setRotation] = useState(0);
  const [ocrProgress, setOcrProgress] = useState<number | null>(null);
  const [ocrStatusText, setOcrStatusText] = useState('Scanning medicine...');
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [rawText, setRawText] = useState(initialDraft.rawText ?? '');
  const [showVerifyForm, setShowVerifyForm] = useState(Boolean(initialDraft.showVerifyForm));

  const [name, setName] = useState(initialDraft.name ?? '');
  const [batchNumber, setBatchNumber] = useState(initialDraft.batchNumber ?? '');
  const [mfgDate, setMfgDate] = useState(initialDraft.mfgDate ?? '');
  const [expiryDate, setExpiryDate] = useState(initialDraft.expiryDate ?? '');
  const [quantity, setQuantity] = useState(initialDraft.quantity ?? '1');
  const [compartmentId, setCompartmentId] = useState(
    initialDraft.compartmentId || String(compartments[0]?.id ?? '')
  );
  const [notes, setNotes] = useState(initialDraft.notes ?? '');
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  function getTesseractWorker(): Promise<Worker> {
    if (!workerRef.current) {
      workerRef.current = createWorker('eng');
    }
    return workerRef.current;
  }

  useEffect(() => {
    return () => {
      stopCamera();
      if (workerRef.current) {
        workerRef.current.then((w) => w.terminate()).catch(() => undefined);
        workerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!compartmentId && compartments[0]) {
      setCompartmentId(String(compartments[0].id));
    }
  }, [compartments, compartmentId]);

  useEffect(() => {
    try {
      const draft: ScannerDraft = {
        showVerifyForm,
        name,
        batchNumber,
        mfgDate,
        expiryDate,
        quantity,
        compartmentId,
        notes,
        rawText,
      };
      localStorage.setItem(SCANNER_DRAFT_KEY, JSON.stringify(draft));
    } catch {
      // Ignore storage errors
    }
  }, [showVerifyForm, name, batchNumber, mfgDate, expiryDate, quantity, compartmentId, notes, rawText]);

  function stopCamera() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
  }

  async function startCamera() {
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Live camera preview requires HTTPS or localhost. Use "Take Photo / Upload" below.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
      });
      streamRef.current = stream;
      setCameraOpen(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      });
    } catch {
      setCameraError(
        'Camera permission blocked on HTTP. Please use the "Take Photo / Upload" button below.'
      );
    }
  }

  function applyParsedResult(parsed: ParsedOcrResult) {
    setRawText(parsed.rawText);
    setName(parsed.name);
    setBatchNumber(parsed.batchNumber);
    setMfgDate(parsed.mfgDate);
    setExpiryDate(parsed.expiryDate);
    setShowVerifyForm(true);

    if (!parsed.expiryDate) {
      setOcrError(
        'Expiry date was not clearly readable. Please check the photo or enter the date manually below.'
      );
    }
  }

  async function runSmartOcr(sourceImg: HTMLImageElement, startDeg = 0, singleRotationOnly = false) {
    setOcrError(null);
    setOcrProgress(30);
    setOcrStatusText('Analyzing medicine packaging...');
    setSaveMessage(null);

    try {
      // 1. Primary fast local Vision OCR (reads 0°, 90°, 180°, 270° in <1s)
      const naturalImage = prepareImageCanvas(sourceImg, startDeg, false);
      try {
        const visionRes = await api.scanOcr(naturalImage);
        if (visionRes.rawText) {
          setOcrProgress(100);
          applyParsedResult(parseMedicineOcrText(visionRes.rawText));
          return;
        }
      } catch {
        // Fallback to browser Tesseract.js if backend Vision OCR isn't available
      }

      // 2. Fallback: Tesseract.js in browser
      const worker = await getTesseractWorker();
      const angles = singleRotationOnly ? [startDeg] : [startDeg, (startDeg + 180) % 360];
      let bestParsed: ParsedOcrResult | null = null;
      const combinedTexts: string[] = [];

      for (let i = 0; i < angles.length; i += 1) {
        const deg = angles[i];
        setOcrStatusText(i === 0 ? 'Running fallback OCR...' : 'Checking upside-down text...');
        setOcrProgress(i === 0 ? 55 : 85);

        const processed = prepareImageCanvas(sourceImg, deg, true);
        const result = await worker.recognize(processed);
        const text = result.data.text || '';
        const parsed = parseMedicineOcrText(text);
        if (text.trim()) combinedTexts.push(text.trim());

        if (!bestParsed || scoreParsedResult(parsed) > scoreParsedResult(bestParsed)) {
          bestParsed = parsed;
        }
        if (parsed.expiryDate || parsed.mfgDate) break;
      }

      applyParsedResult(bestParsed ?? parseMedicineOcrText(combinedTexts.join('\n')));
    } catch {
      workerRef.current = null;
      setOcrError('OCR engine failed. Switched to manual entry so you can still add the medicine.');
      setShowVerifyForm(true);
    } finally {
      setOcrProgress(null);
    }
  }

  async function handleCaptureFrame() {
    if (!videoRef.current) return;
    const rawDataUrl = prepareImageCanvas(videoRef.current, 0, false);
    stopCamera();
    if (!rawDataUrl) return;
    setOriginalUrl(rawDataUrl);
    setPreviewUrl(rawDataUrl);
    setRotation(0);
    const img = await loadImageElement(rawDataUrl);
    await runSmartOcr(img, 0, false);
  }

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    stopCamera();
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = reader.result as string;
      setOriginalUrl(dataUrl);
      setRotation(0);
      const img = await loadImageElement(dataUrl);
      const preview = prepareImageCanvas(img, 0, false);
      setPreviewUrl(preview || dataUrl);
      await runSmartOcr(img, 0, false);
    };
    reader.readAsDataURL(file);
  }

  async function handleRotateAndRescan() {
    if (!originalUrl || ocrProgress !== null) return;
    const nextDeg = (rotation + 90) % 360;
    setRotation(nextDeg);
    const img = await loadImageElement(originalUrl);
    const preview = prepareImageCanvas(img, nextDeg, false);
    setPreviewUrl(preview);
    await runSmartOcr(img, nextDeg, true);
  }

  function resetScanner() {
    localStorage.removeItem(SCANNER_DRAFT_KEY);
    setOriginalUrl(null);
    setPreviewUrl(null);
    setRotation(0);
    setRawText('');
    setOcrError(null);
    setShowVerifyForm(false);
    setName('');
    setBatchNumber('');
    setMfgDate('');
    setExpiryDate('');
    setQuantity('1');
    setNotes('');
  }

  async function handleConfirmSave(e: FormEvent) {
    e.preventDefault();
    if (!expiryDate) {
      setOcrError('Please select an expiry date before saving.');
      return;
    }
    setSaving(true);
    setOcrError(null);
    try {
      await onSaveMedicine({
        name: name.trim(),
        batchNumber: batchNumber.trim() || null,
        mfgDate: mfgDate || null,
        expiryDate,
        quantity: Number(quantity) || 1,
        compartmentId: Number(compartmentId),
        notes: notes.trim() || null,
      });
      setSaveMessage('Medicine verified and saved successfully!');
      resetScanner();
      onSavedNavigate();
    } catch (err) {
      setOcrError(err instanceof Error ? err.message : 'Failed to save medicine');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {/* Left: Capture Card */}
      <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Medicine Package Scanner</h2>
            <p className="text-xs text-slate-500">
              Fast multi-angle OCR scan for medicine strips, cartons, and labels.
            </p>
          </div>
          {(previewUrl || showVerifyForm) && (
            <button
              type="button"
              onClick={resetScanner}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>
          )}
        </div>

        <div className="mt-4 flex flex-wrap gap-2.5">
          {!cameraOpen ? (
            <button
              type="button"
              onClick={startCamera}
              className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-teal-700"
            >
              <Camera className="h-4 w-4" />
              Open Live Camera
            </button>
          ) : (
            <button
              type="button"
              onClick={handleCaptureFrame}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-emerald-700"
            >
              <ScanText className="h-4 w-4" />
              Capture &amp; Scan
            </button>
          )}

          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
            <Upload className="h-4 w-4" />
            Take Photo / Upload
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleFileChange}
              className="hidden"
            />
          </label>

          {originalUrl && (
            <button
              type="button"
              onClick={handleRotateAndRescan}
              disabled={ocrProgress !== null}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RotateCw className="h-4 w-4" />
              Rotate 90°
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowVerifyForm(true)}
            className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-50"
          >
            Manual Entry
          </button>
        </div>

        {cameraError && (
          <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            {cameraError}
          </div>
        )}

        {cameraOpen && (
          <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-black">
            <video ref={videoRef} autoPlay playsInline className="max-h-72 w-full object-contain" />
          </div>
        )}

        {previewUrl && !cameraOpen && (
          <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
            <img src={previewUrl} alt="Captured medicine" className="max-h-72 w-full object-contain" />
          </div>
        )}

        {ocrProgress !== null && (
          <div className="mt-4 rounded-xl border border-teal-200 bg-teal-50 p-3">
            <div className="flex items-center justify-between text-xs font-medium text-teal-800">
              <span>{ocrStatusText}</span>
              <span>{ocrProgress}%</span>
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-teal-100">
              <div
                className="h-full bg-teal-600 transition-all"
                style={{ width: `${ocrProgress}%` }}
              />
            </div>
          </div>
        )}

        {rawText && (
          <div className="mt-4">
            <p className="mb-1 text-xs font-medium text-slate-600">Extracted Raw OCR Text</p>
            <pre className="max-h-36 overflow-auto rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs whitespace-pre-wrap text-slate-700">
              {rawText}
            </pre>
          </div>
        )}
      </div>

      {/* Right: Mandatory Verification Screen */}
      <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-start gap-2">
          <CheckCircle2 className="mt-0.5 h-5 w-5 text-teal-600" />
          <div>
            <h2 className="text-base font-semibold text-slate-900">Verify &amp; Confirm Details</h2>
            <p className="text-xs text-slate-500">
              Always verify OCR-extracted expiry dates before saving to your medicine cabinet.
            </p>
          </div>
        </div>

        {saveMessage && (
          <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
            {saveMessage}
          </div>
        )}

        {ocrError && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{ocrError}</span>
          </div>
        )}

        {!showVerifyForm ? (
          <div className="mt-8 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center">
            <ScanText className="mx-auto h-8 w-8 text-slate-400" />
            <p className="mt-2 text-sm font-medium text-slate-700">No scan processed yet</p>
            <p className="mt-1 text-xs text-slate-500">
              Capture a medicine photo on the left or click &quot;Manual Entry&quot;.
            </p>
          </div>
        ) : (
          <form onSubmit={handleConfirmSave} className="mt-4 space-y-3.5">
            <div className="min-w-0">
              <label className="mb-1 block text-xs font-medium text-slate-700">Medicine Name *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Montair-LC"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="min-w-0">
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Batch Number <span className="font-normal text-slate-400">(Optional)</span>
                </label>
                <input
                  type="text"
                  value={batchNumber}
                  onChange={(e) => setBatchNumber(e.target.value)}
                  placeholder="e.g., 6SN1206"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div className="min-w-0">
                <label className="mb-1 block text-xs font-medium text-slate-700">Quantity *</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="min-w-0">
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Mfg Date <span className="font-normal text-slate-400">(Optional)</span>
                </label>
                <DatePicker
                  value={mfgDate}
                  onChange={setMfgDate}
                  placeholder="Pick mfg date"
                  presetMode="mfg"
                />
              </div>
              <div className="min-w-0">
                <label className="mb-1 block text-xs font-medium text-slate-700">Expiry Date *</label>
                <DatePicker
                  value={expiryDate}
                  onChange={setExpiryDate}
                  placeholder="Pick expiry date"
                  required
                  hasError={Boolean(ocrError && !expiryDate)}
                  presetMode="expiry"
                />
              </div>
            </div>

            <div className="min-w-0">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Storage Compartment *
              </label>
              <select
                required
                value={compartmentId}
                onChange={(e) => setCompartmentId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              >
                {compartments.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="min-w-0">
              <label className="mb-1 block text-xs font-medium text-slate-700">Notes (Optional)</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Any dosage or storage notes"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full rounded-xl bg-teal-600 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Confirm & Save Medicine'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
