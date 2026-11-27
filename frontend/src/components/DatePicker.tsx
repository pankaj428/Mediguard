import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, ChevronDown, ChevronLeft, ChevronRight, X } from 'lucide-react';

export type DatePickerPresetMode = 'expiry' | 'mfg' | 'none';

interface DatePickerProps {
  value: string; // YYYY-MM-DD or ''
  onChange: (nextValue: string) => void;
  placeholder?: string;
  required?: boolean;
  hasError?: boolean;
  presetMode?: DatePickerPresetMode;
}

const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toYMD(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function parseYMD(value: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const d = new Date(year, month, day);
  if (d.getFullYear() !== year || d.getMonth() !== month || d.getDate() !== day) {
    return null;
  }
  return { year, month, day };
}

function formatReadableDate(value: string): string {
  const parsed = parseYMD(value);
  if (!parsed) return '';
  return `${pad2(parsed.day)} ${MONTHS_SHORT[parsed.month]} ${parsed.year}`;
}

function addOffset(days: number, months: number, years: number): string {
  const now = new Date();
  const target = new Date(
    now.getFullYear() + years,
    now.getMonth() + months,
    now.getDate() + days
  );
  return toYMD(target);
}

export function DatePicker({
  value,
  onChange,
  placeholder = 'Select date',
  required = false,
  hasError = false,
  presetMode = 'none',
}: DatePickerProps) {
  const today = useMemo(() => new Date(), []);
  const todayYMD = useMemo(() => toYMD(today), [today]);

  const parsedValue = useMemo(() => parseYMD(value), [value]);

  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState<number>(parsedValue?.year ?? today.getFullYear());
  const [viewMonth, setViewMonth] = useState<number>(parsedValue?.month ?? today.getMonth());
  const [popoverStyle, setPopoverStyle] = useState<{
    top: number;
    left: number;
    width: number;
  }>({ top: 0, left: 0, width: 304 });

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (parsedValue) {
      setViewYear(parsedValue.year);
      setViewMonth(parsedValue.month);
    }
  }, [parsedValue]);

  function updatePopoverPosition() {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const width = Math.min(308, window.innerWidth - 24);
    const estimatedHeight = presetMode === 'none' ? 320 : 376;

    let left = rect.left;
    if (left + width > window.innerWidth - 12) {
      left = Math.max(12, rect.right - width);
    }
    if (left < 12) left = 12;

    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    let top = rect.bottom + 8;
    if (spaceBelow < estimatedHeight && spaceAbove > spaceBelow) {
      top = Math.max(12, rect.top - estimatedHeight - 8);
    }

    setPopoverStyle({ top, left, width });
  }

  useEffect(() => {
    if (!open) return;
    updatePopoverPosition();

    function handleOutside(e: MouseEvent | TouchEvent) {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    }

    function handleReposition() {
      updatePopoverPosition();
    }

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open, presetMode]);

  const yearOptions = useMemo(() => {
    const baseYear = today.getFullYear();
    const minYear = Math.min(baseYear - 12, viewYear - 2);
    const maxYear = Math.max(baseYear + 15, viewYear + 2);
    const list: number[] = [];
    for (let y = minYear; y <= maxYear; y += 1) {
      list.push(y);
    }
    return list;
  }, [today, viewYear]);

  const calendarDays = useMemo(() => {
    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    const startWeekday = firstOfMonth.getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const daysInPrevMonth = new Date(viewYear, viewMonth, 0).getDate();

    const cells: Array<{
      ymd: string;
      dayNumber: number;
      inCurrentMonth: boolean;
    }> = [];

    for (let i = startWeekday - 1; i >= 0; i -= 1) {
      const d = daysInPrevMonth - i;
      const dt = new Date(viewYear, viewMonth - 1, d);
      cells.push({
        ymd: toYMD(dt),
        dayNumber: d,
        inCurrentMonth: false,
      });
    }

    for (let d = 1; d <= daysInMonth; d += 1) {
      const dt = new Date(viewYear, viewMonth, d);
      cells.push({
        ymd: toYMD(dt),
        dayNumber: d,
        inCurrentMonth: true,
      });
    }

    const remaining = 42 - cells.length;
    for (let d = 1; d <= remaining; d += 1) {
      const dt = new Date(viewYear, viewMonth + 1, d);
      cells.push({
        ymd: toYMD(dt),
        dayNumber: d,
        inCurrentMonth: false,
      });
    }

    return cells;
  }, [viewYear, viewMonth]);

  const presets = useMemo(() => {
    if (presetMode === 'expiry') {
      return [
        { label: 'Yesterday', getValue: () => addOffset(-1, 0, 0) },
        { label: '+5 Days', getValue: () => addOffset(5, 0, 0) },
        { label: '+6 Mos', getValue: () => addOffset(0, 6, 0) },
        { label: '+1 Yr', getValue: () => addOffset(0, 0, 1) },
        { label: '+2 Yrs', getValue: () => addOffset(0, 0, 2) },
        { label: '+3 Yrs', getValue: () => addOffset(0, 0, 3) },
      ];
    }
    if (presetMode === 'mfg') {
      return [
        { label: 'Today', getValue: () => addOffset(0, 0, 0) },
        { label: '-6 Mos', getValue: () => addOffset(0, -6, 0) },
        { label: '-1 Yr', getValue: () => addOffset(0, 0, -1) },
        { label: '-2 Yrs', getValue: () => addOffset(0, 0, -2) },
      ];
    }
    return [];
  }, [presetMode]);

  function handlePrevMonth() {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  }

  function handleNextMonth() {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  }

  function selectYMD(nextYMD: string) {
    onChange(nextYMD);
    const parsed = parseYMD(nextYMD);
    if (parsed) {
      setViewYear(parsed.year);
      setViewMonth(parsed.month);
    }
    setOpen(false);
  }

  const displayText = formatReadableDate(value);

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => {
          if (!open && !parsedValue) {
            setViewYear(today.getFullYear());
            setViewMonth(today.getMonth());
          }
          setOpen((prev) => !prev);
        }}
        className={`flex w-full items-center justify-between gap-2 rounded-xl border bg-white px-3 py-2 text-left text-sm transition focus:outline-none ${
          hasError
            ? 'border-rose-400 ring-2 ring-rose-100'
            : open
              ? 'border-teal-600 ring-2 ring-teal-500/15'
              : 'border-slate-300 hover:border-slate-400'
        }`}
      >
        <span className="flex min-w-0 items-center gap-2">
          <Calendar className={`h-4 w-4 shrink-0 ${displayText ? 'text-teal-600' : 'text-slate-400'}`} />
          <span className={`truncate ${displayText ? 'font-medium text-slate-900' : 'text-slate-400'}`}>
            {displayText || placeholder}
          </span>
        </span>

        <span className="flex shrink-0 items-center gap-1">
          {!required && displayText && (
            <span
              role="button"
              tabIndex={-1}
              title="Clear date"
              onClick={(e) => {
                e.stopPropagation();
                onChange('');
              }}
              className="rounded-md p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            >
              <X className="h-3.5 w-3.5" />
            </span>
          )}
          <ChevronDown
            className={`h-4 w-4 text-slate-400 transition-transform ${open ? 'rotate-180 text-teal-600' : ''}`}
          />
        </span>
      </button>

      {open &&
        createPortal(
          <div
            ref={popoverRef}
            style={{
              position: 'fixed',
              top: popoverStyle.top,
              left: popoverStyle.left,
              width: popoverStyle.width,
            }}
            className="z-[100] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl shadow-slate-900/15 ring-1 ring-slate-900/5"
          >
            {/* Header with quick Month & Year selectors */}
            <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/80 px-3 py-2.5">
              <button
                type="button"
                onClick={handlePrevMonth}
                className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:border-teal-300 hover:text-teal-700"
                title="Previous month"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>

              <div className="flex items-center gap-1.5">
                <select
                  aria-label="Select month"
                  value={viewMonth}
                  onChange={(e) => setViewMonth(Number(e.target.value))}
                  className="cursor-pointer rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-800 focus:border-teal-600 focus:outline-none"
                >
                  {MONTHS_SHORT.map((m, idx) => (
                    <option key={m} value={idx}>
                      {m}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Select year"
                  value={viewYear}
                  onChange={(e) => setViewYear(Number(e.target.value))}
                  className="cursor-pointer rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-800 focus:border-teal-600 focus:outline-none"
                >
                  {yearOptions.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={handleNextMonth}
                className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:border-teal-300 hover:text-teal-700"
                title="Next month"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {/* Quick Presets */}
            {presets.length > 0 && (
              <div className="flex flex-wrap gap-1.5 border-b border-slate-100 bg-teal-50/40 px-3 py-2">
                {presets.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => selectYMD(preset.getValue())}
                    className="rounded-lg border border-teal-200/80 bg-white px-2 py-1 text-[11px] font-semibold text-teal-700 transition hover:border-teal-400 hover:bg-teal-600 hover:text-white"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            )}

            {/* Calendar Grid */}
            <div className="p-3">
              <div className="mb-1.5 grid grid-cols-7 text-center">
                {WEEKDAYS.map((day) => (
                  <div
                    key={day}
                    className="py-1 text-[11px] font-semibold tracking-wide text-slate-400"
                  >
                    {day}
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-7 gap-1">
                {calendarDays.map((cell) => {
                  const isSelected = value === cell.ymd;
                  const isToday = todayYMD === cell.ymd;
                  return (
                    <button
                      key={cell.ymd}
                      type="button"
                      onClick={() => selectYMD(cell.ymd)}
                      className={`flex h-8 w-full items-center justify-center rounded-lg text-xs transition ${
                        isSelected
                          ? 'bg-teal-600 font-semibold text-white shadow-sm shadow-teal-600/30'
                          : isToday
                            ? 'bg-teal-50 font-semibold text-teal-700 ring-1 ring-teal-500/60 hover:bg-teal-100'
                            : cell.inCurrentMonth
                              ? 'font-medium text-slate-700 hover:bg-teal-50 hover:text-teal-700'
                              : 'text-slate-300 hover:bg-slate-100 hover:text-slate-600'
                      }`}
                    >
                      {cell.dayNumber}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/60 px-3 py-2 text-xs">
              <button
                type="button"
                onClick={() => selectYMD(todayYMD)}
                className="font-semibold text-teal-700 hover:text-teal-800"
              >
                Today ({formatReadableDate(todayYMD)})
              </button>
              <div className="flex items-center gap-2">
                {!required && value && (
                  <button
                    type="button"
                    onClick={() => {
                      onChange('');
                      setOpen(false);
                    }}
                    className="font-medium text-slate-500 hover:text-rose-600"
                  >
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="rounded-md px-2 py-0.5 font-medium text-slate-500 hover:bg-slate-200/70 hover:text-slate-700"
                >
                  Close
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
