/**
 * 一次性子进程登记表：应用退出时统一终止所有仍在运行的外部子进程。
 *
 * 为什么必须集中管理：macOS 26/27 会在应用退出后仍有它派生的进程存活时
 * 弹「应用仍在后台运行 / 未按预期终止」提示。`before-quit` 里原本只停掉
 * `RuntimeManager` 的 Pi 运行时，而 `ssh` 探测 / 会话扫描、`pi` CLI
 * （`mcp login` 最长 300s）、`pi --version` 等一次性子进程不在其中；
 * 用户按一次 Cmd+Q 时它们若仍在跑，主进程一退就留下 PPID=1 的孤儿。
 *
 * 本模块不涉及任何文件读写或 Pi 配置，只接受 `ChildProcess`：
 * - 子进程退出 / 出错时自动从表中移除；
 * - `detached` 派生的子进程还按**进程组**跟踪：组长退出但孙进程仍在时保留条目，
 *   退出清理会对整组补 SIGKILL（只杀组长会把工具 / ssh 代理 / npm 子进程漏成孤儿）；
 * - `terminateTrackedChildren()` 先 SIGTERM，宽限期后 SIGKILL 并等待整组消失；
 * - `terminating` 置位后新登记的子进程立即被强杀，退出流程中不再放走任何进程。
 */

import { spawnSync, type ChildProcess } from "node:child_process";

/**
 * SIGTERM 之后等待子进程自行退出的宽限期。
 *
 * 必须略长于 `LocalProcessTransport.stop()` 的 2s（`STOP_GRACE_MS`）：
 * Pi 自己需要时间做有序清理（中止工具、杀它跟踪的子进程），
 * 提前 SIGKILL 会让 Pi 来不及清掉 `bash` 工具留下的孙进程。
 */
const TERMINATE_GRACE_MS = 2_300;

/** SIGKILL 之后等待内核回收进程 / 进程组的最后宽限。 */
const KILL_WAIT_MS = 400;

/** 组长退出后复查「进程组是否仍有成员」的轮询间隔。 */
const GROUP_POLL_MS = 500;

/** 一条被跟踪的子进程（含它所在的进程组信息）。 */
interface TrackedEntry {
  /** 子进程（进程组组长）句柄。 */
  child: ChildProcess;
  /** POSIX 进程组 id（仅 `detached` 派生时有值；等于组长 pid）。 */
  groupPid?: number;
  /** 组长退出但进程组仍存活时的复查定时器。 */
  pollTimer?: NodeJS.Timeout;
  /** 摘除监听器的收尾函数。 */
  cleanup?: () => void;
}

/** 当前仍在跟踪的子进程（key 为 child 句柄）。 */
const tracked = new Map<ChildProcess, TrackedEntry>();

/**
 * 退出清理开始后、被立即强杀的迟到子进程的等待任务。
 *
 * `terminateTrackedChildren` 结束前会等这些任务完成，避免「已发 SIGKILL
 * 但进程还没被回收就 app.quit()」的竞态。
 */
const pendingKills = new Set<Promise<void>>();

/** 是否已进入退出清理（置位后新登记的子进程会被立即强杀）。 */
let terminating = false;

/**
 * 判断子进程（组长）是否仍活着。
 *
 * @param child 子进程句柄。
 * @returns 仍在运行时 true。
 */
function isAlive(child: ChildProcess): boolean {
  return child.pid !== undefined && child.exitCode === null && child.signalCode === null;
}

/**
 * 判断 POSIX 进程组是否仍有存活成员。
 *
 * 用信号 0 探测：`ESRCH` 表示整组已不存在；`EPERM` 表示存在但无权限（也算活着）。
 * 组长退出后进程组仍然可能存在（孙进程尚未退出），因此不能只看 `child` 句柄。
 *
 * @param groupPid 进程组 id（组长 pid）。
 * @returns 组内仍有进程时 true。
 */
