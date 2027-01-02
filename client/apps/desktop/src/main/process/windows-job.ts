import { spawn, spawnSync, type ChildProcessByStdio } from "node:child_process";
import readline from "node:readline";
import type { Readable, Writable } from "node:stream";
import { buildSanitizedChildEnv } from "./env-sanitizer.js";

/**
 * Windows Job Object(C# P/Invoke, 네이티브 애드온 불필요) 단일 상주 컨트롤러 스크립트.
 * PID마다 개별 Job Object를 생성하고 `KILL_ON_JOB_CLOSE`를 설정해 Electron Main이 비정상
 * 종료되더라도 모든 자식 프로세스 트리가 OS 수준에서 함께 정리되도록 보장합니다.
 */
const WINDOWS_JOB_CONTROLLER_SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public static class FellowJobController {
  const int PROCESS_SET_QUOTA = 0x0100;
  const int PROCESS_TERMINATE = 0x0001;
  const int JobObjectExtendedLimitInformation = 9;
  const uint JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x00002000;

  [StructLayout(LayoutKind.Sequential)]
  struct JOBOBJECT_BASIC_LIMIT_INFORMATION {
    public long PerProcessUserTimeLimit;
    public long PerJobUserTimeLimit;
    public uint LimitFlags;
    public UIntPtr MinimumWorkingSetSize;
    public UIntPtr MaximumWorkingSetSize;
    public uint ActiveProcessLimit;
    public UIntPtr Affinity;
    public uint PriorityClass;
    public uint SchedulingClass;
  }

  [StructLayout(LayoutKind.Sequential)]
  struct IO_COUNTERS {
    public ulong ReadOperationCount;
    public ulong WriteOperationCount;
    public ulong OtherOperationCount;
    public ulong ReadTransferCount;
    public ulong WriteTransferCount;
    public ulong OtherTransferCount;
  }

  [StructLayout(LayoutKind.Sequential)]
  struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION {
    public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation;
    public IO_COUNTERS IoInfo;
    public UIntPtr ProcessMemoryLimit;
    public UIntPtr JobMemoryLimit;
    public UIntPtr PeakProcessMemoryUsed;
    public UIntPtr PeakJobMemoryUsed;
  }

  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern IntPtr CreateJobObjectW(IntPtr lpJobAttributes, string lpName);

  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool SetInformationJobObject(IntPtr hJob, int infoType, ref JOBOBJECT_EXTENDED_LIMIT_INFORMATION lpJobObjectInfo, uint cbJobObjectInfoLength);

  [DllImport("kernel32.dll", SetLastError = true)]
  static extern IntPtr OpenProcess(int dwDesiredAccess, bool bInheritHandle, int dwProcessId);

  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool AssignProcessToJobObject(IntPtr hJob, IntPtr hProcess);

  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool TerminateJobObject(IntPtr hJob, uint uExitCode);

  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool CloseHandle(IntPtr hObject);

  static readonly Dictionary<int, IntPtr> Jobs = new Dictionary<int, IntPtr>();

  public static bool Assign(int pid) {
    IntPtr proc = OpenProcess(PROCESS_SET_QUOTA | PROCESS_TERMINATE, false, pid);
    if (proc == IntPtr.Zero) return false;
    IntPtr job = CreateJobObjectW(IntPtr.Zero, null);
    if (job == IntPtr.Zero) {
      CloseHandle(proc);
      return false;
    }
    var info = new JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
    info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    uint size = (uint)Marshal.SizeOf(typeof(JOBOBJECT_EXTENDED_LIMIT_INFORMATION));
    SetInformationJobObject(job, JobObjectExtendedLimitInformation, ref info, size);
    bool ok = AssignProcessToJobObject(job, proc);
    CloseHandle(proc);
    if (!ok) {
      CloseHandle(job);
      return false;
    }
    if (Jobs.ContainsKey(pid)) {
      TerminateJobObject(Jobs[pid], 1);
      CloseHandle(Jobs[pid]);
    }
    Jobs[pid] = job;
    return true;
  }

  public static bool Terminate(int pid) {
    IntPtr job;
    if (!Jobs.TryGetValue(pid, out job)) return false;
    Jobs.Remove(pid);
    bool ok = TerminateJobObject(job, 1);
    CloseHandle(job);
    return ok;
  }

  public static void TerminateAll() {
    foreach (var kv in Jobs) {
      TerminateJobObject(kv.Value, 1);
      CloseHandle(kv.Value);
    }
    Jobs.Clear();
  }
}
'@
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $trimmed = $line.Trim()
  if ($trimmed.Length -eq 0) { continue }
  try {
    $msg = $trimmed | ConvertFrom-Json
    $op = [string]$msg.op
    if ($op -eq 'assign') {
      $ok = [FellowJobController]::Assign([int]$msg.pid)
      Write-Output (@{ id = $msg.id; ok = $ok } | ConvertTo-Json -Compress)
    } elseif ($op -eq 'terminate') {
      $ok = [FellowJobController]::Terminate([int]$msg.pid)
      Write-Output (@{ id = $msg.id; ok = $ok } | ConvertTo-Json -Compress)
    } elseif ($op -eq 'dispose') {
      [FellowJobController]::TerminateAll()
      Write-Output (@{ id = $msg.id; ok = $true } | ConvertTo-Json -Compress)
      break
    } else {
      Write-Output (@{ id = $msg.id; ok = $false } | ConvertTo-Json -Compress)
    }
  } catch {
    Write-Output '{"id":0,"ok":false}'
  }
}
[FellowJobController]::TerminateAll()
`;

interface PendingRpc {
  resolve: (ok: boolean) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * 실행 중인 로컬 CLI 자식 프로세스 트리를 추적하고 안전하게 종료합니다.
 * - Windows: PowerShell Job Object 컨트롤러(`KILL_ON_JOB_CLOSE`) + `taskkill /T /F` 폴백
 * - POSIX: detached 프로세스 그룹 시그널(`SIGTERM` → `SIGKILL`)
 */
export class ProcessTreeTracker {
  private readonly trackedPids = new Set<number>();
  private readonly pending = new Map<number, PendingRpc>();
  private controller: ChildProcessByStdio<Writable, Readable, null> | null = null;
  private controllerReady = false;
  private nextRpcId = 1;
  private disposed = false;

  track(pid: number | undefined): () => void {
    if (!pid || !Number.isInteger(pid) || pid <= 0 || this.disposed) {
      return () => undefined;
    }
    this.trackedPids.add(pid);

    if (process.platform === "win32") {
      this.ensureWindowsController();
      void this.sendControllerCommand({ op: "assign", pid }, 4_000).catch(() => false);
    }

    return () => {
      this.trackedPids.delete(pid);
    };
  }

  async terminate(pid: number | undefined): Promise<void> {
    if (!pid || !Number.isInteger(pid) || pid <= 0) return;
    this.trackedPids.delete(pid);

    if (process.platform === "win32") {
      let terminatedByJob = false;
      if (this.controller && !this.controller.killed) {
        terminatedByJob = await this.sendControllerCommand({ op: "terminate", pid }, 3_000);
      }
      if (!terminatedByJob) {
        this.runWindowsTaskkill(pid);
      }
      return;
    }

    this.terminatePosixGroup(pid);
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    const pids = [...this.trackedPids];
    this.trackedPids.clear();

    if (process.platform === "win32") {
      if (this.controller && !this.controller.killed) {
        await this.sendControllerCommand({ op: "dispose" }, 3_000);
        try {
          this.controller.stdin.end();
        } catch {
          // 이미 닫힌 파이프는 무시합니다.
        }
        try {
          this.controller.kill();
        } catch {
          // 이미 종료된 컨트롤러는 무시합니다.
        }
      }
      this.controller = null;
      for (const pid of pids) {
        this.runWindowsTaskkill(pid);
      }
      return;
    }

    await Promise.all(pids.map((pid) => this.terminatePosixGroup(pid)));
  }

  private ensureWindowsController(): void {
    if (this.controller || this.disposed) return;
    const systemRoot = process.env.SystemRoot || process.env.WINDIR || "C:\\Windows";
    const psExe = `${systemRoot}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`;
    const encoded = Buffer.from(WINDOWS_JOB_CONTROLLER_SCRIPT, "utf16le").toString("base64");

    try {
      const child = spawn(
        psExe,
        ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded],
        {
          stdio: ["pipe", "pipe", "ignore"],
          windowsHide: true,
          env: buildSanitizedChildEnv(process.env),
        },
      );
      this.controller = child;
      this.controllerReady = true;

      const rl = readline.createInterface({ input: child.stdout });
      rl.on("line", (line) => {
        try {
          const parsed = JSON.parse(line) as { id?: number; ok?: boolean };
          if (typeof parsed.id === "number") {
            const waiter = this.pending.get(parsed.id);
            if (waiter) {
              clearTimeout(waiter.timer);
              this.pending.delete(parsed.id);
              waiter.resolve(Boolean(parsed.ok));
            }
          }
        } catch {
          // 예기치 않은 PowerShell 배너 줄은 무시합니다.
        }
      });

      const cleanup = () => {
        this.controllerReady = false;
        this.controller = null;
        for (const [id, waiter] of this.pending.entries()) {
          clearTimeout(waiter.timer);
          waiter.resolve(false);
          this.pending.delete(id);
        }
      };

      child.on("exit", cleanup);
      child.on("error", cleanup);
      child.unref();
    } catch {
      this.controller = null;
      this.controllerReady = false;
    }
  }

  private sendControllerCommand(
    payload: { op: "assign" | "terminate" | "dispose"; pid?: number },
    timeoutMs: number,
  ): Promise<boolean> {
    if (!this.controller || !this.controllerReady || this.controller.stdin.destroyed) {
      return Promise.resolve(false);
    }
    const id = this.nextRpcId;
    this.nextRpcId += 1;

    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        resolve(false);
      }, timeoutMs);

      this.pending.set(id, { resolve, timer });
      try {
        this.controller!.stdin.write(`${JSON.stringify({ id, ...payload })}\n`);
      } catch {
        clearTimeout(timer);
        this.pending.delete(id);
        resolve(false);
      }
    });
  }

  private runWindowsTaskkill(pid: number): void {
    try {
      spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], {
        stdio: "ignore",
        windowsHide: true,
        timeout: 5_000,
      });
    } catch {
      // 프로세스가 이미 종료된 경우 오류가 발생할 수 있어 무시합니다.
    }
  }

  private terminatePosixGroup(pid: number): Promise<void> {
    try {
      process.kill(-pid, "SIGTERM");
    } catch {
      try {
        process.kill(pid, "SIGTERM");
      } catch {
        return Promise.resolve();
      }
    }

    return new Promise<void>((resolve) => {
      setTimeout(() => {
        try {
          process.kill(-pid, "SIGKILL");
        } catch {
          try {
            process.kill(pid, "SIGKILL");
          } catch {
            // 이미 종료됨
          }
        }
        resolve();
      }, 1_500);
    });
  }
}
