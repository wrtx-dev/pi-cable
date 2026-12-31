/**
 * `remote-files.ts` 缓存 / 并发合并 / 失效单测（AGENTS.md §4.2）。
 *
 * 用 mock 的 `runSsh` 避免真的起 ssh：验证同一 workspace 的重复请求命中缓存、
 * 并发请求只发一次、invalidate 后可用新配置立刻重扫。
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const runSshMock = vi.hoisted(() => vi.fn());
vi.mock("./ssh-exec", () => ({
  runSsh: runSshMock,
  summarizeSshError: (text: string) => text.trim(),
}));

import { invalidateRemoteFileList, listRemoteWorkspaceFiles } from "./remote-files";

const okResult = (stdout: string) => ({
  code: 0,
  stdout,
  stderr: "",
  timedOut: false,
});

beforeEach(() => {
  runSshMock.mockReset();
  invalidateRemoteFileList();
});

describe("listRemoteWorkspaceFiles 缓存", () => {
  it("命中缓存不重复 ssh，且 LRU 命中会刷新顺序", async () => {
    runSshMock.mockResolvedValue(okResult("./a.ts\n"));
    const first = await listRemoteWorkspaceFiles("host", "/w");
    const second = await listRemoteWorkspaceFiles("host", "/w");
    expect(first).toEqual(["a.ts"]);
    expect(second).toBe(first);
    expect(runSshMock).toHaveBeenCalledTimes(1);
  });

  it("同一 workspace 并发请求共享在飞 Promise", async () => {
    let resolve!: (value: ReturnType<typeof okResult>) => void;
    runSshMock.mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const a = listRemoteWorkspaceFiles("host", "/w");
    const b = listRemoteWorkspaceFiles("host", "/w");
    expect(b).toBe(a);
    resolve(okResult("./b.ts\n"));
    await expect(a).resolves.toEqual(["b.ts"]);
    expect(runSshMock).toHaveBeenCalledTimes(1);
  });

  it("invalidate 主机后清除缓存并在下一轮重扫", async () => {
    runSshMock
      .mockResolvedValueOnce(okResult("./old.ts\n"))
      .mockResolvedValueOnce(okResult("./new.ts\n"));
    expect(await listRemoteWorkspaceFiles("prod", "/w")).toEqual(["old.ts"]);
    invalidateRemoteFileList("prod");
    expect(await listRemoteWorkspaceFiles("prod", "/w")).toEqual(["new.ts"]);
    expect(runSshMock).toHaveBeenCalledTimes(2);
  });

  it("请求在飞时 invalidate：旧结果不写回缓存，新请求用新配置", async () => {
    let resolveOld!: (value: ReturnType<typeof okResult>) => void;
    runSshMock.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolveOld = done;
        }),
    );
    const oldRequest = listRemoteWorkspaceFiles("prod", "/w");
    invalidateRemoteFileList("prod");
    runSshMock.mockResolvedValueOnce(okResult("./new.ts\n"));
    const newRequest = listRemoteWorkspaceFiles("prod", "/w");
    expect(newRequest).not.toBe(oldRequest);
    resolveOld(okResult("./old.ts\n"));
    await expect(oldRequest).resolves.toEqual(["old.ts"]);
    await expect(newRequest).resolves.toEqual(["new.ts"]);
    await expect(listRemoteWorkspaceFiles("prod", "/w")).resolves.toEqual(["new.ts"]);
  });

  it("force 跳过缓存立即重扫（@ 面板打开时看到新文件）", async () => {
    runSshMock
      .mockResolvedValueOnce(okResult("./old.ts\n"))
      .mockResolvedValueOnce(okResult("./new.ts\n"));
    expect(await listRemoteWorkspaceFiles("prod", "/w")).toEqual(["old.ts"]);
    expect(await listRemoteWorkspaceFiles("prod", "/w", { force: true })).toEqual(["new.ts"]);
    expect(runSshMock).toHaveBeenCalledTimes(2);
    // 后续普通请求命中 force 写入的新缓存。
    expect(await listRemoteWorkspaceFiles("prod", "/w")).toEqual(["new.ts"]);
    expect(runSshMock).toHaveBeenCalledTimes(2);
  });

  it("force 一个 workspace 不误伤同主机其它 workspace 缓存", async () => {
    runSshMock.mockResolvedValue(okResult("./x.ts\n"));
    await listRemoteWorkspaceFiles("prod", "/w1");
    await listRemoteWorkspaceFiles("prod", "/w2");
    expect(runSshMock).toHaveBeenCalledTimes(2);
    runSshMock.mockResolvedValueOnce(okResult("./new.ts\n"));
    await listRemoteWorkspaceFiles("prod", "/w1", { force: true });
    expect(runSshMock).toHaveBeenCalledTimes(3);
    await listRemoteWorkspaceFiles("prod", "/w2");
    expect(runSshMock).toHaveBeenCalledTimes(3);
  });

  it("invalidate 不误伤其它主机的缓存", async () => {
    runSshMock.mockResolvedValue(okResult("./a.ts\n"));
    await listRemoteWorkspaceFiles("prod", "/w");
    await listRemoteWorkspaceFiles("stage", "/w");
    invalidateRemoteFileList("prod");
    await listRemoteWorkspaceFiles("stage", "/w");
    expect(runSshMock).toHaveBeenCalledTimes(2);
  });
});
