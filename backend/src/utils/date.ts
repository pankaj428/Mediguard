/**
 * Date helpers normalized strictly to Asia/Kolkata calendar dates (YYYY-MM-DD)
 * so expiry status calculations never drift around midnight UTC.
 */
export function getTodayIST(): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(new Date());
}

export function diffDaysIST(targetDateStr: string, fromDateStr = getTodayIST()): number {
  const [ty, tm, td] = targetDateStr.split('-').map(Number);
  const [fy, fm, fd] = fromDateStr.split('-').map(Number);
  const targetUtc = Date.UTC(ty, tm - 1, td);
  const fromUtc = Date.UTC(fy, fm - 1, fd);
  return Math.round((targetUtc - fromUtc) / (1000 * 60 * 60 * 24));
}

export type ExpiryStatus = 'SAFE' | 'EXPIRING_SOON' | 'EXPIRED';

export function computeExpiryStatus(expiryDateStr: string, todayStr = getTodayIST()): {
  status: ExpiryStatus;
  daysRemaining: number;
} {
  const daysRemaining = diffDaysIST(expiryDateStr, todayStr);
  if (daysRemaining < 0) {
    return { status: 'EXPIRED', daysRemaining };
  }
  if (daysRemaining <= 30) {
    return { status: 'EXPIRING_SOON', daysRemaining };
  }
  return { status: 'SAFE', daysRemaining };
}
