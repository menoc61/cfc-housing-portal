/**
 * Émission des notifications.
 *
 * Un événement important produit **deux** traces :
 *
 * 1. une ligne dans `public.notifications` — le signal in-app, ce que
 *    l'acteur voit sans ouvrir sa boîte mail ;
 * 2. un envoi par courriel, via la chaîne d'e-mail existante.
 *
 * L'écriture se fait par le rôle de service : la RLS ne doit pas devenir
 * le mécanisme d'autorisation d'une notification addressed à quelqu'un
 * d'autre. L'action serveur qui appelle ce module est, elle, gardée par la
 * capacité.
 *
 * Ce module est le **seul** endroit qui décrit ce qu'un événement métier
 * signifie pour l'acteur : `DOMAIN_EVENT_NOTIFICATIONS` en donne le type et
 * le titre affichés. Le modèle d'e-mail reste la propriété du module e-mail
 * (`DOMAIN_EVENT_TEMPLATES`) : les deux catalogues répondent à deux questions
 * distinctes — « quoi afficher » et « quel courriel envoyer » — et le
 * dispatch ci-dessous les rapproche sans les dupliquer.
 */

import "server-only";

import { getSiteUrl } from "@/server/env";
import { eventLabel, factKey } from "@/domain/entities/processes";
import { getAdminClient } from "@/server/supabase/admin";
import {
  DOMAIN_EVENT_TEMPLATES,
  formatDate,
  notifyDomainEvent,
  splitName,
  type DomainEventEnvelope,
} from "@/server/email/events";
import { sendTemplatedEmail } from "@/server/email/send";

export type NotificationType =
  | "kyc.decision"
  | "document.requested"
  | "document.validated"
  | "document.review"
  | "document.rejected"
  | "document.uploaded"
  | "committee.decision"
  | "loan.offer"
  | "disbursement.released"
  | "payoff.statement"
  | "mainlevee.ready"
  | "support.message"
  | "dossier.updated"
  | "dossier.assigned";

export interface NotifyInput {
  /** Destinataire. */
  recipientUserId: string;
  /** Adresse du destinataire — résolue si absente. */
  recipientEmail?: string | null;
  type: NotificationType;
  title: string;
  body?: string | null;
  dossierId?: string | null;
  /** Lien proposé à l'utilisateur (« Ouvrir mon dossier »). */
  actionUrl?: string | null;
  /**
   * Clé de fait : elle rend la notification **idempotente**.
   *
   * Un même fait signalé par deux chemins — l'action serveur et le relais de
   * la base — ne produit qu'une seule notification.
   */
  dedupeKey?: string | null;
  /** Événement métier à traduire en courriel, si la notification en mérite un. */
  email?: { eventType: string; payload?: Record<string, unknown> } | null;
}

export interface NotificationDispatchResult {
  notified: boolean;
  emailed: boolean;
}

/**
 * Ce qu'un événement métier produit comme signal in-app.
 *
 * Le **titre** n'est pas décidé ici : c'est le libellé du domaine
 * (`eventLabel`), le même que celui de la chronologie de l'emprunteur. Ce
 * module n'ajoute que le **type** de notification — donc le traitement visuel
 * de la cloche — et la précision affichée sous le titre.
 */
export interface NotificationSignal {
  type: NotificationType;
  body?: string;
}

/**
 * Catalogue des événements métier notifiés.
 *
 * Les clés sont les **types d'événements** écrits dans `public.dossier_events`
 * — le journal qui fait foi. Un événement absent de ce catalogue ne produit
 * aucune notification : c'est volontaire, le journal peut porter des faits
 * purement techniques (`kyc.state_changed` brut) qui n'ont pas à déranger
 * l'acteur.
 */
