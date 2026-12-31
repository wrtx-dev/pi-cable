/**
 * 确保 node-pty 的 POSIX 辅助进程具备可执行位。
 *
 * node-pty 的 `spawn-helper` 负责 forkpty 后的 exec；npm 包里的文件权限在
 * 部分 npm 版本 / 解包环境中会丢失执行位，表现为运行时 `posix_spawnp failed`。
 * 这里在安装与打包前只对本机架构的 prebuild 做一次 `chmod 755`（Windows 跳过），
 * 不修改依赖内容、不改 Pi 配置。
 */

import { chmodSync, existsSync } from "node:fs";
import { join } from "node:path";

if (process.platform === "win32") process.exit(0);

const root = join(process.cwd(), "node_modules", "node-pty");
const candidates = [
  join(root, "prebuilds", `${process.platform}-${process.arch}`, "spawn-helper"),
  join(root, "build", "Release", "spawn-helper"),
];

for (const candidate of candidates) {
  if (!existsSync(candidate)) continue;
  try {
    chmodSync(candidate, 0o755);
  } catch (error) {
    // 权限不足时给出可读提示（不静默：否则启动终端时才以莫名的 posix_spawnp 失败）。
    process.stderr.write(
      `[pi-cable] 无法设置 node-pty spawn-helper 的可执行权限：${candidate}\n${String(error)}\n`,
    );
    process.exit(1);
  }
}
