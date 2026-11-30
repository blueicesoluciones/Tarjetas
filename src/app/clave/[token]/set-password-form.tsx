"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { SetPasswordState } from "./actions";

export function SetPasswordForm({
  email,
  action,
}: {
  email: string;
  action: (prev: SetPasswordState, formData: FormData) => Promise<SetPasswordState>;
}) {
  const [state, formAction, pending] = useActionState<SetPasswordState, FormData>(action, {});
  return (
    <form action={formAction} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="email">Tu usuario</Label>
        {/* Para que el navegador guarde la contraseña con el email correcto. */}
        <Input id="email" name="email" type="email" value={email} readOnly autoComplete="username" className="h-11 bg-muted" />
      </div>
      <div className="space-y-2">
        <Label htmlFor="password">Contraseña</Label>
        <Input id="password" name="password" type="password" autoComplete="new-password" required minLength={8} maxLength={72} className="h-11" />
        <p className="text-xs text-muted-foreground">Mínimo 8 caracteres.</p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="confirm">Repite la contraseña</Label>
        <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required minLength={8} maxLength={72} className="h-11" />
      </div>
      {state.error ? (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      ) : null}
      <Button type="submit" className="h-11 w-full" disabled={pending}>
        {pending ? "Guardando…" : "Guardar e ingresar"}
      </Button>
    </form>
  );
}
