import { describe, expect, it } from "vitest";
import {
  buildImageMarker,
  dropImageMarkerLines,
  isImageMarkerLine,
  replaceImageMarkers,
} from "./image-marker";

describe("image marker", () => {
  it("生成与识别标记", () => {
    const marker = buildImageMarker("image/png", 204800);
    expect(marker).toBe("[[image image/png 204800]]");
    expect(isImageMarkerLine(marker)).toBe(true);
    expect(isImageMarkerLine(`  ${marker}  `)).toBe(true);
  });

  it("普通文本不算标记", () => {
    expect(isImageMarkerLine("图片：见下")).toBe(false);
    expect(isImageMarkerLine("[[image png]]")).toBe(false);
    expect(isImageMarkerLine("")).toBe(false);
  });

  it("按语言替换成可读文案", () => {
    const text = `读取完成\n${buildImageMarker("image/jpeg", 4096)}\n共 1 张`;
    const out = replaceImageMarkers(text, (mime, bytes) => `[图片 ${mime} ${bytes}B]`);
    expect(out).toContain("[图片 image/jpeg 3072B]");
    expect(out).not.toContain("[[image");
  });

  it("丢掉占位行用于有缩略图的场景", () => {
    const text = `a\n${buildImageMarker("image/png", 100)}\nb`;
    expect(dropImageMarkerLines(text)).toBe("a\nb");
  });

  it("成对出现时逐行处理", () => {
    const text = [buildImageMarker("image/png", 100), "正文", buildImageMarker("image/png", 200)].join("\n");
    expect(dropImageMarkerLines(text)).toBe("正文");
  });
});
