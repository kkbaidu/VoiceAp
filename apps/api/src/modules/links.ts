import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Ctx } from "../app.js";
import { ApiError } from "../lib/errors.js";
import { fetchLinks, firstLink, saveLink } from "../lib/links.js";
import { signMediaLinks } from "../lib/media.js";
import { parse } from "../lib/validate.js";

const HOUR = 3_600_000;
const PER_HOUR = 60;

export function linkRoutes(app: FastifyInstance, ctx: Ctx) {
  const { sql } = ctx;
  const recent = new Map<string, number[]>();

  /** Each server counts its own: this only stops one person making us fetch pages non-stop. */
  function requireUnderLimit(userId: string) {
    const since = ctx.now().getTime() - HOUR;
    for (const [id, times] of recent) if (times.at(-1)! <= since) recent.delete(id);
    const mine = (recent.get(userId) ?? []).filter((t) => t > since);
    if (mine.length >= PER_HOUR) throw new ApiError(429, "rate_limited", "You've previewed a lot of links. Try again later.");
    recent.set(userId, [...mine, ctx.now().getTime()]);
  }

  // The card for a link while someone is writing, so they see what others will. `data` is null if there's nothing to show.
  app.post("/links/preview", async (req) => {
    const userId = await ctx.requireUser(req);
    const { url } = parse(z.object({ url: z.string().min(1).max(300) }), req.body);
    const [member] = await sql`
      SELECT 1 FROM memberships WHERE user_id = ${userId} AND status = 'active' AND (expires_at IS NULL OR expires_at > ${ctx.now()}) LIMIT 1`;
    if (!member) throw new ApiError(403, "membership_required", "Verify that you belong to a community first.");
    const clean = firstLink(url);
    if (!clean) return { data: null };
    requireUnderLimit(userId);
    const id = await saveLink(sql, clean, ctx.now());
    await fetchLinks(ctx, ctx.now(), id);
    const [link] = await sql`
      SELECT url, host, title, description, '/v1/media/' || image_key || '/link' AS "imageUrl" FROM links WHERE id = ${id} AND title IS NOT NULL`;
    // Not on a voice yet, so the picture needs a signed link.
    return { data: link ? signMediaLinks(ctx.config.JWT_SECRET, link, ctx.now()) : null };
  });
}
