import { redirect } from "next/navigation";
import { ClientSavingsPassbook } from "@/components/portail-client/savings-passbook";
import { createServerSupabaseClient } from "@/server/supabase/server";
import { getCitizenSavingsPassbook } from "@/server/queries/citizen-savings";

export const dynamic = "force-dynamic";

export default async function CitizenSavingsPage() {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const [{ data: profile }, passbook] = await Promise.all([
    supabase.from("citizen_profiles").select("full_name").eq("id", user.id).maybeSingle(),
    getCitizenSavingsPassbook(user.id),
  ]);
  return <ClientSavingsPassbook passbook={passbook} clientName={profile?.full_name ?? user.email ?? "Client CFC"} />;
}