export const DOMAIN_EVENT_NOTIFICATIONS: Record<string, NotificationSignal> = {
  KYC_SUBMITTED: {
    type: "dossier.updated",
    body: "Un conseiller examine votre dossier. Vous serez notifié de la décision.",
  },
  KYC_APPROVED: {
    type: "kyc.decision",
    body: "Votre dossier d'identité a été validé : vous pouvez poursuivre votre demande.",
  },
  KYC_REJECTED: {
    type: "kyc.decision",
    body: "Un conseiller vous recontacte pour régulariser votre dossier.",
  },
  DOCUMENT_REQUESTED: {
    type: "document.requested",
    body: "Déposez la pièce depuis votre espace emprunteur pour faire avancer votre dossier.",
  },
  APPLICATION_SUBMITTED: {
    type: "dossier.updated",
    body: "Votre dossier est transmis : un conseiller l'instruit désormais.",
  },
  APPLICATION_SUSPENDED: {
    type: "dossier.updated",
    body: "Votre dossier attend l'orientation de votre conseiller.",
  },
  DOCUMENTS_READY: {
    type: "dossier.updated",
    body: "Votre dossier est prêt : vous pouvez déposer les pièces justificatives.",
  },
  DUC_ACTIVATED: {
    type: "dossier.updated",
    body: "Votre dossier est activé : vous pouvez commencer votre demande de prêt.",
  },
  DUC_REFUSED: {
    type: "dossier.updated",
    body: "Votre dossier n'est pas encore activé : le motif est indiqué dans votre dossier.",
  },
  DOCUMENT_VALIDATED: {
    type: "document.validated",
    body: "Votre dossier progresse : cette pièce est définitivement retenue.",
  },
  DOCUMENT_REJECTED: {
    type: "document.rejected",
    body: "Une pièce n'a pas été retenue : le motif est indiqué dans votre dossier.",
  },
  DOCUMENT_UNDER_REVIEW: {
    type: "document.review",
    body: "Votre conseiller examine cette pièce. Consultez Mes pièces pour voir le motif.",
  },
  DOCUMENT_UPLOADED: {
    type: "document.uploaded",
    body: "Une pièce justificative attend maintenant la vérification de votre conseiller.",
  },
  COMMITTEE_DECISION: {
    type: "committee.decision",
    body: "Le comité de crédit a rendu sa décision sur votre dossier.",
  },
  LOAN_OFFER_ISSUED: {
    type: "loan.offer",
    body: "L'offre de prêt est consultable dans votre espace emprunteur.",
  },
  DISBURSEMENT_RELEASED: {
    type: "disbursement.released",
    body: "Le montant de votre prêt a été décaissé.",
  },
  PAYOFF_STATEMENT: {
    type: "payoff.statement",
    body: "Le décompte de solde de votre prêt est consultable dans votre espace.",
  },
  MAINLEVEE_READY: {
    type: "mainlevee.ready",
    body: "La mainlevée est prête et consultable dans votre espace emprunteur.",
  },
  DOSSIER_UPDATED: {
    type: "dossier.updated",
    body: "Votre dossier a progressé : consultez les pièces restantes.",
  },
  /**
   * L'affectation d'un dossier à un conseiller.
   *
   * C'est le seul signal du catalogue qui s'adresse à un **agent** : le
   * demandeur n'a rien à savoir de l'affectation interne, le conseiller
   * tout. Le destinataire est donc fourni explicitement — le dossier ne
   * désigne qu'un citoyen.
   */
  DOSSIER_ASSIGNED: {
    type: "dossier.assigned",
    body: "Un dossier vous est attribué : il est à instruire dans votre portefeuille.",
  },
};

/**
 * Notifie un acteur et, le cas échéant, l'envoie par courriel.
 *
 * Ne lève jamais : un échec de notification ne doit pas faire échouer
 * l'action métier qui l'a déclenchée. Le journal `public.dossier_events`
 * reste, lui, la preuve de l'événement.
 */
export async function notify(input: NotifyInput): Promise<NotificationDispatchResult> {
  try {
    const admin = getAdminClient();

    const row = {
      recipient_user_id: input.recipientUserId,
      type: input.type,
      title: input.title,
      body: input.body ?? null,
      dossier_id: input.dossierId ?? null,
      action_url: input.actionUrl ?? null,
      dedupe_key: input.dedupeKey ?? null,
    };

    // L'écriture est **idempotente** : la clé de fait est unique, et un fait
    // déjà signalé ne produit pas de doublon.
    const { error } = input.dedupeKey
      ? await admin
          .from("notifications")
          .upsert(row, { onConflict: "dedupe_key", ignoreDuplicates: true })
      : await admin.from("notifications").insert(row);

    if (error) {
      console.error("[notifications] écriture refusée :", error.message);
      return { notified: false, emailed: false };
    }

    let emailed = false;
    if (input.email) {
      // Le courriel est un canal **complémentaire** : son échec ne doit pas
      // faire perdre la notification in-app, qui est déjà écrite.
      try {
        const result = await notifyDomainEvent({
          eventType: input.email.eventType,
          dossierId: input.dossierId ?? null,
          citizenId: input.recipientUserId,
          recipientEmail: input.recipientEmail ?? null,
          payload: input.email.payload ?? {},
        });
        emailed = result?.status === "sent";
        if (!emailed) {
          console.error(
            "[notifications] courriel non envoyé :",
            result?.error ?? `aucun modèle pour ${input.email.eventType}`,
          );
        }
      } catch (error) {
        console.error("[notifications] envoi du courriel impossible :", error);
      }
    }

    return { notified: true, emailed };
  } catch (error) {
    console.error("[notifications] échec :", error);
    return { notified: false, emailed: false };
  }
}

/** Fait métier à traduire en signal. */
export interface BusinessEventInput {
  /** Type d'événement métier (`KYC_APPROVED`, `DOCUMENT_UPLOADED`, …). */
  eventType: string;
  /** Dossier concerné, s'il y en a un. */
  dossierId?: string | null;
  /** Destinataire explicite ; à défaut, le citoyen du dossier. */
  recipientUserId?: string | null;
  /** Adresse du destinataire — résolue si absente. */
  recipientEmail?: string | null;
  /** Détails du fait métier (nom de pièce, motif, montant…). */
  payload?: Record<string, unknown>;
  /** Précision affichée, si le catalogue n'en fournit pas. */
  body?: string | null;
  /** Lien proposé à l'utilisateur ; par défaut, son espace. */
  actionUrl?: string | null;
}

