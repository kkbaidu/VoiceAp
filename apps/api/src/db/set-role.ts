/**
 * Make someone a moderator (or admin, or back to member) of a community.
 *   pnpm mod:role <handle> <member|moderator|admin> [community=ug]
 * They must already be a verified member. The change is audit-logged.
 */
import { createSql } from "./client.js";
import { audit } from "../lib/safety.js";

const [handle, role, slug = "ug"] = process.argv.slice(2);
if (!handle || !["member", "moderator", "admin"].includes(role ?? "")) {
  console.error("Usage: pnpm mod:role <handle> <member|moderator|admin> [community=ug]");
  process.exit(1);
}
const sql = createSql(process.env.DATABASE_URL!);
try {
  const [m] = await sql<{ id: string; role: string; user_id: string }[]>`
    SELECT m.id, m.role, m.user_id FROM memberships m
    JOIN profiles p ON p.user_id = m.user_id JOIN communities c ON c.id = m.community_id
    WHERE p.handle = ${handle.replace(/^@/, "")} AND c.slug = ${slug} AND m.status = 'active'`;
  if (!m) {
    console.error(`@${handle} isn't an active member of ${slug}.`);
    process.exitCode = 1;
  } else {
    await sql`UPDATE memberships SET role = ${role!} WHERE id = ${m.id}`;
    await audit(sql, { actorId: null, action: "membership.role_changed", entityType: "membership", entityId: m.id,
                       before: { role: m.role }, after: { role, by: "cli" }, now: new Date() });
    console.log(`@${handle.replace(/^@/, "")} is now ${role} of ${slug} (was ${m.role}).`);
  }
} finally {
  await sql.end();
}
