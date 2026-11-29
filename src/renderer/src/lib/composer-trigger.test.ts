import { describe, expect, it } from "vitest";
import {
  applyCompletion,
  detectTrigger,
  filterCommands,
  filterFiles,
  mentionText,
} from "./composer-trigger";
import type { PiCommandInfo } from "@shared/types";

const cmd = (name: string, source: PiCommandInfo["source"] = "extension"): PiCommandInfo => ({
  name,
  source,
  description: name === "fix-tests" ? "Fix failing tests" : undefined,
});

describe("detectTrigger", () => {
  it("行首 / 触发斜杠命令", () => {
    expect(detectTrigger("/fix", 4)).toEqual({ kind: "slash", start: 0, query: "fix" });
  });

  it("命令名后出现空格就不再补全", () => {
    expect(detectTrigger("/fix-tests arg", 13)).toBeNull();
  });

  it("空白后的 @ 触发文件引用", () => {
    expect(detectTrigger("看下 @src/ap", 10)).toEqual({ kind: "mention", start: 3, query: "src/ap" });
    expect(detectTrigger("@src", 4)).toEqual({ kind: "mention", start: 0, query: "src" });
  });

  it("邮箱里的 @ 不触发", () => {
    expect(detectTrigger("someone@example", 15)).toBeNull();
  });

  it("@ 后遇到空白结束", () => {
    expect(detectTrigger("@src/a.ts 再看", 13)).toBeNull();
  });

  it("支持引号路径（可含空格）", () => {
    expect(detectTrigger('@"my file', 9)).toEqual({ kind: "mention", start: 0, query: "my file" });
  });
});

describe("filterCommands / filterFiles", () => {
  it("前缀命中排在包含命中之前", () => {
    const list = [cmd("aaa-fix"), cmd("fix-tests")];
    expect(filterCommands(list, "fix").map((c) => c.name)).toEqual(["fix-tests", "aaa-fix"]);
  });

  it("空查询返回全部", () => {
    const list = [cmd("a"), cmd("b")];
    expect(filterCommands(list, "")).toHaveLength(2);
  });

  it("文件按路径前缀 > 文件名前缀 > 包含排序，目录优先", () => {
    const files = [
      { path: "src/deep/a.ts", isDirectory: false },
      { path: "a.ts", isDirectory: false },
      { path: "a", isDirectory: true },
      { path: "docs/a.md", isDirectory: false },
    ];
    const result = filterFiles(files, "a").map((f) => f.path);
    expect(result[0]).toBe("a"); // 路径前缀 + 目录
    expect(result).toContain("a.ts");
    expect(result).toContain("src/deep/a.ts");
  });

  it("最多返回 limit 条", () => {
    const many = Array.from({ length: 100 }, (_, i) => ({ path: `f${i}.ts`, isDirectory: false }));
    expect(filterFiles(many, "f").length).toBe(40);
  });
});

describe("mentionText / applyCompletion", () => {
  it("含空格的路径加引号", () => {
    expect(mentionText("src/a.ts")).toBe("@src/a.ts");
    expect(mentionText("my notes/a b.md")).toBe('@"my notes/a b.md"');
  });

  it("替换触发词并返回新光标位置", () => {
    const text = "看下 @src/ap 的实现";
    const trigger = detectTrigger(text, 10);
    expect(trigger).not.toBeNull();
    const applied = applyCompletion(text, trigger!, "@src/app.ts");
    expect(applied.text).toBe("看下 @src/app.ts 的实现");
    expect(applied.caret).toBe("看下 @src/app.ts".length);
  });

  it("命令补全在末尾追加空格", () => {
    const applied = applyCompletion("/fix", { kind: "slash", start: 0, query: "fix" }, "/fix-tests", " ");
    expect(applied.text).toBe("/fix-tests ");
    expect(applied.caret).toBe(11);
  });
});
