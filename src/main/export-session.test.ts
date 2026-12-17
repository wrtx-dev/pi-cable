/**
 * 导出分支（AGENTS.md §7.13，`/export`）。
 *
 * 保存对话框本身无法自动化，因此把「拿到路径之后做什么」独立成 `performExport`，
 * 在这里覆盖三条分支：`.jsonl` 复制会话文件、其余走 RPC、以及两者的错误映射。
 */

import { describe, expect, it } from "vitest";
import { exportKindFor, performExport } from "./export-session";

describe("exportKindFor", () => {
  it("按扩展名区分格式（大小写不敏感）", () => {
    expect(exportKindFor("/tmp/a.jsonl")).toBe("jsonl");
    expect(exportKindFor("/tmp/a.JSONL")).toBe("jsonl");
    expect(exportKindFor("/tmp/a.html")).toBe("html");
    // 没有扩展名 / 其它扩展名一律按 HTML（与 TUI 一致）。
    expect(exportKindFor("/tmp/a")).toBe("html");
    expect(exportKindFor("/tmp/a.txt")).toBe("html");
  });
});

describe("performExport", () => {
  it("html：调用 RPC 并返回 Pi 报告的实际路径", async () => {
    let called: string | null = null;
    const result = await performExport(
      {
        exportHtml: async (path) => {
          called = path;
          return path;
        },
        exists: async () => true,
      },
      "/tmp/session.html",
    );

    expect(called).toBe("/tmp/session.html");
    expect(result).toEqual({ ok: true, path: "/tmp/session.html" });
  });

  it("html：上游没给路径时回退到用户选的目标路径", async () => {
    const result = await performExport(
      { exportHtml: async () => null, exists: async () => true },
      "/tmp/x.html",
    );
    expect(result).toEqual({ ok: true, path: "/tmp/x.html" });
  });

  it("jsonl：直接复制会话文件，不调用 export_html", async () => {
    const copies: Array<[string, string]> = [];
    const result = await performExport(
      {
        exportHtml: async () => {
          throw new Error("不应调用 export_html");
        },
        sessionFile: "/tmp/sessions/abc.jsonl",
        copy: async (from, to) => {
          copies.push([from, to]);
        },
      },
      "/tmp/out.jsonl",
    );

    expect(copies).toEqual([["/tmp/sessions/abc.jsonl", "/tmp/out.jsonl"]]);
    expect(result).toEqual({ ok: true, path: "/tmp/out.jsonl" });
  });

  it("jsonl：会话尚未落盘时给出可读提示，且**不调用 copy**", async () => {
    const copies: string[] = [];
    const result = await performExport(
      {
        exportHtml: async () => null,
        sessionFile: undefined,
        copy: async (from) => {
          copies.push(from);
        },
      },
      "/tmp/out.jsonl",
    );

    expect(copies).toEqual([]);
    expect(result.ok).toBe(false);
    if (!result.ok && !result.cancelled) {
      // 文案随配置语言变化（主进程的 `tm()`），这里只断言「有可读文案」。
      expect(result.error.length).toBeGreaterThan(0);
    }
  });

  it("jsonl：目标就是会话文件自身时拒绝（同文件复制会截断原文件）", async () => {
    const copies: string[] = [];
    const result = await performExport(
      {
        exportHtml: async () => null,
        sessionFile: "/tmp/sessions/abc.jsonl",
        copy: async (from) => {
          copies.push(from);
        },
      },
      "/tmp/sessions/./abc.jsonl",
    );

    expect(copies).toEqual([]);
    expect(result.ok).toBe(false);
    if (!result.ok && !result.cancelled) {
      expect(result.error.length).toBeGreaterThan(0);
    }
  });

  it("jsonl：复制失败时返回失败结果而不是抛出", async () => {
    const result = await performExport(
      {
        exportHtml: async () => null,
        sessionFile: "/tmp/sessions/abc.jsonl",
        copy: async () => {
          throw new Error("EACCES: permission denied");
        },
      },
      "/root/out.jsonl",
    );

    expect(result.ok).toBe(false);
    if (!result.ok && !result.cancelled) {
      expect(result.error).toContain("EACCES");
    }
  });

  it("html：RPC 报成功但文件不存在时不说「已导出」", async () => {
    const result = await performExport(
      { exportHtml: async () => "/tmp/ghost.html", exists: async () => false },
      "/tmp/ghost.html",
    );

    expect(result.ok).toBe(false);
    if (!result.ok && !result.cancelled) {
      expect(result.error.length).toBeGreaterThan(0);
    }
  });

  it("html：文件确认存在时才返回成功", async () => {
    const checked: string[] = [];
    const result = await performExport(
      {
        exportHtml: async () => "/tmp/real.html",
        exists: async (path) => {
          checked.push(path);
          return true;
        },
      },
      "/tmp/real.html",
    );

    expect(checked).toEqual(["/tmp/real.html"]);
    expect(result).toEqual({ ok: true, path: "/tmp/real.html" });
  });

  it("空会话的错误被映射成可读文案", async () => {
    const result = await performExport(
      {
        exportHtml: async () => {
          throw new Error("Nothing to export yet - start a conversation first");
        },
      },
      "/tmp/empty.html",
    );

    expect(result.ok).toBe(false);
    if (!result.ok && !result.cancelled) {
      // 关键：不能把提供方原文（英文协议错误）直接甩给用户；
      // 具体语言由 `tm()` 决定，因此断言「已替换」而非固定文案。
      expect(result.error).not.toMatch(/start a conversation first/i);
      expect(result.error.length).toBeGreaterThan(0);
    }
  });

  it("其它错误原样透传（便于排障）", async () => {
    const result = await performExport(
      {
        exportHtml: async () => {
          throw new Error("EACCES: permission denied");
        },
      },
      "/root/x.html",
    );

    expect(result.ok).toBe(false);
    if (!result.ok && !result.cancelled) {
      expect(result.error).toBe("EACCES: permission denied");
    }
  });
});
