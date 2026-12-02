/**
 * 会话导入（AGENTS.md §7.13，`/import`）。
 *
 * 导入意味着「把一个外部文件复制进会话目录」，因此每条失败路径都要能说清：
 * 不是会话文件、太大、读不到、写不进去、目标会覆盖别人。
 */

import { describe, expect, it } from "vitest";
import {
  importFileName,
  MAX_IMPORT_BYTES,
  parseSessionHeader,
  performImport,
} from "./import-session";

const at = new Date(2026, 11, 2, 19, 30, 0);

/**
 * 造一条会话文件的开头。
 *
 * @param patch 覆盖的 header 字段。
 * @returns JSONL 文本。
 */
function headerLine(patch: Record<string, unknown> = {}): string {
  return JSON.stringify({ type: "session", version: 3, id: "abc", cwd: "/tmp/p", ...patch });
}

describe("parseSessionHeader", () => {
  it("接受合法的 session header", () => {
    expect(parseSessionHeader(headerLine())).toEqual({ cwd: "/tmp/p", id: "abc" });
  });

  it("容忍 BOM、空行与后面的行（不要求必须在第 1 行）", () => {
    expect(parseSessionHeader(`\uFEFF\n\n${headerLine()}\n`)).toEqual({ cwd: "/tmp/p", id: "abc" });
  });

  it("缺 cwd 时降级为空串（调用方回退到当前 workspace）", () => {
    expect(parseSessionHeader(headerLine({ cwd: undefined }))).toEqual({ cwd: "", id: "abc" });
  });

  it("拒绝非 JSON / 非 session / 缺 id", () => {
    expect(parseSessionHeader("not json")).toBeNull();
    expect(parseSessionHeader(JSON.stringify({ type: "message", id: "x" }))).toBeNull();
    expect(parseSessionHeader(JSON.stringify({ type: "session", cwd: "/tmp" }))).toBeNull();
  });
});

describe("importFileName", () => {
  it("带时间戳后缀，保证唯一（不会覆盖已有会话）", () => {
    expect(importFileName("/tmp/x/2026-01-01T00-00-00-000Z_abc.jsonl", at)).toBe(
      `2026-01-01T00-00-00-000Z_abc-imported-${at.getTime()}.jsonl`,
    );
  });

  it("剔除路径分隔符与非安全字符（含 Windows 反斜杠）", () => {
    expect(importFileName("C:\\Users\\me\\my session (1).jsonl", at)).toBe(
      `my-session--1--imported-${at.getTime()}.jsonl`,
    );
  });

  it("全符号或隐藏文件的基名不会产生奇怪的名字", () => {
    expect(importFileName("/tmp/x/...jsonl", at)).toBe(`imported-${at.getTime()}.jsonl`);
    expect(importFileName("/tmp/x/.jsonl", at)).toBe(`imported-${at.getTime()}.jsonl`);
  });
});

describe("performImport", () => {
  /**
   * 造一组默认成功、可覆盖的依赖。
   *
   * @param overrides 覆盖项。
   * @returns 依赖与调用记录。
   */
  function deps(overrides: Record<string, unknown> = {}) {
    const calls: string[] = [];
    const base = {
      sessionRoot: "/sessions",
      sizeOf: async () => 1024,
      readHead: async () => headerLine(),
      ensureDir: async (path: string) => {
        calls.push(`mkdir:${path}`);
      },
      copy: async (from: string, to: string) => {
        calls.push(`copy:${from}->${to}`);
      },
      now: at,
      ...overrides,
    };
    return { deps: base, calls };
  }

  it("成功：建目录 + 复制到唯一目标", async () => {
    const { deps: d, calls } = deps();
    const plan = await performImport(d, "/tmp/src/session.jsonl");

    expect(plan.ok).toBe(true);
    if (plan.ok) {
      expect(plan.target).toBe(`/sessions/session-imported-${at.getTime()}.jsonl`);
      expect(plan.cwd).toBe("/tmp/p");
    }
    expect(calls).toEqual([
      "mkdir:/sessions",
      `copy:/tmp/src/session.jsonl->/sessions/session-imported-${at.getTime()}.jsonl`,
    ]);
  });

  it("超过大小上限直接拒绝（不读文件）", async () => {
    const { deps: d, calls } = deps({ sizeOf: async () => MAX_IMPORT_BYTES + 1 });
    const plan = await performImport(d, "/tmp/src/big.jsonl");

    expect(plan.ok).toBe(false);
    expect(calls).toEqual([]);
  });

  it("不是会话文件时拒绝，且不复制", async () => {
    const { deps: d, calls } = deps({ readHead: async () => "hello\n" });
    expect((await performImport(d, "/tmp/src/x.jsonl")).ok).toBe(false);
    expect(calls).toEqual([]);
  });

  it("读不到源文件 / 没有权限时给出可读原因", async () => {
    const missing = deps({
      readHead: async () => {
        throw new Error("ENOENT: no such file or directory, open '/tmp/src/x.jsonl'");
      },
    });
    expect(await performImport(missing.deps, "/tmp/src/x.jsonl")).toMatchObject({ ok: false });

    const denied = deps({
      copy: async () => {
        throw new Error("EACCES: permission denied");
      },
    });
    const plan = await performImport(denied.deps, "/tmp/src/x.jsonl");
    expect(plan.ok).toBe(false);
    if (!plan.ok) {
      // 不能把 Node 的原始英文文案甩给用户。
      expect(plan.error).not.toMatch(/EACCES/u);
    }
  });
});
