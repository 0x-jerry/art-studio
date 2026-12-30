import { useSyncExternalStore } from "react";

export type AppRoute = "welcome" | "history";
export type AppPath = "/" | "/history";

const listeners = new Set<() => void>();

export function routeFromPathname(pathname: string): AppRoute {
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return normalized === "/history" ? "history" : "welcome";
}

function notify(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("popstate", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("popstate", listener);
  };
}

function getPathname(): string {
  return window.location.pathname;
}

export function useRoute(): AppRoute {
  return routeFromPathname(useSyncExternalStore(subscribe, getPathname, () => "/"));
}

export function navigate(to: AppPath): void {
  if (window.location.pathname === to) return;
  window.history.pushState(null, "", to);
  notify();
}
