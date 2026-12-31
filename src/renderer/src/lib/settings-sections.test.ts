/** 设置页分类定义（AGENTS.md §7.6、§18）。 */

import { describe, expect, it } from "vitest";
import { translate } from "@shared/i18n";
import { SETTINGS_SECTIONS } from "./settings-sections";

describe("settings-sections", () => {
  it("包含关于页且排在导航最后", () => {
    const last = SETTINGS_SECTIONS[SETTINGS_SECTIONS.length - 1];
    expect(last?.key).toBe("about");
    expect(last?.labelKey).toBe("settings.nav.about");
  });

  it("分类键不重复，所有标签在中英文下都有文案", () => {
    const keys = SETTINGS_SECTIONS.map((section) => section.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const section of SETTINGS_SECTIONS) {
      expect(translate("zh-CN", section.labelKey).length).toBeGreaterThan(0);
      expect(translate("en-US", section.labelKey).length).toBeGreaterThan(0);
    }
  });
});
