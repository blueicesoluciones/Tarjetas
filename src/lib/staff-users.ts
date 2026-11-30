import "server-only";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import type { StaffRole } from "@/types/db";

/**
 * Los usuarios de negocio (dueños y cajeros) los crea el super admin solo con
 * nombre y email, sin contraseña: la persona la crea con un enlace de invitación
 * (staff-access-links.ts) que le llega por WhatsApp. Nadie más la conoce.
 */
export const staffUserSchema = z.object({
  full_name: z.string().trim().min(2, "Ingresa el nombre").max(80),
  email: z.string().trim().toLowerCase().email("Email inválido"),
  role: z.enum(["owner", "cashier"]),
});

export type StaffUserInput = z.output<typeof staffUserSchema> & {
  businessId: string;
  /** Sede del cajero (multisede). */
  branchId?: string | null;
};

export type StaffUserResult = { ok: true; userId: string } | { ok: false; error: string };

export async function createStaffUser(input: StaffUserInput): Promise<StaffUserResult> {
  const admin = createAdminClient();
  const { data, error } = await admin.auth.admin.createUser({
    email: input.email,
    email_confirm: true,
    user_metadata: { full_name: input.full_name },
  });
  if (error || !data.user) {
    const exists = /already|registered|exists/i.test(error?.message ?? "");
    return { ok: false, error: exists ? "Ya existe un usuario con ese email" : `No se pudo crear el usuario: ${error?.message}` };
  }

  const { error: profileError } = await admin.from("profiles").insert({
    id: data.user.id,
    full_name: input.full_name,
    role: input.role satisfies Exclude<StaffRole, "super_admin">,
    business_id: input.businessId,
    branch_id: input.role === "cashier" ? (input.branchId ?? null) : null,
  });
  if (profileError) {
    await admin.auth.admin.deleteUser(data.user.id);
    return { ok: false, error: `No se pudo crear el perfil: ${profileError.message}` };
  }
  return { ok: true, userId: data.user.id };
}

/**
 * Elimina un cajero (su usuario de acceso y su perfil). Su historial de sellos se
 * conserva sin nombre. Con `businessId` solo elimina cajeros de ese negocio.
 */
export function deleteCashierUser(profileId: string, businessId?: string) {
  return deleteStaffUser(profileId, { businessId });
}

/**
 * Elimina un usuario del negocio. Con `allowOwner` (solo el super admin) también
 * dueños, siempre que el negocio conserve otro dueño activo: si no, nadie podría
 * administrarlo. Sus sellos, canjes y auditoría se conservan sin nombre.
 */
export async function deleteStaffUser(
  profileId: string,
  opts: { businessId?: string; allowOwner?: boolean } = {},
): Promise<{ ok: true; businessId: string; fullName: string; role: StaffRole } | { ok: false; error: string }> {
  const { businessId, allowOwner = false } = opts;
  const admin = createAdminClient();
  const { data: profile } = await admin
    .from("profiles")
    .select("id, role, business_id, full_name")
    .eq("id", profileId)
    .maybeSingle<{ id: string; role: StaffRole; business_id: string | null; full_name: string }>();
  const allowed = profile?.role === "cashier" || (allowOwner && profile?.role === "owner");
  if (!profile || !allowed || !profile.business_id) return { ok: false, error: "Usuario no encontrado" };
  if (businessId && profile.business_id !== businessId) return { ok: false, error: "Usuario no encontrado" };
  if (profile.role === "owner") {
    const { count } = await admin
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .eq("business_id", profile.business_id)
      .eq("role", "owner")
      .eq("is_active", true)
      .neq("id", profile.id);
    if (!count) return { ok: false, error: "Es el único dueño activo: crea o activa otro dueño antes de eliminarlo" };
  }

  const { error } = await admin.auth.admin.deleteUser(profileId);
  if (error) {
    console.error("[staff] deleteUser", error.message);
    return { ok: false, error: "No se pudo eliminar el usuario" };
  }
  return { ok: true, businessId: profile.business_id, fullName: profile.full_name, role: profile.role };
}
