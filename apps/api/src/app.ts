import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import type { Config } from "./config.js";
import type { Sql } from "./db/client.js";
import type { Mailer } from "./lib/mailer.js";
import type { Storage } from "./lib/storage.js";
import { webFetcher, type WebFetcher } from "./lib/web.js";
import { ApiError } from "./lib/errors.js";
import { verifyAccessToken } from "./lib/tokens.js";
import { authRoutes } from "./modules/auth.js";
import { communityRoutes } from "./modules/communities.js";
import { postRoutes } from "./modules/posts.js";
import { userRoutes } from "./modules/users.js";
import { exploreRoutes } from "./modules/explore.js";
import { notificationRoutes } from "./modules/notifications.js";
import { safetyRoutes } from "./modules/safety.js";
import { moderationRoutes } from "./modules/moderation.js";
import { appealRoutes } from "./modules/appeals.js";
import { searchRoutes } from "./modules/search.js";
import { mediaRoutes } from "./modules/media.js";
import { sharePages, shareRoutes } from "./modules/share.js";
import { accountRoutes } from "./modules/accounts.js";
import { exportRoutes } from "./modules/export.js";
import { screeningRoutes } from "./modules/screening.js";
import { linkRoutes } from "./modules/links.js";
import { forYouRoutes } from "./modules/foryou.js";
import { moderatorCodeRoutes } from "./modules/moderator-code.js";
import { findModerator } from "./lib/moderators.js";
import { moderateWeb } from "./modules/moderate-web.js";
import { findWebSession, webToken } from "./lib/web-session.js";

export interface Deps {
  config: Config;
  sql: Sql;
  mailer: Mailer;
  storage: Storage;
  /** Fetches linked pages. Replaced in tests. */
  web?: WebFetcher;
  /** Overridable clock for tests. */
  now?: () => Date;
}

export interface Ctx extends Required<Deps> {
  /** The signed-in user's id, or a 401. */
  requireUser(req: FastifyRequest): Promise<string>;
  /** The signed-in user and the login session they are using, or a 401. */
  requireSession(req: FastifyRequest): Promise<{ userId: string; sessionId: string }>;
  /** The signed-in user's id, or null when no token was sent. */
  optionalUser(req: FastifyRequest): Promise<string | null>;
}

/**
 * Moderator endpoints. A web session works only on these; an app session only once its phone is confirmed with a code.
 * Any new endpoint that gives moderator powers must start with one of these paths.
 */
const MOD_ROUTES = /^\/v1\/(communities\/:slug\/)?mod\//;

export function buildApp(deps: Deps): FastifyInstance {
  const app = Fastify({
    logger: process.env.NODE_ENV === "test" ? false : { redact: ["req.headers.authorization", "req.headers.cookie", "req.body.password", "req.body.code"] },
    bodyLimit: 64 * 1024,
    trustProxy: deps.config.TRUSTED_PROXIES ?? false,
  });

  const ctx: Ctx = {
    now: () => new Date(),
    web: webFetcher(),
    ...deps,
    async requireSession(req) {
      const forModerators = MOD_ROUTES.test(req.routeOptions.url ?? "");
      const header = req.headers.authorization;
      if (!header) {
        const token = forModerators ? webToken(deps.config, req) : null;
        const session = token && await findWebSession(deps.sql, token, ctx.now());
        if (!session) throw new ApiError(401, "unauthenticated", "Sign in to continue.");
        return { userId: session.userId, sessionId: session.sessionId };
      }
      const [scheme, token] = header.split(" ");
      if (scheme !== "Bearer" || !token) throw new ApiError(401, "unauthenticated", "Sign in to continue.");
      let session: { userId: string; sessionId: string; confirmed: boolean };
      try {
        const { userId, sessionId } = await verifyAccessToken(deps.config.JWT_SECRET, token);
        const [row] = await deps.sql<{ confirmed: boolean }[]>`
          SELECT s.mod_confirmed_at IS NOT NULL AS confirmed FROM sessions s JOIN users u ON u.id = s.user_id
          WHERE s.id = ${sessionId} AND s.user_id = ${userId} AND s.revoked_at IS NULL AND u.status = 'active'`;
        if (!row) throw new Error("session gone");
        session = { userId, sessionId, confirmed: row.confirmed };
      } catch {
        throw new ApiError(401, "unauthenticated", "Your session has expired. Sign in again.");
      }
      // Everyone else goes on to the usual "only moderators" answer.
      if (forModerators && !session.confirmed && await findModerator(deps.sql, session.userId, ctx.now())) {
        throw new ApiError(403, "moderator_code_required", "Confirm this phone with a code before using moderator tools.");
      }
      return { userId: session.userId, sessionId: session.sessionId };
    },
    async optionalUser(req) {
      return req.headers.authorization ? (await ctx.requireSession(req)).userId : null;
    },
    async requireUser(req) {
      return (await ctx.requireSession(req)).userId;
    },
  };

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ApiError) {
      return reply.status(err.status).send({ error: { code: err.code, message: err.message, details: err.details } });
    }
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status < 500) {
      // Fastify's own client errors (bad JSON, body too large…)
      return reply.status(status).send({ error: { code: "validation_failed", message: (err as Error).message } });
    }
    req.log.error(err);
    return reply.status(500).send({ error: { code: "internal_error", message: "Something went wrong on our side." } });
  });

  app.setNotFoundHandler((_req, reply) =>
    reply.status(404).send({ error: { code: "not_found", message: "No such endpoint." } }),
  );

  app.get("/health", async () => ({ ok: true }));

  sharePages(app, ctx);
  moderateWeb(app, ctx);

  app.register(async (v1) => {
    authRoutes(v1, ctx);
    accountRoutes(v1, ctx);
    exportRoutes(v1, ctx);
    communityRoutes(v1, ctx);
    postRoutes(v1, ctx);
    userRoutes(v1, ctx);
    exploreRoutes(v1, ctx);
    notificationRoutes(v1, ctx);
    safetyRoutes(v1, ctx);
    moderationRoutes(v1, ctx);
    screeningRoutes(v1, ctx);
    moderatorCodeRoutes(v1, ctx);
    appealRoutes(v1, ctx);
    searchRoutes(v1, ctx);
    mediaRoutes(v1, ctx);
    forYouRoutes(v1, ctx);
    linkRoutes(v1, ctx);
    shareRoutes(v1, ctx);
  }, { prefix: "/v1" });

  return app;
}
