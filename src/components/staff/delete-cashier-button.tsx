"use client";

import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Botón para eliminar un cajero, con confirmación explícita. */
export function DeleteCashierButton({
  action,
  fieldName,
  profileId,
  name,
  disabledReason,
}: {
  action: (formData: FormData) => Promise<void>;
  fieldName: "profileId" | "userId";
  profileId: string;
  name: string;
  /** Si no se puede eliminar, el botón queda inactivo y explica por qué. */
  disabledReason?: string;
}) {
  return (
    <form
      action={action}
      title={disabledReason}
      onSubmit={(e) => {
        const ok = confirm(
          `¿Eliminar a «${name}» del equipo?\n\nYa no podrá ingresar y su usuario se borra para siempre. Los sellos que registró se conservan en el historial.\n\nSi solo quieres pausarlo, usa «Desactivar».`,
        );
        if (!ok) e.preventDefault();
      }}
    >
      <input type="hidden" name={fieldName} value={profileId} />
      <Button
        type="submit"
        size="sm"
        variant="ghost"
        className="text-destructive hover:text-destructive"
        aria-label={`Eliminar a ${name}`}
        disabled={Boolean(disabledReason)}
        title={disabledReason}
      >
        <Trash2 className="size-4" /> Eliminar
      </Button>
    </form>
  );
}
