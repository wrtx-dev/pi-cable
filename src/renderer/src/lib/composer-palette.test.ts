/**
 * `/` 面板的候选构造（AGENTS.md §7.1、§7.13）。
 *
 * 重点覆盖「应用动作」这三件事，因为它们会随着复刻 TUI 命令持续增长：
 * 顺序（用户按肌肉记忆选第 N 项）、过滤（输入 `/zzz` 时不能只留下动作）、
 * 以及文案键（漏一个键在英文界面下会露出原始 key）。
 */

import { describe, expect, it } from "vitest";
import {
  APP_ACTIONS,
  buildFileItems,
  buildSlashItems,
  type AppActionLabelKey,
} from "./composer-palette";
import { translate } from "@shared/i18n";
import { filterCommands } from "./composer-trigger";

/** 假的命令列表（Pi `get_commands` 的三种来源各一条）。 */
const commands = [
  {
    name: "fix-tests",
    source: "prompt" as const,
    description: "修失败的测试",
    argumentHint: "[file]",
  },
  { name: "attach", source: "extension" as const, description: "挂到会话" },
  { name: "skill:pdf", source: "skill" as const },
];

/**
 * 用真实字典构造翻译函数，避免测试里另写一套文案导致漂移。
 *
 * @param language 语言。
 * @returns 翻译函数。
 */
function translator(language: "zh-CN" | "en-US") {
  return (key: AppActionLabelKey | "palette.appAction"): string => translate(language, key);
}

describe("buildSlashItems", () => {
  it("命令在前、应用动作在后，动作顺序稳定", () => {
    const items = buildSlashItems([], "", translator("zh-CN"));

    expect(items.map((item) => item.action)).toEqual([
      "compact",
      "copy",
      "export",
      "import",
      "fork",
      "clone",
      "tree",
      "reload",
      "sessionInfo",
      "newSession",
      "renameSession",
    ]);
    // 顺序是显式约定的，不允许被对象键顺序或排序函数悄悄改掉。
    expect(APP_ACTIONS.map((action) => action.id)).toEqual([
      "compact",
      "copy",
      "export",
      "import",
      "fork",
      "clone",
      "tree",
      "reload",
      "sessionInfo",
      "newSession",
      "renameSession",
    ]);
  });

  it("命令条目带 `/` 前缀并保留来源（决定图标）", () => {
    const items = buildSlashItems(commands, "", translator("zh-CN"));
    const commandItems = items.filter((item) => item.command);

    expect(commandItems.map((item) => item.label)).toEqual([
      "/fix-tests",
      "/attach",
      "/skill:pdf",
    ]);
    expect(commandItems.map((item) => item.kind)).toEqual(["prompt", "extension", "skill"]);
    expect(commandItems[0]?.hint).toBe("修失败的测试");
  });

  it("查询同时过滤命令与动作（`/zzz` 不能只剩动作）", () => {
    // 真实用法：Composer 先 `filterCommands` 再交给 buildSlashItems。
    const items = buildSlashItems(filterCommands(commands, "zzz"), "zzz", translator("zh-CN"));
    expect(items).toEqual([]);
  });

  it("按查询只留下匹配的动作（中文与英文各自可匹配）", () => {
    // 中文「复制」同时命中「复制最后回复」与「复制为新会话」（clone），顺序即动作顺序。
    const zh = buildSlashItems([], "复制", translator("zh-CN"));
    expect(zh.map((item) => item.action)).toEqual(["copy", "clone"]);

    const zhLast = buildSlashItems([], "最后回复", translator("zh-CN"));
    expect(zhLast.map((item) => item.action)).toEqual(["copy"]);

    // 英文查询 "copy" 同时命中 "Copy last reply" 与 "Clone as new session"
    // （clone 的英文文案里没有 copy，这里用 "clone" 精确定位）。
    const en = buildSlashItems([], "clone", translator("en-US"));
    expect(en.map((item) => item.action)).toEqual(["clone"]);

    const enCopy = buildSlashItems([], "last reply", translator("en-US"));
    expect(enCopy.map((item) => item.action)).toEqual(["copy"]);
  });

  it("每个动作的文案键在中英两个字典里都有（不漏 key）", () => {
    for (const language of ["zh-CN", "en-US"] as const) {
      for (const action of APP_ACTIONS) {
        const text = translate(language, action.labelKey);
        expect(text).not.toBe(action.labelKey);
        expect(text.length).toBeGreaterThan(0);
      }
    }
  });

  it("应用动作的提示统一标注「本机执行」", () => {
    const items = buildSlashItems([], "", translator("en-US"));
    const actionHints = new Set(items.filter((item) => item.action).map((item) => item.hint));
    expect(actionHints).toEqual(new Set(["App action (runs locally)"]));
  });
});

describe("buildFileItems", () => {
  it("目录保持目录类型，文件保持文件类型", () => {
    const items = buildFileItems([
      { path: "src", isDirectory: true },
      { path: "README.md", isDirectory: false },
    ]);

    expect(items.map((item) => item.kind)).toEqual(["directory", "file"]);
    expect(items.map((item) => item.file?.path)).toEqual(["src", "README.md"]);
  });
});
