/**
 * `system-prompt.ts` 的单测（AGENTS.md §7.8）。
 *
 * 系统提示以「按名覆盖的 system 消息」追加进会话：重放的顺序、`null` 删除、
 * 工具先加后减、未知段名保留，都直接决定界面展示的 prompt 是否正确。
 */

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  appendPromptPath,
  buildSystemPromptView,
  hasAppendPrompt,
  readAppendPrompt,
  writeAppendPrompt,
} from "./system-prompt";

const systemEntry = (message: Record<string, unknown>) => ({
  type: "message",
  id: "e",
  parentId: null,
  timestamp: "2026-01-01T00:00:00.000Z",
  message: { role: "system", ...message },
});

describe("buildSystemPromptView", () => {
  it("没有 system 消息时返回 null", () => {
    expect(buildSystemPromptView([])).toBeNull();
    expect(
      buildSystemPromptView([
        { type: "message", message: { role: "user", content: "hi" } },
        null,
        "garbage",
      ]),
    ).toBeNull();
  });

  it("按出现顺序重放：后写覆盖同名段，null 删除段", () => {
    const view = buildSystemPromptView([
      systemEntry({ sections: { preamble: "P1", rules: "R1", docs: "D1" } }),
      systemEntry({ sections: { preamble: "P2", rules: null } }),
      systemEntry({ sections: { addendum: "追加" } }),
    ]);

    expect(view).not.toBeNull();
    expect(view?.sections.map((s) => [s.name, s.text])).toEqual([
      ["preamble", "P2"],
      ["docs", "D1"],
      ["addendum", "追加"],
    ]);
    expect(view?.sections.find((s) => s.name === "preamble")?.label).toBe("基础设定");
    expect(view?.sections.find((s) => s.name === "addendum")?.label).toBe("附加指令");
  });

  it("未知段名回退到原名，不丢内容；非字符串值忽略", () => {
    const view = buildSystemPromptView([
      systemEntry({ sections: { custom_section: "hello", skip: 42, alsoSkip: null } }),
    ]);
    expect(view?.sections).toEqual([
      { name: "custom_section", label: "custom_section", text: "hello" },
    ]);
  });

  it("工具清单：toolsAdded 累加、toolsRemoved 移除，同一消息内先加后减", () => {
    const view = buildSystemPromptView([
      systemEntry({
        toolsAdded: [{ name: "read" }, { name: "bash" }, { name: "" }, null],
      }),
      systemEntry({
        toolsAdded: [{ name: "edit" }, { name: "bash" }],
        toolsRemoved: [{ name: "read" }],
      }),
    ]);
    expect(view?.tools).toEqual(["bash", "edit"]);
  });

  it("totalChars 是各段正文字符数之和", () => {
    const view = buildSystemPromptView([
      systemEntry({ sections: { a: "123", b: "12345" } }),
    ]);
    expect(view?.totalChars).toBe(8);
  });
});

describe("附加指令文件", () => {
  it("写入 / 读取 / 清空（空内容删除文件）与路径固定", async () => {
    const dir = mkdtempSync(join(tmpdir(), "pi-cable-sysprompt-"));
    try {
      expect(appendPromptPath(dir)).toBe(join(dir, "system-prompt-append.md"));
      expect(await readAppendPrompt(dir)).toBe("");
      expect(await hasAppendPrompt(dir)).toBe(false);

      await writeAppendPrompt(dir, "请用中文回答");
      expect(await readAppendPrompt(dir)).toBe("请用中文回答");
      expect(await hasAppendPrompt(dir)).toBe(true);

      await writeAppendPrompt(dir, "   ");
      expect(await readAppendPrompt(dir)).toBe("");
      expect(await hasAppendPrompt(dir)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
