import { contactKey, type BatchMove, type Contact, type ContactFailure } from "../shared/types";

export function selectionActionState({ loading, contacts, labelFailures, batch, accountCount, labelAccounts }: {
  loading: boolean; contacts: Contact[]; labelFailures: ContactFailure[];
  batch?: BatchMove; accountCount: number; labelAccounts: string[];
}) {
  let labelsReason = "", moveReason = "";
  if (loading) return { labelsReason: "Kontakte und Labels werden aktualisiert.", moveReason: "Kontakte und Labels werden aktualisiert." };
  if (contacts.some((c) => labelFailures.some((f) => !f.accountId || f.accountId === c.accountId)))
    labelsReason = "Labels eines ausgewählten Kontos konnten nicht geladen werden. Bitte aktualisieren.";
  if (batch?.status === "running") labelsReason ||= "Eine Sammelverschiebung läuft. Bitte warten oder den Fortschritt öffnen.";
  if (batch?.status === "paused") {
    const pending = new Set(batch.items.filter((i) => i.status !== "moved").map(contactKey));
    if (contacts.some((c) => pending.has(contactKey(c))))
      labelsReason ||= "Die Auswahl enthält Kontakte der pausierten Sammelverschiebung. Im Fortschritt zuerst fortsetzen oder den Rest abbrechen.";
  }
  if (batch && (batch.status === "running" || batch.status === "paused"))
    moveReason = batch.status === "paused" ? "Eine Sammelverschiebung ist pausiert. Im Fortschritt zuerst fortsetzen oder den Rest abbrechen." : "Eine Sammelverschiebung läuft. Neue Verschiebungen sind danach möglich.";
  else if (accountCount < 2) moveReason = "Zum Verschieben bitte ein zweites Google-Konto verbinden.";
  else if (labelFailures.some((f) => !f.accountId || labelAccounts.includes(f.accountId)))
    moveReason = "Die Labels dieses Kontos konnten nicht geladen werden. Bitte aktualisieren.";
  return { labelsReason, moveReason };
}
