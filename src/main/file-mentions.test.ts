import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { expandFileMentions, listWorkspaceFiles } from "./file-mentions";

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
