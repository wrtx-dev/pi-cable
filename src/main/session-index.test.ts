/**
 * 会话索引的单元测试（AGENTS.md §9.1）。
 *
 * 只覆盖两条会影响界面分组的路径：
 * - 会话 cwd 必须归一成物理路径（软链路径 `/tmp/x` 与 `/private/tmp/x` 不能分成两组）；
 * - 平铺在会话根目录下的 `.jsonl`（自定义 `--session-dir` 的布局）也要被扫到。
 */

import { appendFile, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CWD_CACHE_TTL_MS, SessionIndex } from "./session-index";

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

  it("软链 cwd 改向 + 缓存过期后重新 realpath，不返回旧目标", async () => {
    const targetA = join(root, "target-a");
    const targetB = join(root, "target-b");
    const link = join(root, "link-target");
    await mkdir(targetA, { recursive: true });
    await mkdir(targetB, { recursive: true });
    await symlink(targetA, link);
    await writeSession(join("bucket", "retarget.jsonl"), link);

    const index = new SessionIndex(root);
    const first = await index.list();
    expect(first[0]?.cwd).toBe(await realpath(targetA));

    await rm(link);
    await symlink(targetB, link);
    const now = Date.now();
    const spy = vi.spyOn(Date, "now").mockReturnValue(now + CWD_CACHE_TTL_MS + 1);
    try {
      const second = await index.list();
      expect(second[0]?.cwd).toBe(await realpath(targetB));
    } finally {
      spy.mockRestore();
    }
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

  it("并发 list 共享同一轮扫描（同一个 Promise 结果）", async () => {
    const project = join(root, "concurrent");
    await mkdir(project, { recursive: true });
    await writeSession(join("bucket", "one.jsonl"), project);
    const index = new SessionIndex(root);
    const [a, b] = await Promise.all([index.list(), index.list()]);
    expect(a).toBe(b);
    // 扫描结束后可以重新发起下一轮（不是永久缓存）。
    const next = await index.list();
    expect(next).not.toBe(a);
  });

  it("watcher 标脏后只重读变化文件，未标脏条目复用缓存", async () => {
    const project = join(root, "incremental");
    await mkdir(project, { recursive: true });
    const fileA = await writeSession(join("bucket", "a.jsonl"), project);
    const fileB = await writeSession(join("bucket", "b.jsonl"), project);

    const index = new SessionIndex(root);
    index.setWatched(true);
    const first = await index.list();
    expect(first).toHaveLength(2);

    // 直接向文件追加 session_info：目录 mtime 不变，只有 watcher 的脏路径能让缓存失效。
    const { appendFile } = await import("node:fs/promises");
    const info = { type: "session_info", id: "i1", parentId: null, timestamp: "t", name: "改过的名字" };
    await appendFile(fileA, `${JSON.stringify(info)}\n`, "utf8");
    // 未标脏的文件在 watcher 模式下直接复用缓存（不做无谓 stat/解析）。
    await appendFile(
      fileB,
      `${JSON.stringify({ ...info, name: "未标脏不更新" })}\n`,
      "utf8",
    );
    index.markFileChanged(fileA);
    const second = await index.list();
    const updated = second.find((item) => item.path === fileA);
    expect(updated?.name).toBe("改过的名字");
    expect(second.find((item) => item.path === fileB)?.name).toBeUndefined();
    index.markFileChanged(fileB);
    const third = await index.list();
    expect(third.find((item) => item.path === fileB)?.name).toBe("未标脏不更新");
  });

  it("session_info 空名会清除之前的显示名", async () => {
    const project = join(root, "empty-name");
    await mkdir(project, { recursive: true });
    const file = await writeSession(join("bucket", "name.jsonl"), project);
    await appendFile(
      file,
      `${JSON.stringify({ type: "session_info", id: "n1", parentId: null, timestamp: "n1", name: "旧名" })}\n`,
      "utf8",
    );
    const index = new SessionIndex(root);
    expect((await index.list()).find((item) => item.path === file)?.name).toBe("旧名");

    await appendFile(
      file,
      `${JSON.stringify({ type: "session_info", id: "n2", parentId: null, timestamp: "n2", name: "   " })}\n`,
      "utf8",
    );
    index.markFileChanged(file);
    const cleared = await index.list();
    expect(cleared.find((item) => item.path === file)?.name).toBeUndefined();
  });

  it("markFileChanged 接受相对 rootDir 的 watcher 路径", async () => {
    const project = join(root, "relative-dirty");
    await mkdir(project, { recursive: true });
    const file = await writeSession(join("bucket", "rel.jsonl"), project);
    const index = new SessionIndex(root);
    index.setWatched(true);
    await index.list();
    await appendFile(
      file,
      `${JSON.stringify({ type: "session_info", id: "r2", parentId: null, timestamp: "r2", name: "相对路径" })}\n`,
      "utf8",
    );
    index.markFileChanged(join("bucket", "rel.jsonl"));
    const list = await index.list();
    expect(list.find((item) => item.path === file)?.name).toBe("相对路径");
  });

  it("扫描期间新到的 watcher 标记不会被本轮 readSummary 清理掉", async () => {
    const project = join(root, "race-dirty");
    await mkdir(project, { recursive: true });
    const file = await writeSession(join("bucket", "a.jsonl"), project);
    const index = new SessionIndex(root);
    index.setWatched(true);
    await index.list();

    const appendName = (name: string): Promise<void> =>
      appendFile(
        file,
        `${JSON.stringify({ type: "session_info", id: name, parentId: null, timestamp: name, name })}\n`,
        "utf8",
      );

    await appendName("second");
    index.markFileChanged(file);

    type Internals = {
      streamParse: (handle: unknown, size: number) => Promise<unknown>;
    };
    const internals = index as unknown as Internals;
    const originalParse = internals.streamParse.bind(index);
    let hooked = false;
    internals.streamParse = async (handle, size) => {
      const parsed = await originalParse(handle, size);
      if (!hooked) {
        hooked = true;
        // 文件已读完但本轮扫描尚未收尾：模拟 watcher 此刻又标记了同一文件。
        await appendName("third");
        index.markFileChanged(file);
      }
      return parsed;
    };

    const second = await index.list();
    expect(second.find((item) => item.path === file)?.name).toBe("second");
    const third = await index.list();
    expect(third.find((item) => item.path === file)?.name).toBe("third");
  });

  it("扫描期间 markAllChanged 不会被本轮收尾清除", async () => {
    const project = join(root, "race-full");
    await mkdir(project, { recursive: true });
    const file = await writeSession(join("bucket", "a.jsonl"), project);
    const index = new SessionIndex(root);
    index.setWatched(true);
    await index.list();

    const appendName = (name: string): Promise<void> =>
      appendFile(
        file,
        `${JSON.stringify({ type: "session_info", id: name, parentId: null, timestamp: name, name })}\n`,
        "utf8",
      );

    await appendName("second");
    index.markFileChanged(file);

    type Internals = {
      streamParse: (handle: unknown, size: number) => Promise<unknown>;
    };
    const internals = index as unknown as Internals;
    const originalParse = internals.streamParse.bind(index);
    let hooked = false;
    internals.streamParse = async (handle, size) => {
      const parsed = await originalParse(handle, size);
      if (!hooked) {
        hooked = true;
        // 读完后文件又变（不标单文件脏），watcher 只给了无文件名的全量重扫信号。
        await appendName("third");
        index.markAllChanged();
      }
      return parsed;
    };

    const second = await index.list();
    expect(second.find((item) => item.path === file)?.name).toBe("second");
    const third = await index.list();
    expect(third.find((item) => item.path === file)?.name).toBe("third");
  });
});
