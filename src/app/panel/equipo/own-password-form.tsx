"use client";

import { useActionState } from "react";
import { FormStatus } from "@/components/admin/form-status";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { changeOwnPassword, type OwnPasswordState } from "./actions";

export function OwnPasswordForm() {
  const [state, action, pending] = useActionState<OwnPasswordState, FormData>(changeOwnPassword, {});
  return (
    <form action={action} className="space-y-4" key={state.success ?? "own-pw"}>
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="space-y-2">
          <Label htmlFor="current">Contraseña actual</Label>
          <Input id="current" name="current" type="password" autoComplete="current-password" required />
        </div>
        <div className="space-y-2">
          <Label htmlFor="password">Nueva contraseña</Label>
          <Input id="password" name="password" type="password" autoComplete="new-password" required minLength={8} maxLength={72} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="confirm">Repite la nueva</Label>
          <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required minLength={8} maxLength={72} />
        </div>
      </div>
      <FormStatus error={state.error} success={state.success} />
      <Button type="submit" variant="outline" disabled={pending}>
        {pending ? "Guardando…" : "Cambiar contraseña"}
      </Button>
    </form>
  );
}
