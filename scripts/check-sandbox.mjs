/**
 * 开发前置检查（由 `npm start` 的 prestart 触发）。
 *
 * 目的单一：把「Electron 因 chrome-sandbox 权限不对而 FATAL 退出」这种
 * 让人摸不着头脑的报错，换成一句能照做的提示。
 *
 * 只提示、不改权限、不降低安全设置 —— 是否放弃沙箱由用户显式选择
 * （`npm run start:no-sandbox`）。
 *
 * 只在 Linux 生效：macOS / Windows 不需要 chrome-sandbox，也不存在这个文件，
 * 早先没有平台判断，导致在这两个平台上每次 `npm start` 都打印一段无关的 Linux 指引。
 */

import { statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

/**
 * 找到 electron 包目录。
 *
 * @returns electron 包目录的绝对路径；未安装时返回 null。
 */
function electronPackageDir() {
  try {
    const require = createRequire(import.meta.url);
    // require.resolve 拿到 dist/index.js，向上一级即包目录。
    return dirname(dirname(require.resolve("electron")));
  } catch {
    return null;
  }
}

/** 沙箱辅助程序期望的 setuid 权限位。 */
const SETUID_BIT = 0o4000;

// 非 Linux 平台没有 chrome-sandbox 机制，直接跳过。
if (process.platform !== "linux") process.exit(0);

const packageDir = electronPackageDir();
if (!packageDir) {
  // 依赖还没装好时不用提示，npm install 之后自然会好。
  process.exit(0);
}

const sandboxPath = join(packageDir, "dist", "chrome-sandbox");

try {
  const mode = statSync(sandboxPath).mode;
  if (mode & SETUID_BIT) {
    // 权限正确，无需提示。
    process.exit(0);
  }
} catch {
  // 文件不存在（例如二进制尚未下载）时也给出同一条提示。
}

process.stdout.write(
  [
    "",
    "提示：chrome-sandbox 没有 setuid 权限，直接启动会以 FATAL 退出。",
    "",
    "  方式一（推荐，修复权限）：",
    "    sudo chown root:root node_modules/electron/dist/chrome-sandbox",
    "    sudo chmod 4755 node_modules/electron/dist/chrome-sandbox",
    "",
    "  方式二（放弃 Chromium 沙箱，仅本地开发用）：",
    "    npm run start:no-sandbox",
    "",
    "  Wayland 下如果启动后闪退或白屏，再加 X11 参数：",
    "    npx electron-forge start -- --no-sandbox --ozone-platform=x11",
    "",
  ].join("\n"),
);
