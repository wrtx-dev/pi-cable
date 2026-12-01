import { describe, expect, it } from "vitest";
import { buildApplicationMenuTemplate } from "./menu";

describe("buildApplicationMenuTemplate", () => {
  it("macOS：应用菜单里带「关于」与「退出」", () => {
    const template = buildApplicationMenuTemplate("darwin", "Pi Cable");
    expect(template).not.toBeNull();

    const appMenu = template?.[0];
    expect(appMenu?.label).toBe("Pi Cable");
    const roles = (appMenu?.submenu as Array<{ role?: string }>).map((item) => item.role);
    expect(roles).toContain("about");
    expect(roles).toContain("quit");
    expect(roles).toContain("hide");
  });

  it("macOS：附带编辑与窗口菜单（复制/粘贴、最小化）", () => {
    const template = buildApplicationMenuTemplate("darwin", "Pi Cable");
    const roles = (template ?? []).map((item) => item.role);
    expect(roles).toContain("editMenu");
    expect(roles).toContain("windowMenu");
  });

  it("Windows / Linux：不装菜单（返回 null）", () => {
    expect(buildApplicationMenuTemplate("win32", "Pi Cable")).toBeNull();
    expect(buildApplicationMenuTemplate("linux", "Pi Cable")).toBeNull();
  });
});
