import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  expandFileMentions,
  invalidateWorkspaceFiles,
  listWorkspaceFiles,
  listWorkspaceFilesCached,
} from "./file-mentions";

const root = mkdtempSync(join(process.cwd(), "node_modules/.vitest-mention-"));
mkdirSync(join(root, "src"), { recursive: true });
mkdirSync(join(root, "node_modules/pkg"), { recursive: true });
writeFileSync(join(root, "src/a.ts"), "export const a = 1;\n");
writeFileSync(join(root, "README.md"), "# hi\n");
writeFileSync(join(root, "node_modules/pkg/index.js"), "nope");
writeFileSync(join(root, "logo.png"), "binary");
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("listWorkspaceFiles", () => {
  it("返回相对路径并跳过 node_modules 与二进制扩展名", async () => {
    const files = await listWorkspaceFiles(root);
    const paths = files.map((f) => f.path);
    expect(paths).toContain("src/a.ts");
    expect(paths).toContain("README.md");
    expect(paths).toContain("src");
    expect(paths.some((p) => p.startsWith("node_modules"))).toBe(false);
    // 二进制扩展名在 shouldSkip 里被过滤，不应出现在补全列表里
    expect(paths).not.toContain("logo.png");
    expect(files.find((f) => f.path === "src")?.isDirectory).toBe(true);
  });
});

describe("listWorkspaceFilesCached", () => {
  it("TTL 内直接复用上一轮结果，作废后重新扫描", async () => {
    const dir = mkdtempSync(join(root, "cached-"));
    writeFileSync(join(dir, "one.txt"), "1");
    try {
      const first = await listWorkspaceFilesCached(dir, 60_000);
      expect(first.map((f) => f.path)).toContain("one.txt");

      // 目录变了，但还在 TTL 内：多会话来回切换时不该反复走同一棵树。
      writeFileSync(join(dir, "two.txt"), "2");
      const cached = await listWorkspaceFilesCached(dir, 60_000);
      expect(cached.map((f) => f.path)).not.toContain("two.txt");

      invalidateWorkspaceFiles(dir);
      const rescanned = await listWorkspaceFilesCached(dir, 60_000);
      expect(rescanned.map((f) => f.path)).toContain("two.txt");
    } finally {
      invalidateWorkspaceFiles(dir);
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("force 绕过 TTL 立即看到新文件（@ 面板打开时）", async () => {
    const dir = mkdtempSync(join(root, "force-"));
    writeFileSync(join(dir, "old.txt"), "1");
    try {
      await listWorkspaceFilesCached(dir, 60_000);
      writeFileSync(join(dir, "new.txt"), "2");
      expect(
        (await listWorkspaceFilesCached(dir, 60_000)).map((f) => f.path),
      ).not.toContain("new.txt");
      expect(
        (await listWorkspaceFilesCached(dir, 60_000, true)).map((f) => f.path),
      ).toContain("new.txt");
    } finally {
      invalidateWorkspaceFiles(dir);
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("force 一个 workspace 不影响另一个 workspace 的缓存", async () => {
    const a = mkdtempSync(join(root, "iso-a-"));
    const b = mkdtempSync(join(root, "iso-b-"));
    writeFileSync(join(a, "a.txt"), "a");
    writeFileSync(join(b, "b.txt"), "b");
    try {
      await listWorkspaceFilesCached(a, 60_000);
      const bFirst = await listWorkspaceFilesCached(b, 60_000);
      await listWorkspaceFilesCached(a, 60_000, true);
      const bSecond = await listWorkspaceFilesCached(b, 60_000);
      expect(bSecond).toBe(bFirst);
    } finally {
      invalidateWorkspaceFiles(a);
      invalidateWorkspaceFiles(b);
      rmSync(a, { recursive: true, force: true });
      rmSync(b, { recursive: true, force: true });
    }
  });

  it("TTL 到期后重新扫描", async () => {
    const dir = mkdtempSync(join(root, "ttl-"));
    writeFileSync(join(dir, "a.txt"), "a");
    try {
      await listWorkspaceFilesCached(dir, 0);
      writeFileSync(join(dir, "b.txt"), "b");
      const next = await listWorkspaceFilesCached(dir, 0);
      expect(next.map((f) => f.path)).toContain("b.txt");
    } finally {
      invalidateWorkspaceFiles(dir);
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("同一 workspace 的并发请求只扫描一次", async () => {
    const dir = mkdtempSync(join(root, "inflight-"));
    writeFileSync(join(dir, "x.txt"), "x");
    try {
      const [a, b] = await Promise.all([
        listWorkspaceFilesCached(dir, 60_000),
        listWorkspaceFilesCached(dir, 60_000),
      ]);
      // 并发合并后两次拿到的是同一份结果（同一个数组引用）。
      expect(a).toBe(b);
    } finally {
      invalidateWorkspaceFiles(dir);
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("expandFileMentions", () => {
  it("按 Pi 的格式展开为 <file name>…</file>", async () => {
    const result = await expandFileMentions("看一下 @src/a.ts 的实现", root);
    expect(result.expanded).toBe(1);
    expect(result.text).toContain(`<file name="${join(root, "src/a.ts")}">`);
    expect(result.text).toContain("export const a = 1;");
    expect(result.text.endsWith(" 的实现")).toBe(true);
  });

  it("越界路径保留原文并标记 outside", async () => {
    const result = await expandFileMentions("@../../etc/passwd", root);
    expect(result.expanded).toBe(0);
    expect(result.text).toBe("@../../etc/passwd");
    expect(result.skipped[0].reason).toBe("outside");
  });

  it("绝对路径落在 workspace 内也允许", async () => {
    const result = await expandFileMentions(`@${join(root, "README.md")}`, root);
    expect(result.expanded).toBe(1);
  });

  it("不存在的文件保留原文", async () => {
    const result = await expandFileMentions("看看 @nope/missing.ts", root);
    expect(result.expanded).toBe(0);
    expect(result.skipped[0]).toMatchObject({ reason: "missing" });
    expect(result.text).toBe("看看 @nope/missing.ts");
  });

  it("没有 workspace 或没有 @ 时原样返回", async () => {
    expect((await expandFileMentions("@a.ts", undefined)).text).toBe("@a.ts");
    expect((await expandFileMentions("no mention", root)).text).toBe("no mention");
  });

  it("邮箱里不带空白前缀的 @ 不被当成引用", async () => {
    const result = await expandFileMentions("联系 someone@example.com", root);
    expect(result.expanded).toBe(0);
    expect(result.text).toBe("联系 someone@example.com");
  });
});
