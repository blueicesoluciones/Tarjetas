import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getStaffContext, homeForRole } from "@/lib/auth/staff";
import { StampLogoStacked } from "@/components/brand/logo";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Ingresar" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const ctx = await getStaffContext();
  if (ctx) redirect(homeForRole(ctx.profile.role));
  const { next, clave } = await searchParams;

  return (
    <main className="flex flex-1 items-center justify-center bg-paper px-4 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <Link href="/" aria-label="stamp, inicio">
            <StampLogoStacked width={132} />
          </Link>
          <p className="mt-4 text-sm text-muted-foreground">Ingreso para negocios y cajeros</p>
        </div>
        {clave === "lista" ? (
          <p className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-center text-sm text-emerald-900">
            Tu contraseña quedó guardada. Ingresa con ella.
          </p>
        ) : null}
        <LoginForm next={typeof next === "string" ? next : undefined} />
        <p className="mt-4 text-center text-xs text-muted-foreground">
          ¿Olvidaste tu contraseña? Si eres cajero, pídele al dueño del negocio un enlace nuevo desde «Equipo». Si eres el
          dueño, pídeselo a stamp.
        </p>
      </div>
    </main>
  );
}
