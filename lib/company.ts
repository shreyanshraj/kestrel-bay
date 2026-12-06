// Who the app is for, in one place: the names and details used in greetings, emails and advice.
// Safe to import from the browser (no secrets, nothing from the database).

export const COMPANY = {
  name: "Kestrel Bay Seafood",
  /** The buyer the app is built for: greets her, signs her emails, labels her notes. */
  buyer: { name: "Dana Okafor", firstName: "Dana", title: "VP Purchasing" },
  /** Who to tell when an item will be short. */
  salesTeam: "Marco’s team",
  /** The business's own time zone, for real timestamps ("You emailed them on Dec 3"). */
  timeZone: "America/New_York",
} as const;

/** Suppliers whose orders ship by ocean container: the order sheet reminds Dana to fill one. */
export const CONTAINER_SUPPLIERS: readonly string[] = ["BXE"];

/** "Thank you,\nDana Okafor\nVP Purchasing, Kestrel Bay Seafood" */
export function signature(): string {
  const b = COMPANY.buyer;
  return ["Thank you,", b.name, `${b.title}, ${COMPANY.name}`].join("\n");
}
