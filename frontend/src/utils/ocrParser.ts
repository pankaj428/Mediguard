export interface ParsedOcrResult {
  name: string;
  batchNumber: string;
  mfgDate: string;
  expiryDate: string;
  rawText: string;
}

const MONTHS: Record<string, string> = {
  jan: '01', january: '01',
  feb: '02', february: '02',
  mar: '03', march: '03',
  apr: '04', april: '04',
  may: '05',
  jun: '06', june: '06',
  jul: '07', july: '07',
  aug: '08', august: '08',
  sep: '09', sept: '09', september: '09',
  oct: '10', october: '10',
  nov: '11', november: '11',
  dec: '12', december: '12',
};

const KNOWN_MEDICINES: Array<{ pattern: RegExp; displayName: string }> = [
  { pattern: /montair|montelukast.*levo|levo.*montelukast|montelukast/i, displayName: 'Montair-LC' },
  { pattern: /dolo[\s-]*650/i, displayName: 'Dolo 650' },
  { pattern: /crocin/i, displayName: 'Crocin' },
  { pattern: /paracetamol|acetaminophen/i, displayName: 'Paracetamol' },
  { pattern: /augmentin/i, displayName: 'Augmentin 625' },
  { pattern: /amoxicillin|amoxycillin/i, displayName: 'Amoxicillin' },
  { pattern: /azithromycin|azithral/i, displayName: 'Azithromycin' },
  { pattern: /cetirizine|okacet|cetzine/i, displayName: 'Cetirizine' },
  { pattern: /pantoprazole|pan[\s-]*d|pan[\s-]*40/i, displayName: 'Pantoprazole' },
  { pattern: /combiflam/i, displayName: 'Combiflam' },
  { pattern: /calpol/i, displayName: 'Calpol' },
  { pattern: /allegra|fexofenadine/i, displayName: 'Allegra' },
];

function lastDayOfMonth(year: number, month: number): string {
  const d = new Date(Date.UTC(year, month, 0));
  return String(d.getUTCDate()).padStart(2, '0');
}

function normalizeYear(y: string): number {
  const num = Number(y);
  return y.length === 2 ? 2000 + num : num;
}

function cleanDateDigits(text: string): string {
  return text.replace(/(?<=\d)[Oo](?=\d)|(?<=\b)[Oo](?=\d)/g, '0');
}

export function extractDateFromFragment(rawFragment: string): string {
  const fragment = cleanDateDigits(rawFragment);

  // DD/MM/YYYY or DD-MM-YYYY or DD.MM.YY
  const dmy = fragment.match(/\b(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})\b/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = normalizeYear(dmy[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31 && year >= 2000 && year <= 2099) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  // MM/YYYY or MM/YY
  const my = fragment.match(/\b(0?[1-9]|1[0-2])[./-](\d{2,4})\b/);
  if (my) {
    const month = Number(my[1]);
    const year = normalizeYear(my[2]);
    if (year >= 2000 && year <= 2099) {
      return `${year}-${String(month).padStart(2, '0')}-${lastDayOfMonth(year, month)}`;
    }
  }

  // MMM YYYY, MMM-YY, or MMMYY (e.g., AUG 2027, NOV-26, JUN26, MAY 28)
  const wordMonth = fragment.match(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)[.\s,/-]*(\d{2,4})\b/i
  );
  if (wordMonth) {
    const monthStr = MONTHS[wordMonth[1].toLowerCase()];
    const year = normalizeYear(wordMonth[2]);
    if (monthStr && year >= 2000 && year <= 2099) {
      return `${year}-${monthStr}-${lastDayOfMonth(year, Number(monthStr))}`;
    }
  }

  return '';
}

function extractAllDates(rawText: string): string[] {
  const text = cleanDateDigits(rawText);
  const found: string[] = [];
  const patterns = [
    /\b\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\b/g,
    /\b(?:0?[1-9]|1[0-2])[./-]\d{2,4}\b/g,
    /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)[.\s,/-]*\d{2,4}\b/gi,
  ];
  for (const re of patterns) {
    const matches = text.match(re) || [];
    for (const m of matches) {
      const parsed = extractDateFromFragment(m);
      if (parsed && !found.includes(parsed)) {
        found.push(parsed);
      }
    }
  }
  return found.sort();
}

export function parseMedicineOcrText(rawText: string): ParsedOcrResult {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 2);

  let batchNumber = '';
  let mfgDate = '';
  let expiryDate = '';
  let name = '';

  for (const line of lines) {
    if (!batchNumber) {
      const batchMatch = line.match(
        /(?:b\.?\s*no\.?|batch(?:\s*no\.?)?|lot(?:\s*no\.?)?)[:.\s#-]*([A-Z0-9-]{4,20})/i
      );
      if (batchMatch) {
        batchNumber = batchMatch[1].toUpperCase();
      }
    }

    const mfgSegment = line.match(/(?:mfg|mfd|med|afd|manufactured)[.\s,:;-]*([^\n]{4,24})/i);
    if (!mfgDate && mfgSegment) {
      const beforeExp = mfgSegment[1].split(/exp/i)[0];
      mfgDate = extractDateFromFragment(beforeExp);
    }

    const expSegment = line.match(/(?:exp|expiry|use\s*before|best\s*before)[.\s,:;-]*([^\n]{4,24})/i);
    if (!expiryDate && expSegment) {
      expiryDate = extractDateFromFragment(expSegment[1]);
    }
  }

  // Fallback: scan remaining dates, but NEVER copy mfgDate into expiryDate
  if (!expiryDate || !mfgDate) {
    const allDates = extractAllDates(rawText);
    const nonMfgDates = allDates.filter((d) => d !== mfgDate);
    if (!expiryDate && nonMfgDates.length > 0) {
      expiryDate = nonMfgDates[nonMfgDates.length - 1];
    }
    if (!mfgDate && allDates.length > 1) {
      const candidateMfg = allDates[0];
      if (candidateMfg !== expiryDate) {
        mfgDate = candidateMfg;
      }
    }
  }

  // First check known medicine names/compositions in raw OCR text
  for (const item of KNOWN_MEDICINES) {
    if (item.pattern.test(rawText)) {
      name = item.displayName;
      break;
    }
  }

  // Otherwise pick the cleanest readable line (reject noisy all-caps/2-letter OCR fragments)
  if (!name) {
    const ignorePattern =
      /^(batch|b\.?\s*no|mfg|mfd|exp|mrp|rs\.?|incl|lot|use\s*before|store\s*in|for\s*\d+\s*tabs|each\s*uncoated)/i;
    for (const line of lines) {
      if (/[~|\\[\]{}<>]/.test(line)) continue;
      const cleaned = line.replace(/[^a-zA-Z0-9\s.-]/g, '').trim();
      const words = cleaned.split(/\s+/).filter(Boolean);
      const hasRealWord = words.some((w) => /^[A-Z][a-z]{3,}$/.test(w) || /^[a-zA-Z]{5,}$/.test(w));
      const shortFragments = words.filter((w) => w.length <= 2).length;
      if (
        cleaned.length >= 5 &&
        hasRealWord &&
        shortFragments <= 1 &&
        !ignorePattern.test(cleaned)
      ) {
        name = cleaned.slice(0, 60);
        break;
      }
    }
  }

  return {
    name,
    batchNumber,
    mfgDate,
    expiryDate,
    rawText,
  };
}
