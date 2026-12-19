/**
 * Pi 安装的预检探针。
 *
 * 界面在承诺「对话可用」之前，需要先知道 `pi` 是否可执行。
 * 为此专门启动一个完整的 RPC 会话过于浪费，因此这里只运行一次
 * `pi --version` 并汇报结果。
 */

import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { trackChild } from "./child-registry";
import { tm } from "./i18n";
import type { HealthReport } from "../shared/types";

/** `pi --version` 的允许耗时，超过则判定探针失败。 */
const PROBE_TIMEOUT_MS = 5_000;

/**
 * 解析 `pi` 可执行文件，遵循与传输层相同的覆盖规则。
 *
 * @returns 用于执行的可执行文件名或绝对路径。
 */
export function resolvePiExecutable(): string {
  return process.env.PI_GUI_PI_PATH?.trim() || "pi";
}

/**
 * 运行 `pi --version` 并构造健康报告。
 *
 * @param sessionDir 默认会话目录，原样回传给界面展示。
 * @param cwd 实际生效的工作目录，同样回传给界面。
 * @returns 成功时为 `ok: true` 并带版本号，否则带失败原因。
 */
export async function runPiVersion(
  sessionDir: string,
  cwd: string,
  piPathOverride?: string,
): Promise<HealthReport> {
  const exe = piPathOverride?.trim() || resolvePiExecutable();
  // 一次读取并复用：家目录在整个进程生命周期内不会变。
  const homeDir = homedir();

  return new Promise<HealthReport>((resolve) => {
    const child = execFile(
      exe,
      ["--version"],
      { timeout: PROBE_TIMEOUT_MS, env: process.env },
      (error, stdout, stderr) => {
        if (error) {
          // 这里的 ENOENT 表示可执行文件不存在；
          // 其他失败说明文件存在但无法运行，两者需要不同的提示。
          const missing = (error as NodeJS.ErrnoException).code === "ENOENT";
          resolve({
            ok: false,
            piPath: missing ? undefined : exe,
            sessionDir,
            cwd,
            homeDir,
            // 由 PiService.health() 覆盖为真实决议结果；probe 本身不读配置。
            workspace: { path: null, source: "none" },
            message: missing
              ? tm("main.piPathMissing", { exe })
              : tm("main.piVersionFailed", { exe, detail: (stderr || error.message).trim() }),
          });
          return;
        }

        resolve({
          ok: true,
          piPath: exe,
          version: stdout.trim().split("\n")[0] || "unknown",
          sessionDir,
          cwd,
          homeDir,
          // 同上：真实决议由调用方覆盖。
          workspace: { path: null, source: "none" },
        });
      },
    );
    // 登记到退出清理表：退出时仍在跑的 `pi --version` 也要被终止。
    trackChild(child);
  });
}
