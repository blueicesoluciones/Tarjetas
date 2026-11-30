"use server";

import { redirect } from "next/navigation";
import { writeAudit } from "@/lib/audit";
import { homeForRole } from "@/lib/auth/staff";
import { checkRateLimit } from "@/lib/customers/service";
import { newPasswordSchema } from "@/lib/domain/access-links";
import { clientIp } from "@/lib/request";
import { redeemAccessLink } from "@/lib/staff-access-links";
import { createClient } from "@/lib/supabase/server";

export interface SetPasswordState {
  error?: string;
}

/** Crea la contraseña con el enlace de un solo uso y deja la sesión iniciada. */
export async function setPasswordWithLink(token: string, _prev: SetPasswordState, formData: FormData): Promise<SetPasswordState> {
  if (!(await checkRateLimit(`access_link_ip:${await clientIp()}`, 20, 600))) {
    return { error: "Demasiados intentos. Espera unos minutos." };
  }
  const parsed = newPasswordSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };

  const result = await redeemAccessLink(token, parsed.data.password);
  if (!result.ok) return { error: result.error };

  await writeAudit({
    businessId: result.businessId,
    actorId: result.userId,
    action: result.purpose === "invite" ? "staff.password_create" : "staff.password_reset",
    entityType: "profile",
    entityId: result.userId,
  });

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email: result.email, password: parsed.data.password });
  redirect(error ? "/login?clave=lista" : homeForRole(result.role));
}
