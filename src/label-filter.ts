import { labelKey, type Contact, type ContactLabel } from "../shared/types";

// A virtual filter key, separate from Google label names and resource identities.
export const UNLABELED_FILTER = "filter:without-user-label";
export function contactsWithoutLabels(contacts: Contact[], labels: ContactLabel[], accountId = "") {
  const userLabels = new Set(labels.map(labelKey));
  return contacts.filter((c) => (!accountId || c.accountId === accountId) &&
    !c.person.memberships?.some((m) => {
      const resource = m.contactGroupMembership?.contactGroupResourceName;
      return !!resource && userLabels.has(`${c.accountId}:${resource}`);
    }));
}
