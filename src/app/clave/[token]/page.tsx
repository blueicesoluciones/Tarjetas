import type { Metadata } from "next";
import Link from "next/link";
import { StampLogoStacked } from "@/components/brand/logo";
import { Card, CardContent } from "@/components/ui/card";
import { findAccessLink } from "@/lib/staff-access-links";
import { setPasswordWithLink } from "./actions";
import { SetPasswordForm } from "./set-password-form";

export const metadata: Metadata = { title: "Crea tu contraseña", robots: { index: false, follow: false } };

/**
 * Enlace de un solo uso (invitación o restablecer). Abrirlo no lo gasta: solo
 * guardar la contraseña. Así la vista previa de WhatsApp no lo inutiliza.
 */
export default async function AccessLinkPage({ params }: PageProps<"/clave/[token]">) {
  const { token } = await params;
  const link = await findAccessLink(token);

  return (
    <main className="flex flex-1 items-center justify-center bg-paper px-4 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <Link href="/" aria-label="stamp, inicio">
            <StampLogoStacked width={132} />
          </Link>
        </div>
        {link ? (
          <Card>
            <CardContent className="space-y-4">
              <div className="space-y-1">
                <h1 className="text-lg font-semibold">
                  {link.purpose === "invite" ? `Hola, ${link.name.split(/\s+/)[0]}` : "Nueva contraseña"}
                </h1>
                <p className="text-sm text-muted-foreground">
                  {link.purpose === "invite"
                    ? `Crea la contraseña con la que vas a ingresar${link.businessName ? ` a ${link.businessName}` : ""}.`
                    : "Elige una contraseña nueva. La anterior deja de funcionar."}{" "}
                  Solo tú la vas a conocer: nadie más puede verla, ni el administrador de stamp.
                </p>
              </div>
              <SetPasswordForm email={link.email} action={setPasswordWithLink.bind(null, token)} />
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="space-y-3 text-sm">
              <h1 className="text-lg font-semibold">Este enlace ya no sirve</h1>
              <p className="text-muted-foreground">
                Ya se usó, venció o se generó uno más nuevo. Pide un enlace nuevo a quien te lo envió.
              </p>
              <p>
                Si ya creaste tu contraseña,{" "}
                <Link href="/login" className="font-medium underline underline-offset-4">
                  ingresa aquí
                </Link>
                .
              </p>
            </CardContent>
          </Card>
        )}
      </div>
    </main>
  );
}