function groupAlive(groupPid: number): boolean {
  if (process.platform === "win32") return false;
  try {
    process.kill(-groupPid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * 判断一个跟踪条目是否已经彻底干净（组长与进程组都不存在）。
 *
 * @param entry 跟踪条目。
 * @returns 已无存活进程时 true。
 */
function entryClear(entry: TrackedEntry): boolean {
  if (isAlive(entry.child)) return false;
  if (entry.groupPid !== undefined && groupAlive(entry.groupPid)) return false;
  return true;
}

/**
 * 从跟踪表移除条目并清掉定时器 / 监听器。
 *
 * @param entry 跟踪条目。
 */
function forget(entry: TrackedEntry): void {
  if (entry.pollTimer !== undefined) {
    clearInterval(entry.pollTimer);
    entry.pollTimer = undefined;
  }
  tracked.delete(entry.child);
  entry.cleanup?.();
}

/**
 * 是否已经进入退出清理阶段。
 *
 * @returns 已开始清理时 true。
 */
export function isTerminating(): boolean {
  return terminating;
}

/**
 * 向子进程（以及它的整个进程组）发送信号。
 *
 * POSIX 下用负 pid 让 `detached` 派生的子进程及其孙进程一起退出；
 * 即使组长已经退出，只要进程组仍有成员，也会继续向整组发信号。
 * 不是进程组长时退回普通的 `child.kill`。
 * Windows 没有进程组信号，统一用 `taskkill /T /F` 清理整棵进程树
 * （不能先只杀组长，否则 `/T` 再也枚举不到它的子进程）。
 *
 * @param child 目标子进程。
 * @param signal 要发送的信号；默认 SIGTERM。
 */
export function killChildProcessTree(
  child: ChildProcess,
  signal: NodeJS.Signals = "SIGTERM",
): void {
  const pid = child.pid;
  if (pid === undefined) return;

  if (process.platform === "win32") {
    try {
      spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], {
        stdio: "ignore",
        windowsHide: true,
      });
    } catch {
      // 进程已经退出。
    }
    return;
  }

  const leaderAlive = isAlive(child);
  const groupLiving = groupAlive(pid);
  if (!leaderAlive && !groupLiving) return;

  try {
    // 负 pid = 整个进程组；只有 detached 派生的子进程才以自己为组长。
    process.kill(-pid, signal);
    return;
  } catch {
    // 不是进程组长（或已经退出）：退回单进程信号。
  }
  if (!leaderAlive) return;
  try {
    child.kill(signal);
  } catch {
    // 已经退出。
  }
}

/**
 * 仅当 POSIX 进程组仍存在时向整组发信号。
 *
 * 先 `kill(-pid, 0)` 探测，避免 pid 已被系统复用后误伤无关进程组；
 * Windows 没有进程组信号，直接返回 false（由调用方走 `taskkill` / `pty.kill()`）。
 *
 * @param pid 进程组 id（node-pty 的 shell pid）。
 * @param signal 信号。
 * @returns 已发送返回 true；不存在 / 非 POSIX 返回 false。
 */
export function signalProcessGroupByPid(pid: number, signal: NodeJS.Signals): boolean {
  if (process.platform === "win32" || !Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(-pid, 0);
  } catch (error) {
    // EPERM 说明进程组存在但无权限，同样视为存在；其它错误（ESRCH）表示已消失。
    if ((error as NodeJS.ErrnoException).code !== "EPERM") return false;
  }
  try {
    process.kill(-pid, signal);
    return true;
  } catch {
    return false;
  }
}

/**
 * 强制终止一个不归 `child-registry` 跟踪的子进程树（用于 node-pty 的 shell）。
 *
 * - POSIX：仅当进程组仍存在时向整组发 SIGKILL；组已消失（ESRCH）时不再
 *   补发单进程信号，因为该 pid 可能已被系统复用到无关进程；
 * - Windows：`taskkill /pid <pid> /T /F`（node-pty 的 `kill(signal)` 不支持信号）。
 *
 * @param pid 进程 id。
 */
export function forceKillProcessTreeByPid(pid: number): void {
  if (!Number.isInteger(pid) || pid <= 0) return;
  if (process.platform === "win32") {
    try {
      spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], {
        stdio: "ignore",
        windowsHide: true,
      });
    } catch {
      // 进程已经退出。
    }
    return;
  }
  // 命令以 `detached` / setsid 启动，shell 自身就是进程组组长；组存在时
  // `kill(-pid, SIGKILL)` 已经覆盖它。探测不到组（ESRCH）说明原进程已退出，
  // 此时绝不能再按裸 pid 发信号，否则 PID 复用后会误杀无关进程。
  signalProcessGroupByPid(pid, "SIGKILL");
}

/**
 * 等待一组跟踪条目彻底消失（组长退出且进程组为空），带超时。
 *
 * 轮询而不是只等 `exit` 事件：`exit` 只说明组长没了，孙进程可能还在组里。
 * 30ms 轮询很轻，且只在退出清理的几秒内存在。
 *
 * @param entries 要等待的条目。
 * @param timeoutMs 最长等待毫秒数。
 * @returns 全部清除或超时后 resolve。
 */
function waitUntilClear(entries: TrackedEntry[], timeoutMs: number): Promise<void> {
  if (entries.every(entryClear)) return Promise.resolve();
  const deadline = Date.now() + timeoutMs;
  return new Promise<void>((resolve) => {
    let timer: NodeJS.Timeout | undefined;
    /** 收尾：只 clear 一次定时器并 resolve。 */
    const finish = (): void => {
      if (timer !== undefined) clearInterval(timer);
      resolve();
    };
    timer = setInterval(() => {
      if (entries.every(entryClear) || Date.now() >= deadline) finish();
    }, 30);
  });
}

/**
 * 把一个子进程加入跟踪表（内部实现，调用方需处理 terminating 分支）。
 *
 * @param child 子进程。
 * @param group 是否按进程组跟踪（与 spawn 的 `detached` 保持一致）。
 * @returns 跟踪条目。
 */
