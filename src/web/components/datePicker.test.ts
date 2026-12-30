import { expect, test } from "bun:test";
import {
  addDays,
  daysInMonth,
  monthGrid,
  parseDateValue,
  shiftMonth,
  toDateValue,
} from "./datePicker";

test("monthGrid spans six complete weeks around December 2026", () => {
  const cells = monthGrid(2026, 11);
  expect(cells).toHaveLength(42);
  expect(cells[0]).toEqual({ date: "2026-11-29", day: 29, inMonth: false });
  expect(cells[2]).toEqual({ date: "2026-12-01", day: 1, inMonth: true });
  expect(cells[41]).toEqual({ date: "2027-01-09", day: 9, inMonth: false });
  expect(cells.filter((cell) => cell.inMonth)).toHaveLength(31);
});

test("date helpers move across month and year boundaries", () => {
  expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  expect(addDays("2027-01-01", -1)).toBe("2026-12-31");
  expect(shiftMonth(2026, 11, 1)).toEqual({ year: 2027, monthIndex: 0 });
  expect(shiftMonth(2026, 0, -1)).toEqual({ year: 2025, monthIndex: 11 });
  expect(daysInMonth(2028, 1)).toBe(29);
  expect(toDateValue(2026, 0, 5)).toBe("2026-01-05");
});

test("parseDateValue rejects malformed and impossible dates", () => {
  expect(parseDateValue("2026-02-30")).toBeNull();
  expect(parseDateValue("2026-13-01")).toBeNull();
  expect(parseDateValue("")).toBeNull();
  expect(parseDateValue("2026-12-25")).toEqual({ year: 2026, month: 12, day: 25 });
});
