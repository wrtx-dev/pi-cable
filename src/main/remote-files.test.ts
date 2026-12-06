/**
 * `remote-files.ts` 的单测（AGENTS.md §4.2、§7.1）。
 *
 * 覆盖两类容易出错的点：`find` 输出到补全路径的转换，以及脚本本身的可用性
 * （用本机 `sh` 真跑一遍，验证 prune 与 `./` 前缀处理）。
 */

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildRemoteFileListScript, parseRemoteFileList } from "./remote-files";

describe("parseRemoteFileList", () => {
  it("去掉 ./ 前缀、排序", () => {
    expect(parseRemoteFileList("./b.ts\n./a.ts\n")).toEqual(["a.ts", "b.ts"]);
  });

  it("过滤二进制与媒体扩展名", () => {
    expect(parseRemoteFileList("./a.png\n./b.ts\n./c.zip\n./d.woff2\n")).toEqual(["b.ts"]);
  });

  it("去重、忽略空行与越界路径", () => {
    expect(parseRemoteFileList("./a.ts\n\n./a.ts\n../etc/passwd\n")).toEqual(["a.ts"]);
  });

  it("遵守条数上限", () => {
    const stdout = Array.from({ length: 10 }, (_, index) => `./f${index}.ts`).join("\n");
    expect(parseRemoteFileList(stdout, 3)).toHaveLength(3);
  });
});

describe("buildRemoteFileListScript", () => {
  it("工作目录不存在时以 3 退出（上层当作空列表）", () => {
    expect(buildRemoteFileListScript("/x")).toContain("|| exit 3");
  });

  it("路径里的单引号被转义", () => {
    expect(buildRemoteFileListScript("/a'b")).toContain(`'/a'\\''b'`);
  });
});

describe("脚本实跑（本机 sh）", () => {
  it.skipIf(process.platform === "win32")("跳过 node_modules 等目录并给出相对路径", () => {
    const dir = mkdtempSync(join(tmpdir(), "pi-cable-files-"));
    try {
      writeFileSync(join(dir, "a.ts"), "");
      mkdirSync(join(dir, "src"));
      writeFileSync(join(dir, "src", "b.ts"), "");
      mkdirSync(join(dir, "node_modules"));
      writeFileSync(join(dir, "node_modules", "c.js"), "");
      writeFileSync(join(dir, "logo.png"), "");

      const stdout = execFileSync("sh", ["-c", buildRemoteFileListScript(dir)], {
        encoding: "utf-8",
      });
      expect(parseRemoteFileList(stdout)).toEqual(["a.ts", "src/b.ts"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
