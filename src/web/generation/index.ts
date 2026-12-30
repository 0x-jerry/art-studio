import type { Generation } from "../types";

export function isActive(generation: Generation): boolean {
  return generation.status === "queued" || generation.status === "running";
}

export function isVideoFile(filename: string): boolean {
  return /\.(mp4|webm|mkv|mov|m4v)$/i.test(filename);
}

export function statusLabel(status: Generation["status"]): string {
  return (
    {
      queued: "Queued",
      running: "Generating",
      completed: "Completed",
      failed: "Failed",
    }[status] ?? status
  );
}

export function fallbackWorkflowName(id: string): string {
  return id
    .split("-")
    .filter(Boolean)
    .map((word) => {
      if (word === "z") return "Z";
      if (word === "image") return "Image";
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(" ")
    .replace("Z Image", "Z-Image");
}

export function formatNumber(value: number): string {
  const number = Number(value);
  if (!Number.isFinite(number)) return String(value);
  return Number.isInteger(number) ? String(number) : number.toFixed(1);
}

export function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const seconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return date.toLocaleDateString();
}

export function generationDuration(generation: Generation): string {
  const start = generation.started_at ?? generation.created_at;
  const end = generation.completed_at;
  if (!end) return "";
  const ms = new Date(end).getTime() - new Date(start).getTime();
  if (!Number.isFinite(ms) || ms < 0) return "";
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${Math.round(seconds % 60)}s`;
}
