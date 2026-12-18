/**
 * Seeds the University of Ghana community, its email domains and rules.
 * Safe to run repeatedly.
 * Before launch: confirm UG's current student/staff email domains (docs/06).
 */
import { createSql, type Sql } from "./client.js";
import { newId } from "../lib/ids.js";

/** Title, body, and whether breaking it means a ban at once. */
const UG_RULES: [string, string, boolean?][] = [
  ["Be real", "One person, one account. Don't pretend to be someone else, an office or an organisation."],
  ["Debate ideas, not people", "No harassment, bullying, threats or hate based on identity."],
  ["Respect privacy", "No phone numbers, addresses, private chats or photos of people without consent."],
  ["Raise issues, don't accuse", "Call out problems with offices and services. Take accusations against named people to the proper channels."],
  ["Zero tolerance for child sexual content", "It is removed, the account is banned and it is reported to the authorities.", true],
  ["No exam leaks or academic fraud", "No leaked papers, cheating services or fake results."],
  ["No spam, scams or fake official notices", "Don't mislead people about who you are or where information comes from."],
  ["No incitement to violence", "Don't encourage violence or illegal activity."],
  ["Keep it legal", "Follow Ghanaian law."],
];

export async function seed(sql: Sql): Promise<void> {
  await sql.begin(async (tx) => {
    const [ug] = await tx<{ id: string }[]>`
      INSERT INTO communities (id, slug, name, short_name, kind, status, theme)
      VALUES (${newId()}, 'ug', 'University of Ghana', 'UG', 'university', 'pilot',
              ${tx.json({ primary: "#2F4A75", accent: "#B79A64" })})
      ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
      RETURNING id`;
    const id = ug!.id;
    for (const [domain, affiliation] of [["st.ug.edu.gh", "student"], ["ug.edu.gh", "staff"]] as const) {
      await tx`
        INSERT INTO community_domains (id, community_id, domain, default_affiliation, membership_valid_days)
        VALUES (${newId()}, ${id}, ${domain}, ${affiliation}, 365)
        ON CONFLICT (domain) DO NOTHING`;
    }
    for (const [i, [title, body, banAtOnce = false]] of UG_RULES.entries()) {
      await tx`
        INSERT INTO community_rules (id, community_id, position, title, body, ban_at_once)
        VALUES (${newId()}, ${id}, ${i + 1}, ${title}, ${body}, ${banAtOnce})
        ON CONFLICT (community_id, position) DO UPDATE SET title = EXCLUDED.title, body = EXCLUDED.body, ban_at_once = EXCLUDED.ban_at_once`;
    }
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const sql = createSql(process.env.DATABASE_URL ?? "");
  seed(sql)
    .then(() => console.log("seeded: University of Ghana (slug 'ug')"))
    .catch((err) => { console.error(err); process.exitCode = 1; })
    .finally(() => sql.end());
}
