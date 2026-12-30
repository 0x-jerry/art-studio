import { type KeyboardEvent as ReactKeyboardEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useFloatingPopup } from "../floating";
import {
  addDays,
  daysInMonth,
  formatDateLabel,
  monthGrid,
  monthTitle,
  parseDateValue,
  shiftMonth,
  toDateValue,
  todayValue,
} from "./datePicker";
import { Icon } from "./Icon";

export interface DateFilterProps {
  value: string;
  onChange: (value: string) => void;
}

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

function monthForValue(value: string): { year: number; monthIndex: number } {
  const parsed = parseDateValue(value);
  if (parsed) return { year: parsed.year, monthIndex: parsed.month - 1 };
  const now = new Date();
  return { year: now.getUTCFullYear(), monthIndex: now.getUTCMonth() };
}

export function DateFilter({ value, onChange }: DateFilterProps) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(() => monthForValue(value));
  const rootRef = useRef<HTMLElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  useFloatingPopup(open, triggerRef, popoverRef, "bottom-start", 8, 304, "fixed");
  const today = todayValue();
  const selectedValue = parseDateValue(value) ? value : "";
  const cells = monthGrid(view.year, view.monthIndex);
  const preferredDate =
    (selectedValue && cells.some((cell) => cell.date === selectedValue) ? selectedValue : "") ||
    (cells.some((cell) => cell.date === today) ? today : "") ||
    toDateValue(view.year, view.monthIndex, 1);

  useEffect(() => {
    if (!open) return;
    const target =
      popoverRef.current?.querySelector<HTMLButtonElement>(
        `[data-date="${selectedValue || today}"]`,
      ) ?? popoverRef.current?.querySelector<HTMLButtonElement>('[data-date][tabindex="0"]');
    target?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const insidePicker = (target: EventTarget | null) =>
      target instanceof Node &&
      (Boolean(rootRef.current?.contains(target)) || Boolean(popoverRef.current?.contains(target)));
    const onPointerDown = (event: PointerEvent) => {
      if (!insidePicker(event.target)) setOpen(false);
    };
    const onFocusIn = (event: FocusEvent) => {
      if (!insidePicker(event.target)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function openPicker() {
    setView(monthForValue(value));
    setOpen(true);
  }

  function closePicker() {
    setOpen(false);
    triggerRef.current?.focus();
  }

  function clearDate() {
    onChange("");
    setOpen(false);
    triggerRef.current?.focus();
  }

  function selectDate(date: string) {
    onChange(date);
    setOpen(false);
    triggerRef.current?.focus();
  }

  function changeMonth(delta: number) {
    setView((current) => shiftMonth(current.year, current.monthIndex, delta));
  }

  function moveFocus(next: string) {
    const parsed = parseDateValue(next);
    if (!parsed) return;
    if (parsed.year !== view.year || parsed.month - 1 !== view.monthIndex) {
      setView({ year: parsed.year, monthIndex: parsed.month - 1 });
    }
    requestAnimationFrame(() => {
      popoverRef.current?.querySelector<HTMLButtonElement>(`[data-date="${next}"]`)?.focus();
    });
  }

  function onDayKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    const current = (event.target as HTMLElement | null)?.dataset.date;
    const parts = current ? parseDateValue(current) : null;
    if (!current || !parts) return;
    let next = current;
    if (event.key === "ArrowLeft") next = addDays(current, -1);
    else if (event.key === "ArrowRight") next = addDays(current, 1);
    else if (event.key === "ArrowUp") next = addDays(current, -7);
    else if (event.key === "ArrowDown") next = addDays(current, 7);
    else if (event.key === "Home" || event.key === "End") {
      const weekday = new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
      next = addDays(current, event.key === "Home" ? -weekday : 6 - weekday);
    } else if (event.key === "PageUp" || event.key === "PageDown") {
      const direction = event.key === "PageUp" ? -1 : 1;
      const target = shiftMonth(parts.year, parts.month - 1, (event.shiftKey ? 12 : 1) * direction);
      next = toDateValue(
        target.year,
        target.monthIndex,
        Math.min(parts.day, daysInMonth(target.year, target.monthIndex)),
      );
    } else {
      return;
    }
    event.preventDefault();
    moveFocus(next);
  }

  const triggerLabel = selectedValue
    ? `Filter by date: ${formatDateLabel(selectedValue)}`
    : "Filter by date";

  return (
    <section ref={rootRef} className="filter-panel date-filter" aria-labelledby="date-filter-title">
      <div className="filter-heading-row">
        <h3 id="date-filter-title" className="filter-heading">
          Date
        </h3>
        <button
          className="filter-reset"
          type="button"
          disabled={!value}
          onClick={clearDate}
        >
          {value ? "Clear" : "Any date"}
        </button>
      </div>
      <button
        ref={triggerRef}
        className={`date-trigger${open ? " is-open" : ""}${selectedValue ? "" : " is-empty"}`}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open ? "true" : "false"}
        aria-controls="date-filter-popover"
        aria-label={triggerLabel}
        onClick={() => (open ? setOpen(false) : openPicker())}
      >
        <Icon name="calendar" size={15} />
        <span>{selectedValue ? formatDateLabel(selectedValue) : "Pick a date"}</span>
      </button>

      {open && createPortal(
        <div
          ref={popoverRef}
          id="date-filter-popover"
          className="date-popover"
          role="dialog"
          aria-label="Choose a date"
        >
          <div className="date-popover-head">
            <button
              className="date-nav"
              type="button"
              aria-label="Previous year"
              title="Previous year"
              onClick={() => changeMonth(-12)}
            >
              <Icon name="chevronsLeft" size={15} />
            </button>
            <button
              className="date-nav"
              type="button"
              aria-label="Previous month"
              title="Previous month"
              onClick={() => changeMonth(-1)}
            >
              <Icon name="arrowLeft" size={16} />
            </button>
            <span className="date-month-label" aria-live="polite">
              {monthTitle(view.year, view.monthIndex)}
            </span>
            <button
              className="date-nav"
              type="button"
              aria-label="Next month"
              title="Next month"
              onClick={() => changeMonth(1)}
            >
              <Icon name="arrowRight" size={16} />
            </button>
            <button
              className="date-nav"
              type="button"
              aria-label="Next year"
              title="Next year"
              onClick={() => changeMonth(12)}
            >
              <Icon name="chevronsRight" size={15} />
            </button>
          </div>

          <div className="date-weekdays" aria-hidden="true">
            {WEEKDAYS.map((weekday) => (
              <span key={weekday} className="date-weekday">
                {weekday}
              </span>
            ))}
          </div>
          <div className="date-days" role="group" aria-label={monthTitle(view.year, view.monthIndex)}>
            {cells.map((cell) => {
              const selected = cell.date === selectedValue;
              const isToday = cell.date === today;
              return (
                <button
                  key={cell.date}
                  className={`date-day${cell.inMonth ? "" : " is-outside"}${selected ? " is-selected" : ""}${isToday ? " is-today" : ""}`}
                  type="button"
                  data-date={cell.date}
                  tabIndex={cell.date === preferredDate ? 0 : -1}
                  aria-label={formatDateLabel(cell.date)}
                  aria-pressed={selected ? "true" : "false"}
                  aria-current={isToday ? "date" : undefined}
                  onClick={() => selectDate(cell.date)}
                  onKeyDown={onDayKeyDown}
                >
                  {cell.day}
                </button>
              );
            })}
          </div>

          <div className="date-popover-foot">
            <button className="text-button" type="button" onClick={() => selectDate(today)}>
              Today
            </button>
            <span className="date-timezone">UTC</span>
            <span className="date-foot-spacer" />
            {selectedValue && (
              <button className="text-button" type="button" onClick={clearDate}>
                Clear
              </button>
            )}
            <button className="text-button" type="button" onClick={closePicker}>
              Done
            </button>
          </div>
        </div>,
        document.body,
      )}
    </section>
  );
}
