import { OperationalRegisterPage } from "@/server/queries/operational-register-page";
import { PoleKpiStrip } from "@/components/portail-cfc/pole-kpi-strip";
import { getServerProfile } from "@/server/auth/profile";
import { hasCapability } from "@/domain/policies/permissions";

export const dynamic = "force-dynamic";

export default async function Page() {
  const profile = await getServerProfile();
  const register = await OperationalRegisterPage({
    register: "disbursements",
    title: "Décaissements enregistrés",
    description: "Tranches, canaux, montants et statuts issus des écritures de décaissement persistées.",
    disbursementPermissions: {
      canCreate: Boolean(profile && hasCapability(profile.role, "disbursement:create", profile.capabilities)),
      canValidate: Boolean(profile && hasCapability(profile.role, "disbursement:validate", profile.capabilities)),
      canSend: Boolean(profile && hasCapability(profile.role, "disbursement:send", profile.capabilities)),
    },
  });
  return <div className="flex flex-col gap-5"><PoleKpiStrip />{register}</div>;
}