/**
 * Résout le citoyen d'un dossier.
 *
 * `dossiers.citizen_id` référence `public.actors`, dont `id` est
 * l'identifiant du compte `auth.users` : c'est donc bien l'identifiant
 * attendu par `notifications.recipient_user_id`.
 */
async function resolveDossierCitizen(dossierId: string): Promise<string | null> {
  try {
    const admin = getAdminClient();
    const { data } = await admin
      .from("dossiers")
      .select("citizen_id")
      .eq("id", dossierId)
      .is("deleted_at", null)
      .maybeSingle();

    return (data?.citizen_id as string | null) ?? null;
  } catch {
    return null;
  }
}

/**
 * Traduit un fait métier en signal adressé.
 *
 * C'est le **point d'entrée unique** du produit : toute action serveur qui
 * produit un fait important appelle cette fonction, et la notification in-app
 * comme le courriel en découlent. Les deux canaux partagent le même
 * destinataire, le même dossier et la même charge utile.
 *
 * Ne lève jamais : l'action métier ne doit pas échouer parce qu'une
 * notification n'a pas pu être écrite.
 */
async function dispatchBusinessEvent(
  input: BusinessEventInput,
): Promise<NotificationDispatchResult> {
  try {
    const signal = DOMAIN_EVENT_NOTIFICATIONS[input.eventType];
    if (!signal) return { notified: false, emailed: false };

    const dossierId = input.dossierId ?? null;
    const recipientUserId =
      input.recipientUserId ?? (dossierId ? await resolveDossierCitizen(dossierId) : null);
    if (!recipientUserId) return { notified: false, emailed: false };

    const hasEmail = Boolean(DOMAIN_EVENT_TEMPLATES[input.eventType]);

    // La clé de fait est **dérivée** du fait et de son destinataire : les deux
    // chemins de signalisation — l'action serveur et le relais de la base —
    // tombent sur la même clé, et le fait n'est donc notifié qu'une fois.
    const dedupeKey = factKey({
      eventType: input.eventType,
      dossierId,
      recipientUserId,
      payload: input.payload ?? {},
    });

    return await notify({
      recipientUserId,
      recipientEmail: input.recipientEmail ?? null,
      type: signal.type,
      title: eventLabel(input.eventType),
      body: input.body ?? signal.body ?? null,
      dossierId,
      dedupeKey,
      // Lien **relatif** : la cloche le rend par un `Link` Next.js.
      actionUrl: input.actionUrl ?? (dossierId ? "/portail-client" : null),
      email: hasEmail
        ? { eventType: input.eventType, payload: input.payload ?? {} }
        : null,
    });
  } catch (error) {
    console.error("[notifications] dispatch impossible :", error);
    return { notified: false, emailed: false };
  }
}

/** Fait métier à signaler ; conserve l'interface booléenne historique. */
export async function notifyBusinessEvent(input: BusinessEventInput): Promise<boolean> {
  return (await dispatchBusinessEvent(input)).notified;
}

/**
 * Traite une enveloppe d'événement reçue du relais base de données.
 *
 * Deux sources sont comprises :
 * - `citizen_profiles` : création d'un profil → message de bienvenue (par
 *   courriel seulement : le compte vient d'être créé, l'espace n'est pas
 *   encore ouvert) ;
 * - `dossier_events` : fait métier daté → notification in-app et courriel.
 */
export async function handleBusinessEventEnvelope(
  envelope: DomainEventEnvelope,
): Promise<{ notified: boolean; emailed: boolean }> {
  const row = envelope.row ?? {};
  const source = envelope.source ?? "";

  if (source === "citizen_profiles") {
    const citizenId = typeof row.id === "string" ? row.id : null;
    const email = typeof row.email === "string" ? row.email : null;
    const fullName = typeof row.full_name === "string" ? row.full_name : null;

    if (!email) return { notified: false, emailed: false };

    const { prenom, nom } = splitName(fullName);
    const result = await sendTemplatedEmail({
      templateCode: DOMAIN_EVENT_TEMPLATES.PROFILE_CREATED,
      to: email,
      recipientUserId: citizenId,
      variables: {
        prenom,
        nom,
        email,
        date: formatDate(new Date()),
        lien: `${getSiteUrl()}/portail-client`,
      },
      idempotencyKey: `PROFILE_CREATED:${citizenId ?? email}`,
    });

    return { notified: false, emailed: result.status === "sent" };
  }

  const eventType =
    envelope.event_type ?? (typeof row.event_type === "string" ? row.event_type : "");
  if (!eventType) return { notified: false, emailed: false };

  const dossierId =
    typeof row.dossier_id === "string"
      ? row.dossier_id
      : typeof row.dossierId === "string"
        ? row.dossierId
        : null;

  const payload =
    row.payload && typeof row.payload === "object" && !Array.isArray(row.payload)
      ? (row.payload as Record<string, unknown>)
      : {};

  const eventPayload =
    typeof row.id === "string" ? { ...payload, event_id: row.id } : payload;
  return dispatchBusinessEvent({ eventType, dossierId, payload: eventPayload });
}
