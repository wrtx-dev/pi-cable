/**
 * `config-store.ts` 通用归一化 / 合并的单测（AGENTS.md §9.2）。
 *
 * remote 字段的专门用例在 `config-store.remote.test.ts`；这里覆盖基础字段的
 * 容错、钳制与补丁按分类浅合并。
 */

import { describe, expect, it } from "vitest";
import { defaultSettings, mergePatch, normalizeSettings, resolveBackend } from "./config-store";
import type { AppSettingsPatch } from "../shared/types";

describe("defaultSettings", () => {
  it("每次返回全新对象（修改互不影响）", () => {
    const a = defaultSettings();
    const b = defaultSettings();
    expect(a).toEqual(b);
    a.appearance.fontSize = 99;
    expect(b.appearance.fontSize).toBe(14);
  });
});

describe("normalizeSettings", () => {
  it("缺失 / 损坏字段回退默认值，字号钳制到范围内", () => {
    const defaults = defaultSettings();
    const normalized = normalizeSettings({
      appearance: { theme: "neon", language: "fr", fontSize: 999, codeFontSize: 1 },
      backend: { piPath: 42, sessionDir: null, cwd: " /w ", terminal: " kitty -1 " },
      interaction: { sendKey: "space", escStops: "yes", streamingSendMode: "bad" },
    });
    expect(normalized.appearance).toEqual({
      ...defaults.appearance,
      fontSize: 18,
      codeFontSize: 11,
    });
    expect(normalized.backend).toEqual({
      piPath: "",
      sessionDir: "",
      cwd: "/w",
      terminal: "kitty -1",
      lastWorkspace: "",
    });
    expect(normalized.interaction).toEqual(defaults.interaction);
  });

  it("接收合法的外观与交互值", () => {
    const normalized = normalizeSettings({
      appearance: { theme: "dark", language: "en-US", fontSize: 16, codeFontSize: 14 },
      interaction: {
        sendKey: "ctrlEnter",
        escStops: false,
        streamingSendMode: "followUp",
        toolsExpanded: true,
        thinkingExpanded: true,
      },
    });
    expect(normalized.appearance).toMatchObject({
      theme: "dark",
      language: "en-US",
      fontSize: 16,
      codeFontSize: 14,
    });
    expect(normalized.interaction).toEqual({
      sendKey: "ctrlEnter",
      escStops: false,
      streamingSendMode: "followUp",
      toolsExpanded: true,
      thinkingExpanded: true,
    });
  });

  it("默认模型只接受非空 provider + id，其余回退 null", () => {
    expect(normalizeSettings({ model: { defaultModel: { provider: "x", id: "m" } } }).model.defaultModel).toEqual({ provider: "x", id: "m" });
    expect(normalizeSettings({ model: { defaultModel: { provider: "", id: "m" } } }).model.defaultModel).toBeNull();
    expect(normalizeSettings({ model: { defaultModel: "gpt" } }).model.defaultModel).toBeNull();
  });
});

describe("mergePatch", () => {
  it("按分类浅合并，未提及的分类保留；remote 数组整体替换", () => {
    const base = defaultSettings();
    const patch: AppSettingsPatch = {
      appearance: { theme: "dark" },
      model: { defaultThinkingLevel: "high" },
    };
    const next = mergePatch(base, patch);
    expect(next.appearance.theme).toBe("dark");
    expect(next.appearance.fontSize).toBe(base.appearance.fontSize);
    expect(next.model.defaultThinkingLevel).toBe("high");
    expect(next.backend).toEqual(base.backend);
  });

  it("合并结果会重新归一化（非法补丁值被纠正）", () => {
    const next = mergePatch(defaultSettings(), { appearance: { fontSize: 100 } });
    expect(next.appearance.fontSize).toBe(18);
  });
});

describe("resolveBackend", () => {
  it("环境变量优先于配置（PI_GUI_PI_PATH / PI_GUI_SESSION_DIR）", () => {
    const previousPi = process.env.PI_GUI_PI_PATH;
    const previousDir = process.env.PI_GUI_SESSION_DIR;
    process.env.PI_GUI_PI_PATH = "/env/pi";
    process.env.PI_GUI_SESSION_DIR = "/env/sessions";
    try {
      const settings = defaultSettings();
      settings.backend.piPath = "/cfg/pi";
      settings.backend.sessionDir = "/cfg/sessions";
      expect(resolveBackend(settings)).toMatchObject({
        piPath: "/env/pi",
        sessionDir: "/env/sessions",
      });
    } finally {
      if (previousPi === undefined) delete process.env.PI_GUI_PI_PATH;
      else process.env.PI_GUI_PI_PATH = previousPi;
      if (previousDir === undefined) delete process.env.PI_GUI_SESSION_DIR;
      else process.env.PI_GUI_SESSION_DIR = previousDir;
    }
  });
});
