import { z } from "zod";

/**
 * Enlaces de acceso del staff (invitación y restablecer contraseña). El token va
 * solo en la URL; en la base de datos se guarda su SHA-256 (staff-access-links.ts).
 * Este archivo también lo usa el navegador: nada de Node aquí.
 */
export type AccessLinkPurpose = "invite" | "reset";

/** Vigencia: la invitación da tiempo de sobra para abrir el WhatsApp. */
export const ACCESS_LINK_HOURS: Record<AccessLinkPurpose, number> = { invite: 72, reset: 24 };

export const ACCESS_LINK_TOKEN_RE = /^[0-9A-Za-z]{40}$/;

export function accessLinkExpiry(purpose: AccessLinkPurpose, now = new Date()): Date {
  return new Date(now.getTime() + ACCESS_LINK_HOURS[purpose] * 3600_000);
}

export function isAccessLinkUsable(link: { expires_at: string; used_at: string | null }, now = new Date()): boolean {
  return !link.used_at && new Date(link.expires_at).getTime() > now.getTime();
}

export const newPasswordSchema = z
  .object({
    password: z.string().min(8, "La contraseña debe tener al menos 8 caracteres").max(72, "Máximo 72 caracteres"),
    confirm: z.string(),
  })
  .refine((d) => d.password === d.confirm, { message: "Las contraseñas no coinciden", path: ["confirm"] });

/** Texto listo para mandar por WhatsApp con el enlace. */
export function accessLinkMessage(opts: { purpose: AccessLinkPurpose; name: string; businessName?: string | null; url: string }): string {
  const first = opts.name.trim().split(/\s+/)[0] ?? "";
  const hours = ACCESS_LINK_HOURS[opts.purpose];
  const where = opts.businessName ? ` de ${opts.businessName}` : "";
  return opts.purpose === "invite"
    ? `Hola ${first}, te damos acceso al panel${where} en stamp. Abre este enlace y crea tu contraseña (solo tú la vas a conocer). Vence en ${hours} horas y sirve una sola vez:\n${opts.url}`
    : `Hola ${first}, este es tu enlace para crear una nueva contraseña en stamp${where}. Vence en ${hours} horas y sirve una sola vez:\n${opts.url}`;
}
