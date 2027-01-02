import { useEffect, useState } from "react";
import { Icon } from "./Icon";

type Theme = "light" | "dark";
type ThemePreference = Theme | "system";

const STORAGE_KEY = "artstudio-theme";

function systemTheme(): Theme {
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function readStoredPreference(): ThemePreference {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === "light" || stored === "dark" || stored === "system") return stored;
  } catch {
    // storage unavailable
  }
  return "system";
}

function resolveTheme(preference: ThemePreference): Theme {
  return preference === "system" ? systemTheme() : preference;
}

function applyTheme(preference: ThemePreference): Theme {
  const theme = resolveTheme(preference);
  document.documentElement.dataset.theme = theme;
  return theme;
}

function currentTheme(): Theme {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

export function ThemeToggle() {
  const [preference, setPreference] = useState<ThemePreference>(() => readStoredPreference());
  const [theme, setTheme] = useState<Theme>(() => currentTheme());

  useEffect(() => {
    const stored = readStoredPreference();
    setPreference(stored);
    setTheme(applyTheme(stored));
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onSystemChange = () => {
      if (readStoredPreference() !== "system") return;
      setTheme(applyTheme("system"));
    };
    media.addEventListener("change", onSystemChange);
    return () => media.removeEventListener("change", onSystemChange);
  }, []);

  function cycleTheme() {
    const current = readStoredPreference();
    const system = systemTheme();
    let next: ThemePreference;
    if (current === "system") {
      next = system === "dark" ? "light" : "dark";
    } else if (system === "dark") {
      next = current === "light" ? "dark" : "system";
    } else {
      next = current === "dark" ? "light" : "system";
    }
    try {
      if (next === "system") localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // storage unavailable
    }
    setPreference(next);
    setTheme(applyTheme(next));
  }

  const modeLabel = preference === "system" ? "System" : preference === "dark" ? "Dark" : "Light";
  const label = `Theme: ${modeLabel}. Click to switch theme.`;

  return (
    <button
      className="icon-button"
      type="button"
      aria-label={label}
      title={label}
      onClick={cycleTheme}
    >
      <Icon name={theme === "dark" ? "sun" : "moon"} />
    </button>
  );
}
