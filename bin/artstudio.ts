#!/usr/bin/env bun
import { closeSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { env } from "../src/env";

const root = resolve(import.meta.dir, "..");
const baseUrl = `http://127.0.0.1:${env.PORT}`;
const pidFile = join(root, "data", `artstudio-${env.PORT}.pid`);
const startTimeoutMs = 10_000;
const stopTimeoutMs = 30_000;

function usage(): void {
  console.error("Usage: artstudio <start|stop>");
  process.exitCode = 1;
}

async function isHealthy(): Promise<boolean> {
  try {
    const response = await fetch(`${baseUrl}/health`, { signal: AbortSignal.timeout(1000) });
    return response.ok;
  } catch {
    return false;
  }
}

function processExists(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function readPid(): number | null {
  try {
    const pid = Number(readFileSync(pidFile, "utf8").trim());
    return Number.isInteger(pid) && pid > 0 ? pid : null;
  } catch {
    return null;
  }
}

function removePid(): void {
  try {
    rmSync(pidFile, { force: true });
  } catch {
    // The pid file is best-effort cleanup.
  }
}

async function start(): Promise<void> {
  if (await isHealthy()) {
    console.log(`artstudio is already running at ${baseUrl}`);
    return;
  }

  mkdirSync(join(root, "data"), { recursive: true });
  const outFd = openSync(join(root, "server_run.log"), "a");
  const errFd = openSync(join(root, "server_run.err.log"), "a");
  try {
    const child = Bun.spawn({
      cmd: [process.execPath, join(root, "src/index.ts")],
      cwd: root,
      stdin: "ignore",
      stdout: outFd,
      stderr: errFd,
      windowsHide: true,
      detached: true,
    });
    child.unref();
    writeFileSync(pidFile, String(child.pid));
  } finally {
    closeSync(outFd);
    closeSync(errFd);
  }

  const deadline = Date.now() + startTimeoutMs;
  while (Date.now() < deadline) {
    await Bun.sleep(250);
    if (await isHealthy()) {
      console.log(`artstudio started at ${baseUrl}`);
      return;
    }
  }
  removePid();
  throw new Error("artstudio failed to start; see server_run.log and server_run.err.log");
}

async function stop(): Promise<void> {
  const pid = readPid();
  if (!(await isHealthy())) {
    removePid();
    console.log("artstudio is not running");
    return;
  }

  let response: Response;
  try {
    response = await fetch(`${baseUrl}/api/shutdown`, { method: "POST" });
  } catch (error) {
    throw new Error(
      `Failed to stop artstudio: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (!response.ok) {
    throw new Error(`Failed to stop artstudio (${response.status})`);
  }

  const deadline = Date.now() + stopTimeoutMs;
  while (Date.now() < deadline) {
    const down = !(await isHealthy());
    const exited = pid === null || !processExists(pid);
    if (down && exited) {
      removePid();
      console.log("artstudio stopped");
      return;
    }
    await Bun.sleep(250);
  }
  throw new Error("artstudio did not stop in time");
}

const command = process.argv[2];
try {
  if (command === "start") await start();
  else if (command === "stop") await stop();
  else usage();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
