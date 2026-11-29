import { describe, expect, it } from "vitest";
import { JsonlDecoder, encodeRecord } from "./jsonl";

describe("JsonlDecoder", () => {
  it("按 LF 切分，并剥离 CRLF 的 CR", () => {
    const decoder = new JsonlDecoder();
    expect(decoder.push(Buffer.from('{"a":1}\r\n{"b":2}\n'))).toEqual(['{"a":1}', '{"b":2}']);
  });

  it("跨数据块保留残行", () => {
    const decoder = new JsonlDecoder();
    expect(decoder.push(Buffer.from('{"a"'))).toEqual([]);
    expect(decoder.push(Buffer.from(":1}\n"))).toEqual(['{"a":1}']);
  });

  it("多字节字符被切断时能重组", () => {
    const bytes = Buffer.from('{"t":"你好"}\n', "utf-8");
    const cut = 6; // 落在「你」的字节中间
    const decoder = new JsonlDecoder();
    expect(decoder.push(bytes.subarray(0, cut))).toEqual([]);
    expect(decoder.push(bytes.subarray(cut))).toEqual(['{"t":"你好"}']);
  });

  it("不把 U+2028 当记录边界（只认 LF）", () => {
    const decoder = new JsonlDecoder();
    expect(decoder.push(Buffer.from('{"a":"x\u2028y"}\n'))).toEqual(['{"a":"x\u2028y"}']);
  });

  it("flush 返回未以 LF 结尾的残行", () => {
    const decoder = new JsonlDecoder();
    decoder.push(Buffer.from('{"a":1}'));
    expect(decoder.flush()).toEqual(['{"a":1}']);
  });
});

describe("encodeRecord", () => {
  it("恰好追加一个 LF，且字符串里的换行被转义", () => {
    const line = encodeRecord({ id: "1", message: "a\nb" });
    expect(line.endsWith("\n")).toBe(true);
    expect(line.split("\n")).toHaveLength(2);
    expect(JSON.parse(line)).toEqual({ id: "1", message: "a\nb" });
  });
});
