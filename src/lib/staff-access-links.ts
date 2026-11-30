import "server-only";
import { createHash } from "node:crypto";
import { newAccessToken } from "@/lib/domain/tokens";
import {
  accessLinkExpiry,
  accessLinkMessage,
  ACCESS_LINK_TOKEN_RE,
  isAccessLinkUsable,
  type AccessLinkPurpose,
} from "@/lib/domain/access-links";
import { appUrl } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import type { StaffRole } from "@/types/db";

/**
 * Enlaces de un solo uso con los que un dueño o cajero crea su propia contraseña.
 * Nadie más la conoce: el super admin (o el dueño, para sus cajeros) solo genera
 * el enlace y lo manda por WhatsApp. Generar uno nuevo anula los anteriores.
 */
export function hashAccessToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export interface AccessLinkResult {
  url: string;
  /** Mensaje listo para WhatsApp. */
  message: string;
  name: string;
  purpose: AccessLinkPurpose;
}

interface StaffTarget {
  id: string;
  full_name: string;
  role: StaffRole;
  business_id: string | null;
  is_active: boolean;
}

async function staffTarget(userId: string): Promise<(StaffTarget & { businessName: string | null }) | null> {
  const { data } = await createAdminClient()
    .from("profiles")
    .select("id, full_name, role, business_id, is_active, businesses(name)")
    .eq("id", userId)
    .maybeSingle<StaffTarget & { businesses: { name: string } | null }>();
  if (!data || data.role === "super_admin") return null;
  return { ...data, businessName: data.businesses?.name ?? null };
}

export async function createAccessLink(opts: {
  userId: string;
  purpose: AccessLinkPurpose;
  createdBy: string | null;
}): Promise<{ ok: true; link: AccessLinkResult } | { ok: false; error: string }> {
  const target = await staffTarget(opts.userId);
  if (!target) return { ok: false, error: "Usuario no encontrado" };
  if (!target.is_active) return { ok: false, error: "El usuario está desactivado. Reactívalo primero." };

  const admin = createAdminClient();
  await admin.from("staff_access_links").delete().eq("user_id", target.id).is("used_at", null);
  const token = newAccessToken();
  const { error } = await admin.from("staff_access_links").insert({
    user_id: target.id,
    purpose: opts.purpose,
    token_hash: hashAccessToken(token),
    expires_at: accessLinkExpiry(opts.purpose).toISOString(),
    created_by: opts.createdBy,
  });
  if (error) {
    console.error("[access-link] insert", error.message);
    return { ok: false, error: "No se pudo generar el enlace" };
  }
  const url = appUrl(`/clave/${token}`);
  return {
    ok: true,
    link: {
      url,
      name: target.full_name,
      purpose: opts.purpose,
      message: accessLinkMessage({ purpose: opts.purpose, name: target.full_name, businessName: target.businessName, url }),
    },
  };
}

export interface AccessLinkInfo {
  purpose: AccessLinkPurpose;
  name: string;
  email: string;
  businessName: string | null;
}

/** Datos del enlace si todavía sirve (no consume el enlace: lo puede abrir la vista previa de WhatsApp). */
export async function findAccessLink(token: string): Promise<AccessLinkInfo | null> {
  if (!ACCESS_LINK_TOKEN_RE.test(token)) return null;
  const admin = createAdminClient();
  const { data: link } = await admin
    .from("staff_access_links")
    .select("user_id, purpose, expires_at, used_at")
    .eq("token_hash", hashAccessToken(token))
    .maybeSingle<{ user_id: string; purpose: AccessLinkPurpose; expires_at: string; used_at: string | null }>();
  if (!link || !isAccessLinkUsable(link)) return null;
  const target = await staffTarget(link.user_id);
  if (!target || !target.is_active) return null;
  const { data: user } = await admin.auth.admin.getUserById(target.id);
  if (!user.user?.email) return null;
  return { purpose: link.purpose, name: target.full_name, email: user.user.email, businessName: target.businessName };
}

/**
 * Usa el enlace: lo marca como usado (una sola vez, aunque lleguen dos envíos a la
 * vez) y pone la contraseña que eligió la persona.
 */
export async function redeemAccessLink(
  token: string,
  password: string,
): Promise<
  | { ok: true; userId: string; email: string; role: StaffRole; businessId: string | null; purpose: AccessLinkPurpose }
  | { ok: false; error: string }
> {
  const expired = "Este enlace ya se usó o venció. Pide uno nuevo.";
  if (!ACCESS_LINK_TOKEN_RE.test(token)) return { ok: false, error: expired };
  const admin = createAdminClient();
  const { data: link } = await admin
    .from("staff_access_links")
    .update({ used_at: new Date().toISOString() })
    .eq("token_hash", hashAccessToken(token))
    .is("used_at", null)
    .gt("expires_at", new Date().toISOString())
    .select("id, user_id, purpose")
    .maybeSingle<{ id: string; user_id: string; purpose: AccessLinkPurpose }>();
  if (!link) return { ok: false, error: expired };

  const target = await staffTarget(link.user_id);
  const { data: user } = await admin.auth.admin.getUserById(link.user_id);
  if (!target || !target.is_active || !user.user?.email) return { ok: false, error: expired };

  const { error } = await admin.auth.admin.updateUserById(link.user_id, { password });
  if (error) {
    // Devolver el enlace para que pueda intentar con otra contraseña.
    await admin.from("staff_access_links").update({ used_at: null }).eq("id", link.id);
    console.error("[access-link] updateUser", error.message);
    const weak = /weak|password/i.test(error.message);
    return { ok: false, error: weak ? "Esa contraseña es muy fácil de adivinar. Prueba con otra." : "No se pudo guardar la contraseña. Intenta de nuevo." };
  }
  // Los demás enlaces pendientes de esta persona dejan de servir.
  await admin.from("staff_access_links").delete().eq("user_id", link.user_id).is("used_at", null);
  return {
    ok: true,
    userId: link.user_id,
    email: user.user.email,
    role: target.role,
    businessId: target.business_id,
    purpose: link.purpose,
  };
}
