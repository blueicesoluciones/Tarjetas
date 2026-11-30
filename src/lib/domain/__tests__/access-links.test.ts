import { describe, expect, it } from "vitest";
import { accessLinkExpiry, isAccessLinkUsable, newPasswordSchema } from "../access-links";

describe("enlaces de acceso del staff", () => {
  it("la invitación vence a las 72 h y el restablecimiento a las 24 h", () => {
    const now = new Date("2026-01-01T00:00:00Z");
    expect(accessLinkExpiry("invite", now).toISOString()).toBe("2026-01-04T00:00:00.000Z");
    expect(accessLinkExpiry("reset", now).toISOString()).toBe("2026-01-02T00:00:00.000Z");
  });

  it("no sirve vencido ni usado", () => {
    const now = new Date("2026-01-01T12:00:00Z");
    expect(isAccessLinkUsable({ expires_at: "2026-01-02T00:00:00Z", used_at: null }, now)).toBe(true);
    expect(isAccessLinkUsable({ expires_at: "2026-01-01T00:00:00Z", used_at: null }, now)).toBe(false);
    expect(isAccessLinkUsable({ expires_at: "2026-01-02T00:00:00Z", used_at: "2026-01-01T10:00:00Z" }, now)).toBe(false);
  });

  it("pide 8 caracteres y que coincidan", () => {
    expect(newPasswordSchema.safeParse({ password: "corta", confirm: "corta" }).success).toBe(false);
    expect(newPasswordSchema.safeParse({ password: "larga1234", confirm: "otra12345" }).success).toBe(false);
    expect(newPasswordSchema.safeParse({ password: "larga1234", confirm: "larga1234" }).success).toBe(true);
  });
});
