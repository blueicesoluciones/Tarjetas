import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink, LogIn } from "lucide-react";
import { StatusBadge } from "@/components/admin/status-badge";
import { Stat } from "@/components/admin/stat";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { startImpersonation } from "@/app/actions/impersonation";
import { formatDate } from "@/lib/admin/format";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Business, Profile, Program } from "@/types/db";
import { DeleteCashierButton } from "@/components/staff/delete-cashier-button";
import { createUserAccessLink, deleteBusinessUser, setUserActive } from "../actions";
import { formatPhone } from "@/lib/domain/phone";
import { planFeatures } from "@/lib/plans";
import { appleConfig } from "@/lib/wallet/apple-config";
import { suggestedPassTypeId } from "@/lib/wallet/apple-certs";
import { listBranches } from "@/lib/branches";
import { BIRTHDAY_REMINDER_ACTION, birthdayReminderAudience } from "@/lib/campaigns";
import { ApplePassForm, type ApplePassInfo } from "./apple-pass-form";
import { BirthdayReminderForm } from "./birthday-reminder";
import { BranchRow, CashierBranchSelect, CreateBranchForm } from "./branch-forms";
import { AccessLinkButton } from "@/components/staff/access-link-card";
import { BusinessEditForm, CreateUserForm, DeleteBusinessForm, ProgramEditForm } from "./forms";

export const metadata: Metadata = { title: "Detalle del negocio" };

function daysUntil(iso: string) {
  return Math.floor((Date.parse(iso) - Date.now()) / 86_400_000);
}

const ROLE_LABELS = { super_admin: "Super admin", owner: "Dueño", cashier: "Cajero" } as const;

interface CustomerRow {
  id: string;
  full_name: string;
  phone_e164: string;
  created_at: string;
  pin_must_change: boolean;
  pin_locked_until: string | null;
  pin_lockout_count: number;
  cards: { stamps_count: number; total_redemptions: number; status: string }[];
}

