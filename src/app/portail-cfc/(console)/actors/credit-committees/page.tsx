import { OperationalRegisterPage } from "@/server/queries/operational-register-page";
import { PoleKpiStrip } from "@/components/portail-cfc/pole-kpi-strip";
import { getServerProfile } from "@/server/auth/profile";
import { hasCapability } from "@/domain/policies/permissions";

export const dynamic = "force-dynamic";

export default async function Page() {
  const profile = await getServerProfile();
  const register = await OperationalRegisterPage({
    register: "committee-all",
    title: "Comités de crédit",
    description: "Dossiers en phase 3 · Décision d’octroi. Consultez les demandes et enregistrez le vote final du comité.",
    committeeDecisions: true,
    canDecide: Boolean(profile && hasCapability(profile.role, "committee:deliberate", profile.capabilities)),
  });
  return <div className="flex flex-col gap-5"><PoleKpiStrip />{register}</div>;
}
