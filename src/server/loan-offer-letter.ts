import "server-only";

import { readFile } from "node:fs/promises";
import { join } from "node:path";

export type OfferLetterFields = {
  lenderName: string;
  lenderAddress: string;
  lenderContact: string;
  borrowerAddress: string;
  city: string;
  requestDate: string;
  reference: string;
  amount: number;
  durationYears: number;
  rate: number;
  monthlyPayment: number;
  firstDueDate: string;
  guarantees: string;
  additionalDocuments: string;
  validUntil: string;
  signatureDeadline: string;
  adviserName: string;
  adviserPhone: string;
  adviserEmail: string;
  signatoryName: string;
  signatoryTitle: string;
  borrowerName: string;
};

const money = (value: number) => `${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(value)} FCFA`;
const date = (value: string) => {
  if (!value) return "À compter du déblocage des fonds";
  const parsed = new Date(`${value.slice(0, 10)}T12:00:00`);
  return Number.isNaN(parsed.getTime()) ? value : new Intl.DateTimeFormat("fr-FR", { dateStyle: "long" }).format(parsed);
};

export async function renderOfferLetter(fields: OfferLetterFields): Promise<Uint8Array> {
  const template = await readFile(join(process.cwd(), "Modele_lettre_notification_accord_pret.md"), "utf8");
  const values: Record<string, string> = {
    "[Nom de l'organisme / Prêteur]": fields.lenderName,
    "[Adresse complète]": fields.lenderAddress,
    "[Téléphone / Adresse e-mail]": fields.lenderContact,
    "[Prénom et Nom de l'emprunteur / Dénomination sociale]": fields.borrowerName,
    "[Adresse de l'emprunteur]": fields.borrowerAddress,
    "[Ville]": fields.city,
    "[DATE_TODAY]": date(new Date().toISOString()),
    "[Référence du dossier]": fields.reference,
    "[Date de la demande]": date(fields.requestDate),
    "[Montant et devise, ex. : 5 000 000 FCFA / 10 000 €]": money(fields.amount),
    "[Nombre de mois ou d'années]": `${fields.durationYears} ans`,
    "[Taux annuel, fixe ou variable]": String(fields.rate),
    "[Montant par mensualité / trimestre]": `${money(fields.monthlyPayment)} par mois`,
    "[Date ou « à compter du déblocage des fonds »]": date(fields.firstDueDate),
    "[Préciser les garanties exigées, assurance emprunteur, caution, etc.]": fields.guarantees,
    "[Liste des documents à fournir avant signature ou déblocage, le cas échéant]": fields.additionalDocuments || "Aucune pièce complémentaire demandée",
    "[Date limite]": date(fields.validUntil),
    "[Prénom et Nom du conseiller]": fields.adviserName,
    "[Numéro de téléphone]": fields.adviserPhone,
    "[Adresse e-mail]": fields.adviserEmail,
    "[Signature]": "Signature",
    "[Prénom et Nom du signataire]": fields.signatoryName,
    "[Fonction / Titre]": fields.signatoryTitle,
  };
  let datePlaceholderCount = 0;
  const lines = template
    .split(/\r?\n/)
    .map((line) => line.replaceAll("[Date]", () => {
      datePlaceholderCount += 1;
      return datePlaceholderCount === 1 ? "[DATE_TODAY]" : date(fields.signatureDeadline);
    }))
    .map((line) => line.replace(/\*\*/g, "").replace(/^##?\s*/, "").replace(/^-\s*/, "• "))
    .filter((line) => line.trim().length > 0)
    .flatMap((line) => {
      let rendered = line;
      for (const [token, value] of Object.entries(values)) rendered = rendered.replaceAll(token, value);
      return wrap(rendered, 88);
    });
  return makePdf(lines);
}

function wrap(input: string, width: number): string[] {
  const words = input.split(/\s+/);
  const result: string[] = [];
  let line = "";
  for (const word of words) {
    if (line && `${line} ${word}`.length > width) { result.push(line); line = word; }
    else line = line ? `${line} ${word}` : word;
  }
  if (line) result.push(line);
  return result;
}

function pdfText(value: string): string {
  return [...value].map((char) => {
    const byte = char.codePointAt(0) ?? 63;
    if (char === "\\" || char === "(" || char === ")") return `\\${char}`;
    if (byte > 255 || byte < 32) return "?";
    return byte > 126 ? `\\${byte.toString(8).padStart(3, "0")}` : char;
  }).join("");
}

function makePdf(lines: string[]): Uint8Array {
  const pages: string[][] = [];
  for (let i = 0; i < lines.length; i += 48) pages.push(lines.slice(i, i + 48));
  const objects: string[] = [];
  const pageIds = pages.map((_, i) => 4 + i * 2);
  objects.push("<< /Type /Catalog /Pages 2 0 R >>");
  objects.push(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`);
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  pages.forEach((page, index) => {
    const pageId = pageIds[index];
    const streamId = pageId + 1;
    const commands = ["BT", "/F1 10 Tf", "50 790 Td", "14 TL", ...page.flatMap((line) => [`(${pdfText(line)}) Tj`, "T*"]), "ET"].join("\n");
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${streamId} 0 R >>`);
    objects.push(`<< /Length ${new TextEncoder().encode(commands).length} >>\nstream\n${commands}\nendstream`);
  });
  let output = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(new TextEncoder().encode(output).length);
    output += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = new TextEncoder().encode(output).length;
  output += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) output += `${String(offset).padStart(10, "0")} 00000 n \n`;
  output += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(output);
}
