/**
 * `remote-files.ts` 的单测（AGENTS.md §4.2、§7.1）。
 *
 * 覆盖两类容易出错的点：`find` 输出到补全路径的转换，以及脚本本身的可用性
 * （用本机 `sh` 真跑一遍，验证 prune 与 `./` 前缀处理）。
 */

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildRemoteFileListScript,
  buildRemoteMentionBatchScript,
  buildWindowsRemoteFileListScript,
  buildWindowsRemoteMentionBatchScript,
  parseRemoteFileList,
  parseRemoteMentionBatch,
} from "./remote-files";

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

  it("带 -xdev 不跨文件系统挂载点", () => {
    expect(buildRemoteFileListScript("/w")).toContain("find . -xdev -maxdepth 6");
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

describe("buildRemoteMentionBatchScript / parseRemoteMentionBatch", () => {
  it("解析逐行结果：ok / missing / outside / tooLarge，越界索引忽略", () => {
    const stdout = [
      "R\t0\tok\taGVsbG8=",
      "R\t1\tmissing\t",
      "R\t9\toutside\t",
      "R\t2\ttooLarge\t",
      "garbage",
      "",
    ].join("\n");
    const results = parseRemoteMentionBatch(stdout, 4);
    expect(results[0]).toEqual({ status: "ok", data: "aGVsbG8=" });
    expect(results[1]).toEqual({ status: "missing" });
    expect(results[2]).toEqual({ status: "tooLarge" });
    expect(results[3]).toEqual({ status: "missing" });
  });

  it("批量脚本包含根目录守卫与按索引输出", () => {
    const script = buildRemoteMentionBatchScript("/w", ["/w/a.ts", "/w/b.ts"]);
    expect(script).toContain("readlink -f -- '/w'");
    expect(script).toContain("exit 4");
    expect(script).toContain("printf 'R\\t0\\tok\\t%s\\n'");
    expect(script).toContain("printf 'R\\t1\\tok\\t%s\\n'");
  });

  it.skipIf(process.platform === "win32")(
    "一条脚本批量读取：正常文件 / 缺失 / 越界符号链接 / 超限",
    () => {
      const dir = mkdtempSync(join(tmpdir(), "pi-cable-mention-batch-"));
      const outside = mkdtempSync(join(tmpdir(), "pi-cable-mention-outside-"));
      try {
        writeFileSync(join(dir, "a.ts"), "const a = 1;\n");
        writeFileSync(join(dir, "big.txt"), Buffer.alloc(256 * 1024 + 1, 97));
        writeFileSync(join(outside, "secret.txt"), "secret");
        symlinkSync(join(outside, "secret.txt"), join(dir, "link.txt"));

        const paths = ["a.ts", "missing.ts", "big.txt", "link.txt"].map(
          (name) => `${dir}/${name}`,
        );
        const stdout = execFileSync("sh", ["-c", buildRemoteMentionBatchScript(dir, paths)], {
          encoding: "utf-8",
        });
        const results = parseRemoteMentionBatch(stdout, paths.length);
        expect(results[0]?.status).toBe("ok");
        expect(Buffer.from(results[0]?.data ?? "", "base64").toString("utf-8")).toBe(
          "const a = 1;\n",
        );
        expect(results[1]?.status).toBe("missing");
        expect(results[2]?.status).toBe("tooLarge");
        expect(results[3]?.status).toBe("outside");
      } finally {
        rmSync(dir, { recursive: true, force: true });
        rmSync(outside, { recursive: true, force: true });
      }
    },
  );
});

describe("Windows 远程文件脚本", () => {
  it("PowerShell 列文件脚本：目录不存在退出 3、跳过 ReparsePoint 与依赖目录", () => {
    const script = buildWindowsRemoteFileListScript("C:\\w", 100);
    expect(script).toContain("exit 3");
    expect(script).toContain("ReparsePoint");
    expect(script).toContain("node_modules");
    expect(script).toContain("4000".replace("4000", "100"));
    expect(script).not.toContain('"C:\\w"');
  });

  it("PowerShell 批量 @ 脚本：边界 / ReparsePoint / 超限 / R TSV 格式", () => {
    const script = buildWindowsRemoteMentionBatchScript("C:\\w", ["C:\\w\\a.ts"]);
    expect(script).toContain("OrdinalIgnoreCase");
    expect(script).toContain("ReparsePoint");
    expect(script).toContain("tooLarge");
    expect(script).toContain("`tok`t");
  });
});
