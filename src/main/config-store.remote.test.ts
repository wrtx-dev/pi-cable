/**
 * 远程主机配置的校验（AGENTS.md §4.2、§9.2）。
 *
 * 只测纯函数：`remote.hosts` 是用户勾选的结果，写坏一个字段就会让侧栏
 * 去连接不存在的主机，所以读取时必须容错（丢弃非字符串、去空、去重）。
 */

import { describe, expect, it } from "vitest";
import { defaultSettings, mergePatch, normalizeSettings } from "./config-store";

describe("remote.hosts", () => {
  it("默认不导入任何主机", () => {
    expect(defaultSettings().remote.hosts).toEqual([]);
  });

  it("读取时去空白、去空串、去重，并丢弃非字符串", () => {
    const settings = normalizeSettings({
      remote: { hosts: [" thinkpad ", "", "thinkpad", 42, null, "ser"] },
    });
    expect(settings.remote.hosts).toEqual(["thinkpad", "ser"]);
  });

  it("配置损坏（不是数组）时退回默认空列表", () => {
    expect(normalizeSettings({ remote: { hosts: "thinkpad" } }).remote.hosts).toEqual([]);
    expect(normalizeSettings({ remote: null }).remote.hosts).toEqual([]);
  });

  it("补丁整体替换而不是追加重叠项", () => {
    const current = mergePatch(defaultSettings(), { remote: { hosts: ["a", "b"] } });
    const next = mergePatch(current, { remote: { hosts: ["b"] } });
    expect(next.remote.hosts).toEqual(["b"]);
  });
});


describe("remote.customHosts", () => {
  it("默认没有自定义主机；补丁改 hosts 时保留已有 customHosts", () => {
    expect(defaultSettings().remote.customHosts).toEqual([]);
    const withCustom = mergePatch(defaultSettings(), {
      remote: { customHosts: [{ name: "prod", hostname: "10.0.0.5", port: 2222 }] },
    });
    const next = mergePatch(withCustom, { remote: { hosts: ["thinkpad"] } });
    expect(next.remote.customHosts).toEqual([
      { name: "prod", hostname: "10.0.0.5", port: 2222 },
    ]);
  });

  it("归一化时丢弃非法条目、重复名称，以及与 ssh 别名冲突的自定义主机", () => {
    const settings = normalizeSettings({
      remote: {
        hosts: ["thinkpad"],
        customHosts: [
          { name: "prod", hostname: "10.0.0.5", port: 22, username: "deploy" },
          { name: "prod", hostname: "10.0.0.6" },
          { name: "thinkpad", hostname: "10.0.0.7" },
          { name: "-bad", hostname: "h" },
          { name: "nocwd" },
          "garbage",
        ],
      },
    });
    expect(settings.remote.customHosts).toEqual([
      { name: "prod", hostname: "10.0.0.5", port: 22, username: "deploy" },
    ]);
  });

  it("customHosts 不是数组时退回空列表", () => {
    expect(normalizeSettings({ remote: { customHosts: "x" } }).remote.customHosts).toEqual([]);
  });
});
