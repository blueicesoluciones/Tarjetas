"use client";

import { useActionState, useState } from "react";
import { Check, Copy, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ACCESS_LINK_HOURS } from "@/lib/domain/access-links";
import type { AccessLinkResult } from "@/lib/staff-access-links";

/**
 * Enlace para crear o cambiar contraseña, listo para mandar por WhatsApp.
 * Se muestra una sola vez: si se pierde, se genera otro (y este deja de servir).
 */
export function AccessLinkCard({ link }: { link: AccessLinkResult }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link.message);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Copia el mensaje:", link.message);
    }
  };
  return (
    <div className="space-y-3 rounded-lg border bg-muted/40 p-3 text-sm">
      <p>
        {link.purpose === "invite" ? "Invitación" : "Enlace para cambiar la contraseña"} de <strong>{link.name}</strong>. Vence
        en {ACCESS_LINK_HOURS[link.purpose]} horas y sirve una sola vez.
      </p>
      <p className="break-all rounded-md border bg-background px-2 py-1.5 font-mono text-xs">{link.url}</p>
      <div className="flex flex-wrap gap-2">
        <a
          href={`https://wa.me/?text=${encodeURIComponent(link.message)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#25D366] px-3 text-sm font-medium text-white hover:bg-[#1ebe5b]"
        >
          <MessageCircle className="size-4" /> Enviar por WhatsApp
        </a>
        <Button type="button" size="sm" variant="outline" onClick={copy}>
          {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
          {copied ? "Copiado" : "Copiar mensaje"}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        La persona elige su propia contraseña: nadie más la conoce, ni siquiera el administrador.
      </p>
    </div>
  );
}

export interface AccessLinkState {
  error?: string;
  link?: AccessLinkResult;
}

/**
 * Botón que genera el enlace con el que la persona crea (o cambia) su contraseña
 * y lo muestra en una ventana, lista para mandar por WhatsApp.
 */
export function AccessLinkButton({
  userId,
  action,
}: {
  userId: string;
  action: (prev: AccessLinkState, formData: FormData) => Promise<AccessLinkState>;
}) {
  const [state, formAction, pending] = useActionState<AccessLinkState, FormData>(action, {});
  const [closedUrl, setClosedUrl] = useState<string | null>(null);
  const open = Boolean(state.link) && closedUrl !== state.link?.url;
  return (
    <>
      <form action={formAction} className="inline-flex items-center gap-2">
        <input type="hidden" name="userId" value={userId} />
        <Button type="submit" size="sm" variant="outline" disabled={pending}>
          {pending ? "Generando…" : "Enlace de contraseña"}
        </Button>
        {state.error ? <span className="text-xs text-destructive">{state.error}</span> : null}
      </form>
      <Dialog open={open} onOpenChange={(next) => (next ? null : setClosedUrl(state.link?.url ?? null))}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{state.link?.purpose === "invite" ? "Invitación lista" : "Enlace para cambiar la contraseña"}</DialogTitle>
          </DialogHeader>
          {state.link ? <AccessLinkCard link={state.link} /> : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
