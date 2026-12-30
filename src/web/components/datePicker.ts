const DAY_MS = 86_400_000;

export interface CalendarCell {
  date: string;
  day: number;
  inMonth: boolean;
}

export function parseDateValue(
  value: string,
): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

export function toDateValue(year: number, monthIndex: number, day: number): string {
  const date = new Date(Date.UTC(year, monthIndex, day));
  return `${String(date.getUTCFullYear()).padStart(4, "0")}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

export function todayValue(): string {
  const now = new Date();
  return toDateValue(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
}

export function shiftMonth(
  year: number,
  monthIndex: number,
  delta: number,
): { year: number; monthIndex: number } {
  const date = new Date(Date.UTC(year, monthIndex + delta, 1));
  return { year: date.getUTCFullYear(), monthIndex: date.getUTCMonth() };
}

export function daysInMonth(year: number, monthIndex: number): number {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

export function addDays(value: string, delta: number): string {
  const parts = parseDateValue(value);
  if (!parts) return value;
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day) + delta * DAY_MS);
  return toDateValue(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

export function monthGrid(year: number, monthIndex: number): CalendarCell[] {
  const firstWeekday = new Date(Date.UTC(year, monthIndex, 1)).getUTCDay();
  const start = Date.UTC(year, monthIndex, 1 - firstWeekday);
  const cells: CalendarCell[] = [];
  for (let index = 0; index < 42; index += 1) {
    const date = new Date(start + index * DAY_MS);
    const cellYear = date.getUTCFullYear();
    const cellMonth = date.getUTCMonth();
    cells.push({
      date: toDateValue(cellYear, cellMonth, date.getUTCDate()),
      day: date.getUTCDate(),
      inMonth: cellYear === year && cellMonth === monthIndex,
    });
  }
  return cells;
}

export function monthTitle(year: number, monthIndex: number): string {
  return new Date(Date.UTC(year, monthIndex, 1)).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function formatDateLabel(value: string): string {
  const parts = parseDateValue(value);
  if (!parts) return value;
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}
