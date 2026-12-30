import { closeSync, existsSync, openSync } from "node:fs";
import { join } from "node:path";
import { env } from "../env";

export type ComfyStatus = {
  running: boolean;
  starting: boolean;
  url: string;
  version?: string;
};

const comfyDir = env.COMFYUI_DIR;
const pythonPath = join(
  comfyDir,
  ".venv",
  "Scripts",
  process.platform === "win32" ? "python.exe" : "python",
);
const stdoutLog = join(comfyDir, "server_run.log");
const stderrLog = join(comfyDir, "server_run.err.log");
const STOP_GRACE_MS = 10_000;
const WINDOWS_CTRL_C_SCRIPT = [
  "import ctypes, sys, time",
  "kernel32 = ctypes.windll.kernel32",
  "kernel32.FreeConsole()",
  "if not kernel32.AttachConsole(int(sys.argv[1])):",
  "    sys.exit(1)",
  "kernel32.SetConsoleCtrlHandler(None, True)",
  "if not kernel32.GenerateConsoleCtrlEvent(0, 0):",
  "    sys.exit(1)",
  "time.sleep(0.5)",
].join("\n");

let starting = false;
let comfyPid: number | undefined;
let pendingStart: Promise<void> | null = null;

async function probeComfy(): Promise<{ running: boolean; version?: string }> {
  try {
    const response = await fetch(`${env.COMFY_URL}/api/system_stats`, {
      signal: AbortSignal.timeout(2000),
    });
    if (!response.ok) return { running: false };
    const data = (await response.json()) as { system?: { comfyui_version?: string } };
    return { running: true, version: data.system?.comfyui_version };
  } catch {
    return { running: false };
  }
}

export async function getComfyStatus(): Promise<ComfyStatus> {
  const probe = await probeComfy();
  if (probe.running) {
    starting = false;
  }
  return {
    running: probe.running,
    starting: !probe.running && starting,
    url: env.COMFY_URL,
    ...(probe.version ? { version: probe.version } : {}),
  };
}

function quotePowerShell(value: string): string {
  return value.replace(/'/g, "''");
}

async function spawnComfyProcess(): Promise<number | undefined> {
  const outFd = openSync(stdoutLog, "a");
  const errFd = openSync(stderrLog, "a");
  try {
    const child = Bun.spawn({
      cmd: [pythonPath, "main.py"],
      cwd: comfyDir,
      stdin: "ignore",
      stdout: outFd,
      stderr: errFd,
      windowsHide: true,
      // On Windows detached strips the console, which breaks the Ctrl+C graceful stop.
      detached: process.platform !== "win32",
    });
    return child.pid;
  } finally {
    closeSync(outFd);
    closeSync(errFd);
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

async function monitorStartup(pid: number): Promise<void> {
  while (starting) {
    await Bun.sleep(1000);
    if (!starting) return;
    if ((await probeComfy()).running) {
      starting = false;
      return;
    }
    if (!processExists(pid)) {
      starting = false;
      return;
    }
  }
}

async function spawnAndMonitor(): Promise<void> {
  if (!existsSync(pythonPath)) {
    throw new Error(`Python executable not found: ${pythonPath}`);
  }
  const pid = await spawnComfyProcess();
  if (pid === undefined) {
    throw new Error("ComfyUI failed to start (no process id)");
  }
  comfyPid = pid;
  starting = true;
  void monitorStartup(pid);
}

export async function startComfyServer(): Promise<ComfyStatus> {
  const status = await getComfyStatus();
  if (status.running || status.starting) {
    return status;
  }
  if (!pendingStart) {
    pendingStart = spawnAndMonitor().finally(() => {
      pendingStart = null;
    });
  }
  await pendingStart;

  return { running: false, starting: true, url: env.COMFY_URL };
}

export async function ensureComfyRunning(): Promise<ComfyStatus> {
  const status = await getComfyStatus();
  if (status.running) return status;

  if (!status.starting) {
    await startComfyServer();
  }

  while (true) {
    const current = await getComfyStatus();
    if (current.running) return current;
    if (!current.starting) {
      throw new Error("ComfyUI failed to start; check ComfyUI/server_run.log and server_run.err.log");
    }
    await Bun.sleep(500);
  }
}

function parsePids(output: string): number[] {
  return output
    .split(/\s+/)
    .map(Number)
    .filter((pid) => Number.isInteger(pid) && pid > 0);
}

async function findComfyPids(): Promise<number[]> {
  if (comfyPid !== undefined && processExists(comfyPid)) return [comfyPid];

  if (process.platform === "win32") {
    const script =
      "Get-CimInstance Win32_Process -Filter \"Name='python.exe'\" | " +
      `Where-Object { $_.ExecutablePath -eq '${quotePowerShell(pythonPath)}' -and $_.CommandLine -match 'main\\.py' } | ` +
      "ForEach-Object { $_.ProcessId }";
    const proc = Bun.spawn({
      cmd: ["powershell.exe", "-NoProfile", "-Command", script],
      stdout: "pipe",
      stderr: "pipe",
      windowsHide: true,
    });
    const [exitCode, stdout, stderr] = await Promise.all([
      proc.exited,
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
    ]);
    if (exitCode !== 0) {
      throw new Error(stderr.trim() || `Failed to find ComfyUI processes (exit ${exitCode})`);
    }
    return parsePids(stdout);
  }

  const proc = Bun.spawn({
    cmd: ["pgrep", "-f", "ComfyUI.*main.py"],
    stdout: "pipe",
    stderr: "ignore",
  });
  const [exitCode, stdout] = await Promise.all([proc.exited, new Response(proc.stdout).text()]);
  return exitCode === 0 ? parsePids(stdout) : [];
}

async function sendWindowsCtrlC(pid: number): Promise<boolean> {
  const proc = Bun.spawn({
    cmd: [pythonPath, "-c", WINDOWS_CTRL_C_SCRIPT, String(pid)],
    stdout: "ignore",
    stderr: "ignore",
    windowsHide: true,
  });
  return (await proc.exited) === 0;
}

async function waitForExit(pids: number[], timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (pids.every((pid) => !processExists(pid))) return true;
    await Bun.sleep(250);
  }
  return pids.every((pid) => !processExists(pid));
}

async function forceKillPids(pids: number[]): Promise<void> {
  for (const pid of pids) {
    if (!processExists(pid)) continue;
    if (process.platform === "win32") {
      const proc = Bun.spawn({
        cmd: ["taskkill", "/PID", String(pid), "/T", "/F"],
        stdout: "ignore",
        stderr: "ignore",
        windowsHide: true,
      });
      await proc.exited;
    } else {
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        // Process may have exited already.
      }
    }
  }
}

async function stopComfyProcesses(): Promise<void> {
  const pids = await findComfyPids();
  if (pids.length === 0) return;

  if (process.platform === "win32") {
    if ((await sendWindowsCtrlC(pids[0])) && (await waitForExit(pids, STOP_GRACE_MS))) return;
  } else {
    for (const pid of pids) {
      try {
        process.kill(pid, "SIGINT");
      } catch {
        // Process may have exited already.
      }
    }
    if (await waitForExit(pids, STOP_GRACE_MS)) return;
  }

  await forceKillPids(pids);
}

export async function stopComfyServer(): Promise<ComfyStatus> {
  const status = await getComfyStatus();
  if (!status.running && !status.starting) {
    return status;
  }

  await stopComfyProcesses();
  starting = false;
  comfyPid = undefined;
  return getComfyStatus();
}
