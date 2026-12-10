/** Allowlisted non-profile information shown in cross-pole operational queues. */
export type OperationalDossier = {
  id: string;
  ducCode: string;
  /** Displayed on manager/admin kanban cards when explicitly requested. */
  clientName?: string | null;
  region: string;
  agency: string;
  phaseCode: string;
  status: string;
  updatedAt: string | null;
  loanAmount?: number | null;
  initialContributionAmount?: number | null;
  isDiaspora: boolean;
};

/** Event metadata only; payloads and comments can contain profile information. */
export type OperationalEvent = {
  id: string;
  type: string;
  actorRole: string;
  occurredAt: string;
};
