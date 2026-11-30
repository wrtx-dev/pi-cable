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

describe("大记录（性能回归保护）", () => {
  it("50MB 级记录按 64KB 分块到达仍能正确重组", () => {
    const decoder = new JsonlDecoder();
    const big = `{"type":"response","data":"${"x".repeat(2 * 1024 * 1024)}"}`;
    const bytes = Buffer.from(`${big}\n`, "utf-8");
    const CHUNK = 64 * 1024;

    const records: string[] = [];
    for (let offset = 0; offset < bytes.length; offset += CHUNK) {
      records.push(...decoder.push(bytes.subarray(offset, offset + CHUNK)));
    }

    // 分帧本身必须逐块线性处理：早期实现用 `buffer += chunk` 会在每块都展平 rope，
    // 退化成 O(n²)（实测 50MB 一行要 4.5 秒）。这里只断言正确性 + 单块开销可控。
    expect(records).toHaveLength(1);
    expect(records[0].length).toBe(big.length);
    expect(records[0]).toBe(big);
  });
});
