/**
 * 零依赖的格式 / 文本卫生门禁（AGENTS.md §11、§13）。
 *
 * 不引入 Prettier / ESLint：仓库只要求最基本且不会误伤中文注释的规则 ——
 * 统一 LF、无 Tab 缩进、行尾无多余空格、非空文件以换行结尾。
 * 扫描仓库自己的源码与文档（排除 node_modules / 构建产物）。
 */

import { readdirSync, readFileSync } from "node:fs";
import { extname, join, relative } from "node:path";

/** 跳过的目录（依赖与构建产物都可重建）。 */
const SKIP_DIRS = new Set(["node_modules", ".git", "out", ".vite"]);

/** 需要检查的文本扩展名。 */
const CHECK_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".json",
  ".md",
  ".css",
  ".html",
  ".svg",
]);

/** 收集违规信息。 */
const violations = [];

/**
 * 递归检查目录下的文本文件。
 *
 * @param dir 绝对目录路径。
 */
function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(join(dir, entry.name));
      continue;
    }
    if (!entry.isFile() || !CHECK_EXTENSIONS.has(extname(entry.name))) continue;

    const file = join(dir, entry.name);
    const text = readFileSync(file, "utf8");
    const rel = relative(process.cwd(), file);
    if (/\r/.test(text)) violations.push(`${rel}: 含 CR/CRLF，统一使用 LF`);
    if (text.length > 0 && !text.endsWith("\n")) {
      violations.push(`${rel}: 文件末尾缺少换行`);
    }
    const lines = text.split("\n");
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      if (/\t/.test(line)) violations.push(`${rel}:${index + 1}: 含 Tab 缩进`);
      if (/[ \t]+$/.test(line)) violations.push(`${rel}:${index + 1}: 行尾有多余空白`);
    }
  }
}

walk(process.cwd());
if (violations.length > 0) {
  console.error(violations.join("\n"));
  console.error(`\n格式检查失败：${violations.length} 处`);
  process.exit(1);
}
console.log("格式检查通过");
