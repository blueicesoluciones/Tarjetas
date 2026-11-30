"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { AccessLinkState } from "@/components/staff/access-link-card";
import { writeAudit } from "@/lib/audit";
import { requireStaff } from "@/lib/auth/staff";
import { checkRateLimit } from "@/lib/customers/service";
import { newPasswordSchema } from "@/lib/domain/access-links";
import { createAccessLink } from "@/lib/staff-access-links";
import { createAdminClient } from "@/lib/supabase/admin";
import { cashierLimitError } from "@/lib/plans-server";
import { createClient } from "@/lib/supabase/server";
import { deleteCashierUser } from "@/lib/staff-users";

const toggleSchema = z.object({ profileId: z.guid(), active: z.enum(["true", "false"]) });

export async function setCashierActive(formData: FormData): Promise<void> {
  const ctx = await requireStaff(["owner"], { needsBusiness: true });
  const parsed = toggleSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return;
  const active = parsed.data.active === "true";
  if (active && (await cashierLimitError(ctx.businessId!))) return;

  // RLS: el owner solo puede actualizar cajeros de su negocio.
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("profiles")
    .update({ is_active: active })
    .eq("id", parsed.data.profileId)
    .eq("business_id", ctx.businessId!)
    .eq("role", "cashier")
    .select("id");
  if (error || !data?.length) {
    console.error("[panel] setCashierActive", error?.message ?? "sin filas");
    return;
  }

  await writeAudit({
    businessId: ctx.businessId,
    actorId: ctx.userId,
    action: active ? "staff.activate" : "staff.deactivate",
    entityType: "profile",
    entityId: parsed.data.profileId,
    impersonating: ctx.impersonating,
  });
  revalidatePath("/panel/equipo");
}

export async function deleteCashier(formData: FormData): Promise<void> {
  const ctx = await requireStaff(["owner"], { needsBusiness: true });
  const parsed = z.object({ profileId: z.guid() }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return;
  const result = await deleteCashierUser(parsed.data.profileId, ctx.businessId!);
  if (!result.ok) return;
  await writeAudit({
    businessId: ctx.businessId,
    actorId: ctx.userId,
    action: "staff.delete",
    entityType: "profile",
    entityId: parsed.data.profileId,
    metadata: { full_name: result.fullName },
    impersonating: ctx.impersonating,
  });
  revalidatePath("/panel/equipo");
}

/**
 * Enlace para que un cajero cree (o cambie) su contraseña. Así el dueño lo
 * resuelve sin contactar a stamp, y tampoco conoce la contraseña del cajero.
 */
export async function cashierAccessLink(_prev: AccessLinkState, formData: FormData): Promise<AccessLinkState> {
  const ctx = await requireStaff(["owner"], { needsBusiness: true });
  const parsed = z.object({ userId: z.guid() }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Cajero no encontrado" };
  const admin = createAdminClient();
  const { data: cashier } = await admin
    .from("profiles")
    .select("id")
    .eq("id", parsed.data.userId)
    .eq("business_id", ctx.businessId!)
    .eq("role", "cashier")
    .maybeSingle();
  if (!cashier) return { error: "Cajero no encontrado" };

  const { data: user } = await admin.auth.admin.getUserById(parsed.data.userId);
  const purpose = user.user?.last_sign_in_at ? "reset" : "invite";
  const res = await createAccessLink({ userId: parsed.data.userId, purpose, createdBy: ctx.userId });
  if (!res.ok) return { error: res.error };
  await writeAudit({
    businessId: ctx.businessId,
    actorId: ctx.userId,
    action: "staff.access_link",
    entityType: "profile",
    entityId: parsed.data.userId,
    metadata: { purpose },
    impersonating: ctx.impersonating,
  });
  return { link: res.link };
}

export interface OwnPasswordState {
  error?: string;
  success?: string;
}

/** El dueño cambia su propia contraseña (con la actual). */
export async function changeOwnPassword(_prev: OwnPasswordState, formData: FormData): Promise<OwnPasswordState> {
  const ctx = await requireStaff(["owner"], { needsBusiness: true });
  if (ctx.impersonating || !ctx.email) return { error: "Solo el dueño puede cambiar su contraseña desde su cuenta." };
  if (!(await checkRateLimit(`own_password:${ctx.userId}`, 5, 600))) {
    return { error: "Demasiados intentos. Espera unos minutos." };
  }
  const current = String(formData.get("current") ?? "");
  const parsed = newPasswordSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  if (parsed.data.password === current) return { error: "La nueva contraseña debe ser distinta a la actual." };

  const supabase = await createClient();
  const { error: wrong } = await supabase.auth.signInWithPassword({ email: ctx.email, password: current });
  if (wrong) return { error: "La contraseña actual no es correcta." };
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    console.error("[panel] changeOwnPassword", error.message);
    return { error: "No se pudo cambiar la contraseña. Prueba con otra." };
  }
  await writeAudit({
    businessId: ctx.businessId,
    actorId: ctx.userId,
    action: "staff.password_change",
    entityType: "profile",
    entityId: ctx.userId,
  });
  return { success: "Listo. Desde ahora ingresa con tu nueva contraseña." };
}
