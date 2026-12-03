import { describe, expect, it } from "vitest";
import {
  MIN_PASSWORD_LENGTH,
  hashPassword,
  validatePasswordStrength,
  verifyPassword,
} from "@/lib/auth/password";

describe("password rule", () => {
  it("asks for three characters and nothing else", () => {
    expect(MIN_PASSWORD_LENGTH).toBe(3);
    expect(validatePasswordStrength("abc")).toBeNull();
    expect(validatePasswordStrength("123")).toBeNull();
    expect(validatePasswordStrength("   ")).toBeNull();
  });

  it("refuses a password shorter than three characters", () => {
    expect(validatePasswordStrength("ab")).toBe(
      "Password must be at least 3 characters.",
    );
    expect(validatePasswordStrength("")).toBe(
      "Password must be at least 3 characters.",
    );
  });

  it("saves and checks a three character password", async () => {
    const stored = await hashPassword("abc");
    expect(await verifyPassword("abc", stored)).toBe(true);
    expect(await verifyPassword("abd", stored)).toBe(false);
    await expect(hashPassword("ab")).rejects.toThrow(/at least 3 characters/);
  });
});