function createEntry(child: ChildProcess, group: boolean): TrackedEntry {
  const entry: TrackedEntry = {
    child,
    groupPid:
      process.platform !== "win32" && group && child.pid !== undefined ? child.pid : undefined,
  };

  /** 组长进程消失时的处理：组里还有孙进程就继续跟踪，否则摘除条目。 */
  const onExit = (): void => {
    child.off("error", onError);
    if (entry.groupPid !== undefined && groupAlive(entry.groupPid)) {
      // 只要整组还没消失就保留条目：退出清理时能对整组补 SIGKILL。
      entry.pollTimer = setInterval(() => {
        if (entry.groupPid !== undefined && !groupAlive(entry.groupPid)) forget(entry);
      }, GROUP_POLL_MS);
      // 不因为「观察残留进程组」阻止应用运行 / 退出。
      entry.pollTimer.unref?.();
      return;
    }
    forget(entry);
  };

  /** spawn 失败（例如 ENOENT）时子进程可能不会发 exit，直接摘除。 */
  const onError = (): void => {
    forget(entry);
  };

  entry.cleanup = () => {
    child.off("exit", onExit);
    child.off("error", onError);
  };
  child.once("exit", onExit);
  child.once("error", onError);
  tracked.set(child, entry);
  return entry;
}

/**
 * 把一个子进程登记到退出清理表。
 *
 * `exit` / `error` 事件会自动移除登记；若组长退出但进程组仍有孙进程，
 * 条目会保留到整组消失为止。`detached` 派生的调用方应传 `{ group: true }`。
 *
 * @param child 子进程句柄。
 * @param options.group 是否与 spawn 的 `detached` 对应、按进程组跟踪。
 * @returns 取消登记的函数。
 */
export function trackChild(child: ChildProcess, options: { group?: boolean } = {}): () => void {
  if (!isAlive(child)) return () => undefined;
  const entry = createEntry(child, options.group === true);

  if (terminating) {
    // 退出清理已经开始后才登记（例如在途 IPC 刚走到 spawn）：立刻强杀并等待回收。
    killChildProcessTree(child, "SIGKILL");
    const task = waitUntilClear([entry], KILL_WAIT_MS)
      .then(() => {
        if (entryClear(entry)) forget(entry);
      })
      .finally(() => {
        pendingKills.delete(task);
      });
    pendingKills.add(task);
  }

  return () => {
    forget(entry);
  };
}

/**
 * 终止全部已登记的子进程并等待它们彻底退出（含进程组里的孙进程）。
 *
 * 幂等：退出流程可重复调用。先 SIGTERM 给有序退出的机会，
 * 宽限期后对仍存活的**整组** SIGKILL；并等待清理期间登记的迟到进程被回收。
 *
 * @param graceMs SIGTERM 后的宽限毫秒数。
 */
export async function terminateTrackedChildren(
  graceMs: number = TERMINATE_GRACE_MS,
): Promise<void> {
  terminating = true;

  // 第一轮：优雅信号 + 宽限等待。
  const first = [...tracked.values()];
  for (const entry of first) killChildProcessTree(entry.child, "SIGTERM");
  await waitUntilClear(first, graceMs);

  // 第二轮：对宽限期后仍未清干净的条目（含只剩孙进程的组）强杀并等待。
  const force = [...tracked.values()].filter((entry) => !entryClear(entry));
  for (const entry of force) killChildProcessTree(entry.child, "SIGKILL");
  await waitUntilClear(force, KILL_WAIT_MS);

  // 清理期间新登记的条目（trackChild 已立即强杀）与残余条目：
  // 最多补几轮，避免持续注入把退出无限拖住。
  for (let round = 0; round < 3 && (tracked.size > 0 || pendingKills.size > 0); round += 1) {
    if (pendingKills.size > 0) await Promise.allSettled([...pendingKills]);
    const leftovers = [...tracked.values()].filter((entry) => !entryClear(entry));
    if (leftovers.length === 0) break;
    for (const entry of leftovers) killChildProcessTree(entry.child, "SIGKILL");
    await waitUntilClear(leftovers, KILL_WAIT_MS);
  }

  // 清理期间新登记的迟到子进程（trackChild 已立即强杀）也要等它们被回收。
  for (let round = 0; round < 5 && pendingKills.size > 0; round += 1) {
    await Promise.allSettled([...pendingKills]);
  }

  // 已彻底清干净的条目及时摘掉（含组长退出后为等孙进程而保留的轮询定时器）。
  for (const entry of [...tracked.values()]) {
    if (entryClear(entry)) forget(entry);
  }
}

/**
 * 同步强杀全部已登记的子进程（退出的最后兜底）。
 *
 * 只用于硬退出前：此时已经没有时间再等 SIGTERM / 事件循环，
 * 必须尽可能把进程树杀干净，避免 `app.exit(0)` 留下孤儿进程。
 */
export function killTrackedChildrenSync(): void {
  terminating = true;
  for (const entry of [...tracked.values()]) {
    killChildProcessTree(entry.child, "SIGKILL");
    if (
      entry.groupPid !== undefined &&
      process.platform !== "win32" &&
      groupAlive(entry.groupPid)
    ) {
      try {
        process.kill(-entry.groupPid, "SIGKILL");
      } catch {
        // 已经消失。
      }
    }
    forget(entry);
  }
}
