import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { isNotAWorkspace, resolveInitialWorkspace } from "./workspace";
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

describe("isNotAWorkspace", () => {
  it.skipIf(process.platform !== "win32")(
    "Windows 系统目录 / 大小写不同的家目录不算 workspace",
    () => {
      const windir = process.env.windir ?? process.env.WINDIR ?? "C:\\Windows";
      expect(isNotAWorkspace(join(windir, "System32"))).toBe(true);
      // %windir% 通常是全大写，进程 cwd 可能是首字母大写：大小写不敏感比较。
      expect(isNotAWorkspace(join(windir, "System32").toLowerCase())).toBe(true);
      expect(isNotAWorkspace(homedir().toLowerCase())).toBe(true);
    },
  );
});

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

  it("进程 cwd 落在 /tmp 时返回 none（欢迎页）", () => {
    // 用真实 tmpdir 验证「不像工作目录」的判定（ESM 下不能用 require）。
    expect(resolveInitialWorkspace(settingsWith({}), tmpdir()).source).toBe("none");
  });
});

describe("prepareWorkspace 的配置目录守卫（§0.1 第 3 条）", () => {
  /**
   * 造一个「Pi 的配置目录」并返回它的路径。
   *
   * 用独立临时目录而不是真实 `~/.pi/agent`：守卫只看 env 指向的目录。
   *
   * @returns agent 目录绝对路径。
   */
  async function makeAgentDir(): Promise<string> {
    const { mkdtemp } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    return mkdtemp(join(tmpdir(), "pi-cable-agent-"));
  }

  it("拒绝把 workspace 指进 Pi 的配置目录，且不会创建目录", async () => {
    const { prepareWorkspace } = await import("./workspace");
    const agent = await makeAgentDir();
    process.env.PI_GUI_AGENT_DIR = agent;
    try {
      const target = join(agent, "new-project");
      const result = await prepareWorkspace(target);
      expect(result.ok).toBe(false);
      const { existsSync } = await import("node:fs");
      expect(existsSync(target)).toBe(false);
    } finally {
      delete process.env.PI_GUI_AGENT_DIR;
      const { rm } = await import("node:fs/promises");
      await rm(agent, { recursive: true, force: true });
    }
  });

  it("符号链接指回配置目录时同样拒绝", async () => {
    const { prepareWorkspace } = await import("./workspace");
    const agent = await makeAgentDir();
    const { mkdtemp } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const linkRoot = await mkdtemp(join(tmpdir(), "pi-cable-link-"));
    process.env.PI_GUI_AGENT_DIR = agent;
    try {
      const { symlink } = await import("node:fs/promises");
      const link = join(linkRoot, "to-agent");
      await symlink(agent, link);
      const result = await prepareWorkspace(join(link, "proj"));
      expect(result.ok).toBe(false);
    } finally {
      delete process.env.PI_GUI_AGENT_DIR;
      const { rm } = await import("node:fs/promises");
      await rm(agent, { recursive: true, force: true });
      await rm(linkRoot, { recursive: true, force: true });
    }
  });

  it("正常路径可用", async () => {
    const { prepareWorkspace } = await import("./workspace");
    const agent = await makeAgentDir();
    process.env.PI_GUI_AGENT_DIR = agent;
    try {
      const target = join(workdir, "ok-project");
      await expect(prepareWorkspace(target)).resolves.toEqual({ ok: true, path: target });
    } finally {
      delete process.env.PI_GUI_AGENT_DIR;
      const { rm } = await import("node:fs/promises");
      await rm(agent, { recursive: true, force: true });
    }
  });
});

describe("prepareWorkspace 支持 ~/ 前缀", () => {
  it("展开 ~/ 家目录后再校验", async () => {
    const { prepareWorkspace } = await import("./workspace");
    const { homedir } = await import("node:os");
    const name = `pi-cable-home-probe-${Date.now()}`;
    const expected = join(homedir(), name);
    try {
      const result = await prepareWorkspace(`~/${name}`);
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.path).toBe(expected);
    } finally {
      // 断言失败也要清理，避免在家目录留下测试目录。
      const { rm } = await import("node:fs/promises");
      await rm(expected, { recursive: true, force: true });
    }
  });
});

describe("prepareWorkspace 的 create 选项与 realpath", () => {
  it("create:false 时目录缺失直接报错，且不会创建", async () => {
    const { prepareWorkspace } = await import("./workspace");
    const target = join(workdir, `missing-${Date.now()}`);
    const result = await prepareWorkspace(target, { create: false });
    expect(result.ok).toBe(false);
    const { existsSync } = await import("node:fs");
    expect(existsSync(target)).toBe(false);
  });

  it("返回的是 realpath（符号链接被解析到物理路径）", async () => {
    const { prepareWorkspace } = await import("./workspace");
    const { mkdir, mkdtemp, realpath, rm, symlink } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const parent = await mkdtemp(join(tmpdir(), "pi-cable-real-"));
    try {
      const real = join(parent, "real");
      const link = join(parent, "link");
      await mkdir(real, { recursive: true });
      await symlink(real, link);
      const result = await prepareWorkspace(link, { create: false });
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.path).toBe(await realpath(real));
    } finally {
      await rm(parent, { recursive: true, force: true });
    }
  });
});
