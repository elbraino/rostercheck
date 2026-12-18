import { describe, expect, it } from "vitest";
import { isNoCredit } from "@/lib/ai";

describe("isNoCredit", () => {
  it("spots the provider's out-of-credit answers", () => {
    expect(isNoCredit(400, "Insufficient balance: this request needs a reservation of $0.0091")).toBe(true);
    expect(isNoCredit(402, "")).toBe(true);
  });
  it("leaves other errors alone", () => {
    expect(isNoCredit(500, "Internal error")).toBe(false);
    expect(isNoCredit(429, "Rate limit exceeded")).toBe(false);
  });
});
