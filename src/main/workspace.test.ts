import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { resolveInitialWorkspace } from "./workspace";
import { defaultSettings } from "./config-store";

/**
 * 临时根目录**不能放在系统 tmp 下**：`isNotAWorkspace()` 会把 /tmp 及其子目录
 * 判成「不像工作目录」，那样测的就不是这里想验证的分支了。
 * 放在进程 cwd（仓库根）下，用点号前缀并收敛到 node_modules 里避免污染。
 */
const root = mkdtempSync(join(process.cwd(), "node_modules/.vitest-ws-"));
const workdir = join(root, "project");
mkdirSync(workdir, { recursive: true });

afterAll(() => rmSync(root, { recursive: true, force: true }));

/** 造一份配置副本。 */
const settingsWith = (patch: { cwd?: string; lastWorkspace?: string }) => {
  const settings = defaultSettings();
  settings.backend.cwd = patch.cwd ?? "";
  settings.backend.lastWorkspace = patch.lastWorkspace ?? "";
  return settings;
};

describe("resolveInitialWorkspace", () => {
  it("config.cwd 优先，且不校验存在性（由 start() 报错）", () => {
    const missing = join(workdir, "nope");
    expect(resolveInitialWorkspace(settingsWith({ cwd: missing }), workdir)).toEqual({
      path: missing,
      source: "config",
    });
  });

  it("lastWorkspace 存在时采用", () => {
    const dir = join(workdir, "proj");
    mkdirSync(dir, { recursive: true });
    expect(resolveInitialWorkspace(settingsWith({ lastWorkspace: dir }), workdir)).toEqual({
      path: dir,
      source: "last",
    });
  });

  it("lastWorkspace 失效时跳过并回退进程 cwd", () => {
    const missing = join(workdir, "deleted");
    expect(resolveInitialWorkspace(settingsWith({ lastWorkspace: missing }), workdir)).toEqual({
      path: workdir,
      source: "process",
    });
  });

  it("lastWorkspace 指向文件（非目录）时也跳过", () => {
    const file = join(workdir, "file.txt");
    writeFileSync(file, "x");
    expect(resolveInitialWorkspace(settingsWith({ lastWorkspace: file }), workdir).source).toBe(
      "process",
    );
  });

  it("进程 cwd 落在 /tmp 时返回 none（引导页）", () => {
    const tmpLike = join(workdir, "sub");
    mkdirSync(tmpLike, { recursive: true });
    // 用真实 tmpdir 验证「不像工作目录」的判定。
    const { tmpdir } = require("node:os") as typeof import("node:os");
    expect(resolveInitialWorkspace(settingsWith({}), tmpdir()).source).toBe("none");
  });
});
