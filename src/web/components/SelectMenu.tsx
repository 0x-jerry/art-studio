import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import type { Placement } from "@floating-ui/dom";
import { useFloatingPopup } from "../floating";
import { Icon } from "./Icon";

export interface SelectOption<T extends string> {
  value: T;
  label: string;
}

export interface SelectMenuProps<T extends string> {
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  ariaLabel: string;
  disabled?: boolean;
  placement?: Placement;
  className?: string;
  menuClassName?: string;
  maxWidth?: number;
}

export function SelectMenu<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  disabled = false,
  placement = "bottom-start",
  className,
  menuClassName,
  maxWidth = 320,
}: SelectMenuProps<T>) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const listId = useId();
  const selectedIndex = options.findIndex((option) => option.value === value);
  const selected = selectedIndex >= 0 ? options[selectedIndex] : undefined;

  useFloatingPopup(open, triggerRef, menuRef, placement, 6, maxWidth, "fixed");

  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  useEffect(() => {
    if (!open) return;
    const trigger = triggerRef.current;
    const menu = menuRef.current;
    if (trigger && menu) menu.style.minWidth = `${trigger.getBoundingClientRect().width}px`;
    const option = menuRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    option?.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex]);

  useEffect(() => {
    if (!open) return;
    const inside = (target: EventTarget | null) =>
      target instanceof Node &&
      (Boolean(rootRef.current?.contains(target)) || Boolean(menuRef.current?.contains(target)));
    const onPointerDown = (event: PointerEvent) => {
      if (!inside(event.target)) setOpen(false);
    };
    const onFocusIn = (event: FocusEvent) => {
      if (!inside(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("focusin", onFocusIn);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("focusin", onFocusIn);
    };
  }, [open]);

  function openMenu(index = Math.max(selectedIndex, 0)) {
    setActiveIndex(index);
    setOpen(true);
  }

  function choose(option: SelectOption<T>) {
    onChange(option.value);
    setOpen(false);
    triggerRef.current?.focus();
  }

  function onTriggerKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (disabled) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      if (!open) {
        openMenu(
          selectedIndex >= 0 ? selectedIndex : step > 0 ? 0 : options.length - 1,
        );
      } else {
        setActiveIndex((index) => (index + step + options.length) % options.length);
      }
      return;
    }
    if (!open) return;
    if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      setActiveIndex(event.key === "Home" ? 0 : options.length - 1);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      const option = options[activeIndex];
      if (option) choose(option);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  }

  return (
    <div ref={rootRef} className="select-root">
      <button
        ref={triggerRef}
        className={`select-trigger${className ? ` ${className}` : ""}`}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={onTriggerKeyDown}
      >
        <span className="select-trigger-label">{selected?.label ?? ""}</span>
        <Icon name="chevronDown" size={14} />
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            id={listId}
            className={`select-menu${menuClassName ? ` ${menuClassName}` : ""}`}
            role="listbox"
            aria-label={ariaLabel}
            onMouseDown={(event) => event.preventDefault()}
          >
            {options.map((option, index) => {
              const isSelected = option.value === value;
              return (
                <button
                  key={option.value || "__empty"}
                  type="button"
                  className={`select-option${index === activeIndex ? " is-active" : ""}${isSelected ? " is-selected" : ""}`}
                  role="option"
                  aria-selected={isSelected}
                  data-index={index}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => choose(option)}
                >
                  <span>{option.label}</span>
                  {isSelected && <Icon name="check" size={14} strokeWidth={2} />}
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </div>
  );
}
