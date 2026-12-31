/** 图片展示缓存（AGENTS.md §7.9 性能）：按需拼 data URL 与清空。 */

import { describe, expect, it } from "vitest";
import { imageStore } from "./image-store";

describe("image-store", () => {
  it("put 后按 ref 取回 data URL，clear 后失效", () => {
    const ref = imageStore.put("aGVsbG8=", "image/png");
    expect(imageStore.get(ref)).toEqual({
      dataUrl: "data:image/png;base64,aGVsbG8=",
      mimeType: "image/png",
      bytes: 6,
    });
    imageStore.clear();
    expect(imageStore.get(ref)).toBeNull();
  });
});
