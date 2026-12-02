import { describe, expect, it } from "vitest";
import { isAlreadyProcessing, readableIpcError } from "@renderer/lib/pi-errors";

describe("isAlreadyProcessing", () => {
  it("命中 Pi 的原始文案", () => {
    expect(
      isAlreadyProcessing(
        "Agent is already processing. Specify streamingBehavior ('steer' or 'followUp') to queue the message.",
      ),
    ).toBe(true);
  });

  it("大小写不敏感", () => {
    expect(isAlreadyProcessing("AGENT IS ALREADY PROCESSING")).toBe(true);
  });

  it("其它错误不误判", () => {
    expect(isAlreadyProcessing("No model selected")).toBe(false);
    expect(isAlreadyProcessing("")).toBe(false);
  });
});

describe("readableIpcError", () => {
  it("剥掉 Electron IPC 包装前缀", () => {
    const error = new Error(
      "Error invoking remote method 'pi-settings:runtime-get': Error: 会话进程已结束，请重新打开该会话",
    );
    expect(readableIpcError(error)).toBe("会话进程已结束，请重新打开该会话");
  });

  it("没有前缀时原样返回（含非 Error 值）", () => {
    expect(readableIpcError(new Error("EACCES: permission denied"))).toBe("EACCES: permission denied");
    expect(readableIpcError("boom")).toBe("boom");
  });

  it("前缀后没有正文时保留原串（不返回空）", () => {
    const error = new Error("Error invoking remote method 'x': ");
    expect(readableIpcError(error)).not.toBe("");
  });
});
