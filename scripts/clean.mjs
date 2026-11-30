/**
 * 清理构建产物（AGENTS.md §11）。
 *
 * 存在的理由：`out/`（Electron Forge 的打包产物）本机能到 400MB 以上，
 * `.vite/`（dev 构建缓存）也有几十 MB，都属于「随时可重建、不该进版本库」的东西。
 * `rm -rf` 在 Windows 的 cmd 里不可用，因此用一个跨平台的小脚本代替。
 *
 * 用法：
 *   node scripts/clean.mjs out .vite          # npm run clean
 *   node scripts/clean.mjs out .vite node_modules   # npm run clean:all
 */

import { rm, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";

/** 要清理的目录（相对仓库根目录，由调用方传入）。 */
const targets = process.argv.slice(2);

if (targets.length === 0) {
  console.error("用法：node scripts/clean.mjs <目录> [目录…]");
  process.exit(1);
}

/**
 * 计算一个路径占用的字节数（只用于打印「省了多少」，失败不影响清理）。
 *
 * @param path 绝对路径。
 * @returns 字节数；取不到时 0。
 */
const du = async (path) => {
  const { execFile } = await import("node:child_process");
  return new Promise((done) => {
    execFile("du", ["-sk", path], (error, stdout) => {
      if (error) return done(0);
      const kb = Number.parseInt(stdout.split(/\s+/)[0] ?? "0", 10);
      done(Number.isFinite(kb) ? kb * 1024 : 0);
    });
  });
};

/**
 * 把字节数变成人读的大小。
 *
 * @param bytes 字节数。
 * @returns 形如 `425.3 MB` 的字符串。
 */
const human = (bytes) =>
  bytes >= 1024 ** 3
    ? `${(bytes / 1024 ** 3).toFixed(1)} GB`
    : bytes >= 1024 ** 2
      ? `${(bytes / 1024 ** 2).toFixed(1)} MB`
      : bytes >= 1024
        ? `${(bytes / 1024).toFixed(1)} KB`
        : `${bytes} B`;

let freed = 0;
for (const target of targets) {
  const path = resolve(process.cwd(), target);
  try {
    await stat(path);
  } catch {
    // 不存在是正常情况（例如还没跑过 package）：跳过，不当作错误。
    console.log(`跳过 ${target}（不存在）`);
    continue;
  }
  // 只允许删仓库内的相对目录：避免 `node scripts/clean.mjs /` 这类误操作。
  // 用 `relative()` 而不是字符串前缀：Windows 的分隔符是 `\`，前缀比较会把
  // `C:\repo\out` 判成「仓库外」，导致脚本在 Windows 上直接拒绝干活。
  const rel = relative(process.cwd(), path);
  if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) {
    console.error(`拒绝清理仓库外的路径：${path}`);
    process.exit(1);
  }
  const size = await du(path);
  await rm(path, { recursive: true, force: true });
  freed += size;
  console.log(`已删除 ${target}（${human(size)}）`);
}
console.log(`共释放 ${human(freed)}`);