export default async function BusinessDetailPage({ params, searchParams }: PageProps<"/admin/negocios/[id]">) {
  const { id } = await params;
  const { q } = await searchParams;
  const query = typeof q === "string" ? q.trim().slice(0, 60) : "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const admin = createAdminClient();

  const [{ data: business }, { data: program }, { data: staff }, customers, cards, syncErrors, { data: applePass }] = await Promise.all([
    admin.from("businesses").select("*").eq("id", id).maybeSingle<Business>(),
    admin.from("programs").select("*").eq("business_id", id).eq("is_active", true).maybeSingle<Program>(),
    admin.from("profiles").select("*").eq("business_id", id).order("created_at").returns<Profile[]>(),
    admin.from("customers").select("id", { count: "exact", head: true }).eq("business_id", id).is("deleted_at", null),
    // Tarjetas de clientes eliminados se conservan anonimizadas para estadísticas; no se cuentan.
    admin
      .from("cards")
      .select("id, customers!inner(deleted_at)", { count: "exact", head: true })
      .eq("business_id", id)
      .is("customers.deleted_at", null),
    admin
      .from("cards")
      .select("id, customers!inner(deleted_at)", { count: "exact", head: true })
      .eq("business_id", id)
      .is("customers.deleted_at", null)
      .not("wallet_sync_error", "is", null),
    admin
      .from("business_apple_pass_types")
      .select("pass_type_id, csr_pem, cert_expires_at")
      .eq("business_id", id)
      .maybeSingle<{ pass_type_id: string; csr_pem: string; cert_expires_at: string | null }>(),
  ]);
  const [branches, withoutBirthday, birthdayTargets, { data: lastReminder }] = await Promise.all([
    listBranches(id),
    admin
      .from("customers")
      .select("id", { count: "exact", head: true })
      .eq("business_id", id)
      .is("deleted_at", null)
      .is("birth_month", null),
    birthdayReminderAudience(id),
    admin
      .from("audit_logs")
      .select("created_at, metadata")
      .eq("business_id", id)
      .eq("action", BIRTHDAY_REMINDER_ACTION)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle<{ created_at: string; metadata: { sent?: number; recipients?: number } }>(),
  ]);
  const multiBranch = planFeatures(business?.plan).multiBranch;
  const branchOptions = branches.map((b) => ({ id: b.id, name: b.name, isActive: b.is_active }));
  const apple = appleConfig();
  const sharedOwner = apple
    ? (
        await admin
          .from("business_apple_pass_types")
          .select("business_id, businesses(name)")
          .eq("pass_type_id", apple.passTypeId)
          .maybeSingle<{ business_id: string; businesses: { name: string } }>()
      ).data
    : null;
  const applePassInfo: ApplePassInfo | null = applePass
    ? {
        passTypeId: applePass.pass_type_id,
        csrPem: applePass.csr_pem,
        expiresAt: applePass.cert_expires_at,
        daysLeft: applePass.cert_expires_at ? daysUntil(applePass.cert_expires_at) : null,
      }
    : null;
  if (!business) notFound();

  let customerQuery = admin
    .from("customers")
    .select("id, full_name, phone_e164, created_at, pin_must_change, pin_locked_until, pin_lockout_count, cards(stamps_count, total_redemptions, status)")
    .eq("business_id", id)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(100);
  if (query) {
    const safe = query.replace(/[%_,()]/g, "");
    const digits = query.replace(/\D/g, "");
    customerQuery = customerQuery.or(
      digits.length >= 3 ? `full_name.ilike.%${safe}%,phone_e164.ilike.%${digits}%` : `full_name.ilike.%${safe}%`,
    );
  }
  const { data: customerRows } = await customerQuery.returns<CustomerRow[]>();
  const stampsRequired = program?.stamps_required ?? 0;

  const emails = new Map<string, string>();
  await Promise.all(
    (staff ?? []).map(async (p) => {
      const { data } = await admin.auth.admin.getUserById(p.id);
      if (data.user?.email) emails.set(p.id, data.user.email);
    }),
  );

  const enterAs = startImpersonation.bind(null, business.id, "/panel");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/admin/negocios" className="text-sm text-muted-foreground hover:underline">
            ← Negocios
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-3">
            <span
              aria-hidden
              className="inline-block size-6 rounded-full border"
              style={{ backgroundColor: business.primary_color }}
            />
            <h1 className="text-2xl font-bold tracking-tight">{business.name}</h1>
            <StatusBadge status={business.status} />
          </div>
          <p className="mt-1 text-sm text-muted-foreground">Creado el {formatDate(business.created_at)}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href={`/n/${business.slug}`}
            target="_blank"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium hover:bg-muted"
          >
            <ExternalLink className="size-4" /> /n/{business.slug}
          </Link>
          <form action={enterAs}>
            <Button type="submit" size="lg">
              <LogIn /> Entrar como
            </Button>
          </form>
        </div>
      </div>

      {business.status === "suspended" ? (
        <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
          Negocio suspendido: sus tarjetas no aceptan sellos y no admite nuevas inscripciones.
        </p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Clientes" value={customers.count ?? 0} />
        <Stat label="Tarjetas" value={cards.count ?? 0} />
        <Stat label="Errores de Wallet" value={syncErrors.count ?? 0} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Clientes y tarjetas</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <form className="flex gap-2">
            <input
              name="q"
              defaultValue={query}
              placeholder="Buscar por nombre o teléfono"
              className="h-9 w-full max-w-sm rounded-lg border bg-background px-3 text-sm"
            />
            <Button type="submit" variant="outline">
              Buscar
            </Button>
          </form>
          {(customerRows ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">{query ? "Sin resultados." : "Este negocio aún no tiene clientes."}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr className="border-b">
                    <th className="py-2 pr-3 font-medium">Cliente</th>
                    <th className="py-2 pr-3 font-medium">Teléfono</th>
                    <th className="py-2 pr-3 font-medium">Sellos</th>
                    <th className="py-2 pr-3 font-medium">Canjes</th>
                    <th className="py-2 pr-3 font-medium">Estado</th>
                    <th className="py-2 pr-3 font-medium">Inscrito</th>
                    <th className="py-2" />
                  </tr>
                </thead>
                <tbody>
                  {(customerRows ?? []).map((c) => {
                    const card = c.cards[0];
                    const locked =
                      c.pin_lockout_count >= 3 || (c.pin_locked_until && new Date(c.pin_locked_until) > new Date());
                    return (
                      <tr key={c.id} className="border-b last:border-0">
                        <td className="py-2 pr-3 font-medium">{c.full_name}</td>
                        <td className="py-2 pr-3 whitespace-nowrap">{formatPhone(c.phone_e164)}</td>
                        <td className="py-2 pr-3 tabular-nums">
                          {card ? `${card.stamps_count} / ${stampsRequired}` : "—"}
                        </td>
                        <td className="py-2 pr-3 tabular-nums">{card?.total_redemptions ?? 0}</td>
                        <td className="py-2 pr-3">
                          {locked ? (
                            <Badge className="bg-red-100 text-red-800">PIN bloqueado</Badge>
                          ) : c.pin_must_change ? (
                            <Badge className="bg-amber-100 text-amber-900">PIN temporal</Badge>
                          ) : card?.status === "blocked" ? (
                            <Badge className="bg-muted text-muted-foreground">Tarjeta bloqueada</Badge>
                          ) : (
                            <span className="text-muted-foreground">Activo</span>
                          )}
                        </td>
                        <td className="py-2 pr-3 whitespace-nowrap text-muted-foreground">{formatDate(c.created_at)}</td>
                        <td className="py-2 text-right">
                          <form action={startImpersonation.bind(null, business.id, `/panel/clientes/${c.id}`)}>
                            <Button type="submit" size="sm" variant="ghost">
                              Gestionar →
                            </Button>
                          </form>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            «Gestionar» entra como el negocio y abre la ficha del cliente: ajustar sellos, restablecer PIN, regenerar enlace o eliminar.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Datos del negocio</CardTitle>
        </CardHeader>
        <CardContent>
          <BusinessEditForm
            businessId={business.id}
            defaults={{
              name: business.name,
              slug: business.slug,
              primary_color: business.primary_color,
              text_color: business.text_color,
              default_country: business.default_country,
              timezone: business.timezone,
              contact_whatsapp: business.contact_whatsapp ?? "",
              status: business.status,
              plan: business.plan,
            }}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Programa</CardTitle>
        </CardHeader>
        <CardContent>
          {program ? (
            <>
              <ProgramEditForm
                programId={program.id}
                defaults={{
                  card_title: program.card_title,
                  stamps_required: program.stamps_required,
                  reward_description: program.reward_description,
                  stamp_cooldown_minutes: program.stamp_cooldown_minutes,
                  undo_window_minutes: program.undo_window_minutes,
                }}
              />
              <p className="mt-4 text-xs text-muted-foreground">
                Versión de diseño {program.design_version}
                {program.google_class_id ? ` · Clase Google: ${program.google_class_id}` : " · Sin clase de Google Wallet aún"}
              </p>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Este negocio no tiene un programa activo.</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Cumpleaños</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p>
            {(withoutBirthday.count ?? 0) === 0
              ? "Todos los clientes tienen su cumpleaños registrado."
              : `${withoutBirthday.count} ${withoutBirthday.count === 1 ? "cliente no ha" : "clientes no han"} registrado su cumpleaños (se inscribieron antes de pedirlo). Su tarjeta web les pide actualizar la información.`}
          </p>
          {birthdayTargets.length > 0 ? (
            <>
              <p className="text-muted-foreground">
                {birthdayTargets.length} {birthdayTargets.length === 1 ? "tiene" : "tienen"} la tarjeta en Wallet: puedes enviar{birthdayTargets.length === 1 ? "le" : "les"} el aviso
                «Actualiza tu información» con el enlace para agregar su cumpleaños.
              </p>
              <BirthdayReminderForm businessId={business.id} pending={birthdayTargets.length} />
            </>
          ) : null}
          {lastReminder ? (
            <p className="text-xs text-muted-foreground">
              Último aviso: {formatDate(lastReminder.created_at)}
              {typeof lastReminder.metadata?.sent === "number" ? ` · llegó a ${lastReminder.metadata.sent} de ${lastReminder.metadata.recipients ?? 0}` : ""}
            </p>
          ) : null}
        </CardContent>
      </Card>

      {apple ? (
        <Card>
          <CardHeader>
            <CardTitle>Apple Wallet</CardTitle>
          </CardHeader>
          <CardContent>
            <ApplePassForm
              businessId={business.id}
              slug={business.slug}
              suggested={suggestedPassTypeId(apple.passTypeId, business.slug)}
              sharedOwnerName={sharedOwner && sharedOwner.business_id !== id ? sharedOwner.businesses.name : null}
              info={applePassInfo}
            />
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Sedes</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          {multiBranch ? (
            <>
              <p className="text-muted-foreground">
                Una sola tarjeta por cliente para todas las sedes. Cada cajero sella en su sede y el historial guarda dónde se
                ganó cada sello. El dueño ve la vista general o elige una sede en su panel.
              </p>
              <p className="text-muted-foreground">
                Si una sede tiene logo, cada sello puesto en ella muestra ese logo en la tarjeta (web, Google y Apple Wallet). Los
                sellos sin sede o de sedes sin logo se ven con el chulo de siempre.
              </p>
              {branches.length > 0 ? (
                <ul className="divide-y">
                  {branches.map((b) => (
                    <BranchRow
                      key={b.id}
                      branch={{
                        id: b.id,
                        name: b.name,
                        address: b.address,
                        isActive: b.is_active,
                        logoUrl: b.logo_url,
                        cashiers: (staff ?? []).filter((p) => p.branch_id === b.id).length,
                      }}
                    />
                  ))}
                </ul>
              ) : (
                <p>Este negocio todavía no tiene sedes.</p>
              )}
              <CreateBranchForm businessId={business.id} />
            </>
          ) : (
            <p className="text-muted-foreground">
              Varias sedes está disponible en el plan Pro. Cambia el plan en «Datos del negocio» para crear sedes.
              {branches.length > 0 ? ` Sus ${branches.length} sedes anteriores se conservan en el historial.` : ""}
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Equipo</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          {(staff ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">Sin usuarios todavía.</p>
          ) : (
            <ul className="divide-y text-sm">
              {(staff ?? []).map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div>
                    <p className="font-medium">{p.full_name}</p>
                    <p className="text-xs text-muted-foreground">{emails.get(p.id) ?? "—"}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline">{ROLE_LABELS[p.role]}</Badge>
                    {multiBranch && branches.length > 0 && p.role === "cashier" ? (
                      <CashierBranchSelect userId={p.id} branchId={p.branch_id} branches={branchOptions} />
                    ) : null}
                    {p.is_active ? <AccessLinkButton userId={p.id} action={createUserAccessLink} /> : null}
                    <form action={setUserActive}>
                      <input type="hidden" name="userId" value={p.id} />
                      <input type="hidden" name="active" value={p.is_active ? "false" : "true"} />
                      <Button type="submit" size="sm" variant="ghost">
                        {p.is_active ? "Desactivar" : "Reactivar"}
                      </Button>
                    </form>
                    {!p.is_active ? <Badge className="bg-muted text-muted-foreground">Inactivo</Badge> : null}
                    <DeleteCashierButton
                      action={deleteBusinessUser}
                      fieldName="userId"
                      profileId={p.id}
                      name={p.full_name}
                      disabledReason={
                        p.role === "owner" && !(staff ?? []).some((o) => o.role === "owner" && o.is_active && o.id !== p.id)
                          ? "Es el único dueño activo: crea o activa otro dueño antes de eliminarlo"
                          : undefined
                      }
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
          <div>
            <h3 className="mb-1 text-sm font-semibold">Crear usuario</h3>
            <p className="mb-1 text-xs">
              Plan {planFeatures(business.plan).label}:{" "}
              {(staff ?? []).filter((p) => p.role === "cashier" && p.is_active).length} de{" "}
              {planFeatures(business.plan).maxCashiers ?? "ilimitados"} cajeros activos.
            </p>
            <p className="mb-3 text-xs text-muted-foreground">
              Al crearlo te damos un enlace para mandarle por WhatsApp: con él crea su propia contraseña (nadie más la conoce) y
              luego ingresa en /login con su email. Si la olvida, genera un «Enlace de contraseña» nuevo.
            </p>
            <CreateUserForm
              businessId={business.id}
              branches={multiBranch ? branches.filter((b) => b.is_active).map((b) => ({ id: b.id, name: b.name })) : []}
            />
          </div>
        </CardContent>
      </Card>

      <Card className="border-destructive/40">
        <CardHeader>
          <CardTitle className="text-destructive">Zona de peligro</CardTitle>
        </CardHeader>
        <CardContent>
          <DeleteBusinessForm
            businessId={business.id}
            name={business.name}
            slug={business.slug}
            counts={{ customers: customers.count ?? 0, cards: cards.count ?? 0, staff: staff?.length ?? 0 }}
          />
        </CardContent>
      </Card>
    </div>
  );
}
