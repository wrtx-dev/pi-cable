/**
 * 会话索引的单元测试（AGENTS.md §9.1）。
 *
 * 只覆盖两条会影响界面分组的路径：
 * - 会话 cwd 必须归一成物理路径（软链路径 `/tmp/x` 与 `/private/tmp/x` 不能分成两组）；
 * - 平铺在会话根目录下的 `.jsonl`（自定义 `--session-dir` 的布局）也要被扫到。
 */

import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SessionIndex } from "./session-index";

let root = "";

/** 写一个最小可解析的会话文件。 */
async function writeSession(relativePath: string, cwd: string): Promise<string> {
  const filePath = join(root, relativePath);
  await mkdir(join(filePath, ".."), { recursive: true });
  const header = { type: "session", version: 3, id: "s1", timestamp: "2026-01-01T00:00:00.000Z", cwd };
  const message = {
    type: "message",
    id: "m1",
    parentId: null,
    timestamp: "2026-01-01T00:00:01.000Z",
    message: { role: "user", content: [{ type: "text", text: "你好" }], timestamp: 1 },
  };
  await writeFile(filePath, `${JSON.stringify(header)}\n${JSON.stringify(message)}\n`, "utf8");
  return filePath;
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "pi-cable-index-"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("SessionIndex", () => {
  it("把会话 cwd 归一成物理路径（软链不产生重复分组）", async () => {
    const real = join(root, "real-project");
    const link = join(root, "link-project");
    await mkdir(real, { recursive: true });
    await symlink(real, link);
    await writeSession(join("bucket", "a.jsonl"), link);

    const [summary] = await new SessionIndex(root).list();
    // realpath 会抹平 macOS 上 `/var` → `/private/var` 这类系统级软链。
    expect(summary.cwd).toBe(await realpath(real));
  });

  it("命中缓存后第二次扫描仍返回 realpath（缓存里存的是原始值）", async () => {
    const real = join(root, "real-project");
    const link = join(root, "link-project");
    await mkdir(real, { recursive: true });
    await symlink(real, link);
    await writeSession(join("bucket", "c.jsonl"), link);

    const index = new SessionIndex(root);
    const first = await index.list();
    const second = await index.list();
    expect(first[0].cwd).toBe(await realpath(real));
    expect(second[0].cwd).toBe(await realpath(real));
  });

  it("目录不存在时原样保留 cwd（不让会话从侧边栏消失）", async () => {
    const missing = join(root, "gone-project");
    await writeSession(join("bucket", "b.jsonl"), missing);

    const [summary] = await new SessionIndex(root).list();
    expect(summary.cwd).toBe(missing);
  });

  it("扫得到平铺在根目录下的会话文件", async () => {
    const project = join(root, "flat-project");
    await mkdir(project, { recursive: true });
    const filePath = await writeSession("c.jsonl", project);

    const index = new SessionIndex(root);
    const list = await index.list();
    expect(list.map((item) => item.path)).toContain(filePath);
    expect(await index.cwdForPath(filePath)).toBe(await realpath(project));
  });
});
