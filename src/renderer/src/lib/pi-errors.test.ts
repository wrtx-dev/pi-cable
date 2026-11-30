import { describe, expect, it } from "vitest";
import { isAlreadyProcessing } from "@renderer/lib/pi-errors";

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
