/**
 * The disclaimer over rider notes (product spec 8.4), as the ⓘ on the unit page and `/methodology`
 * read it. The last sentence is left out while no contact address is set.
 */
export function notesDisclaimer(contactAddress: string): string {
  const text =
    "Riders write these notes. We do not check them before they appear, and they may be wrong. " +
    "We do not show who wrote them. Flag a note that names or describes a person, or is abusive.";
  return contactAddress ? `${text} No account? Write to ${contactAddress}.` : text;
}
