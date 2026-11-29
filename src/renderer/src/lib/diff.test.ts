import { describe, expect, it } from "vitest";
import { extractDiffTarget, parseUnifiedPatch } from "./diff";

const patch = [
  "--- a/demo.txt",
  "+++ b/demo.txt",
  "@@ -1,2 +1,3 @@",
  " same",
  "-old",
  "+new",
  "+added",
].join("\n");

describe("parseUnifiedPatch", () => {
  it("统计增删并给出行号", () => {
    const parsed = parseUnifiedPatch(patch);
    expect(parsed.additions).toBe(2);
    expect(parsed.deletions).toBe(1);
    expect(parsed.hunks).toHaveLength(1);
    const [ctx, del, ...adds] = parsed.hunks[0].lines;
    expect(ctx).toMatchObject({ kind: "context", oldLine: 1, newLine: 1 });
    expect(del).toMatchObject({ kind: "del", oldLine: 2 });
    expect(adds[0]).toMatchObject({ kind: "add", newLine: 2 });
    expect(adds[1]).toMatchObject({ kind: "add", newLine: 3 });
  });

  it("hunk 内以 +++ / index 开头的内容行不被当成文件头", () => {
    const tricky = [
      "--- a/notes.md",
      "+++ b/notes.md",
      "@@ -1,1 +1,3 @@",
      " keep",
      "+++ b/looks-like-header",
      "+index 1234567..89abcde",
    ].join("\n");
    const parsed = parseUnifiedPatch(tricky);
    expect(parsed.fileHeaders).toEqual(["--- a/notes.md", "+++ b/notes.md"]);
    expect(parsed.additions).toBe(2);
    expect(parsed.hunks[0].lines.map((line) => line.text)).toContain("++ b/looks-like-header");
    expect(parsed.hunks[0].lines.map((line) => line.text)).toContain("index 1234567..89abcde");
  });

  it("空 patch 返回空结构", () => {
    expect(parseUnifiedPatch("")).toEqual({ fileHeaders: [], hunks: [], additions: 0, deletions: 0 });
  });
});

describe("extractDiffTarget", () => {
  it("取 +++ 路径并识别新建文件", () => {
    expect(extractDiffTarget(["+ + +", "+++ b/src/a.ts"].slice(1))).toEqual({
      path: "src/a.ts",
      created: false,
    });
    expect(extractDiffTarget(["--- /dev/null", "+++ b/new.md"]).created).toBe(true);
  });
});
