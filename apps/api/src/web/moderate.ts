/**
 * The web page for moderators (ADR-0019), in plain DOM code. The server bundles it as /moderate/app.js.
 * Everything people wrote goes in as text, never as HTML; the page's security policy blocks the rest.
 */
import {
  HOURS_LABEL, SCREEN_REASONS, SUSPENSION_HOURS, actionLabel, agoText, caseSources, choiceLabel, choicesFor, confirmAppeal, confirmDecision,
  decisionInput, decisionProblem, lookingLabel, postStateLabel, priority, reasonLabel, reportsLabel, stepLabel, stepReason, suggestionFor, timeAgo,
  type AppealSummary, type CaseDetail, type CaseSummary, type DecisionDraft, type PostLink, type PostMedia, type ProfilePhoto, type ScreenReason,
} from "@voiceap/shared/moderation";

// ── Small tools ─────────────────────────────────────────────────────────────
type Child = Node | string | null | undefined | false;
type Props = Record<string, string | number | boolean | null | undefined | ((e: Event) => void)>;

/** Make an element. `onClick` style names add listeners; everything else is an attribute. */
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v === true) el.setAttribute(k, "");
    else if (v !== false && v !== null && v !== undefined) el.setAttribute(k, String(v));
  }
  el.append(...children.filter((c): c is Node | string => c !== null && c !== undefined && c !== false));
  return el;
}

class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
const message = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method, cache: "no-store", credentials: "same-origin",
    headers: { "x-voiceap-web": "1", ...(body === undefined ? {} : { "content-type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = res.status === 204 ? null : await res.json().catch(() => null);
  if (res.ok) return json?.data as T;
  if (res.status === 401 && me) signedOut("You were signed out. Sign in again.");
  throw new ApiError(res.status, json?.error?.message ?? "Something went wrong on our side.");
}

const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
const time = (iso: string, text = agoText(iso)) => h("time", { datetime: iso, title: when(iso) }, text);

// ── State ───────────────────────────────────────────────────────────────────
interface Me { handle: string; displayName: string; communities: { slug: string; shortName: string }[]; expiresAt: string; trusted: boolean }
/** The password was right; now the code we emailed. */
interface CodeStep { ticket: string; sentTo: string; expiresAt: string }
interface Term { id: string; phrase: string; reason: ScreenReason }
type Tab = "open" | "appeals" | "resolved" | "words";
const TABS: Record<Tab, string> = { open: "To review", appeals: "Appeals", resolved: "Resolved", words: "Words to watch" };

let me: Me | null = null;
/** Whose drafts these are. Kept if the same person signs back in. */
let draftsOf: string | null = null;
const drafts = new Map<string, DecisionDraft>();
const appealDrafts = new Map<string, { userMessage: string; note: string }>();
const lists: { open: CaseSummary[] | null; appeals: AppealSummary[] | null; resolved: CaseSummary[] | null } = { open: null, appeals: null, resolved: null };

const app = document.getElementById("app")!;
const community = () => `/v1/communities/${me!.communities[0]!.slug}/mod`;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
function route(): { tab: Tab; id: string | null } {
  const [tab, id] = location.hash.replace(/^#\//, "").split("/");
  return { tab: tab && Object.hasOwn(TABS, tab) ? (tab as Tab) : "open", id: id && UUID.test(id) ? id : null };
}

// ── Signing in and out ──────────────────────────────────────────────────────
// A shared computer left alone signs out by itself. The time is shared between tabs and survives a reload.
const IDLE_MS = 30 * 60_000;
const ACTIVE_KEY = "voiceap-web-active";
let lastActive = 0;
const isIdle = () => Date.now() - Math.max(lastActive, Number(localStorage.getItem(ACTIVE_KEY)) || 0) > IDLE_MS;
function active() {
  if (Date.now() - lastActive < 5_000) return;
  if (me && isIdle()) { void signOut("You were signed out after 30 minutes without activity."); return; }
  lastActive = Date.now();
  localStorage.setItem(ACTIVE_KEY, String(lastActive));
}
for (const e of ["pointerdown", "pointermove", "keydown", "wheel"]) addEventListener(e, active, { passive: true });

function forgetLists() { lists.open = lists.appeals = lists.resolved = null; }

/** Show the sign-in page. Whatever was on screen is gone. */
function signedOut(why?: string) {
  me = null;
  forgetLists();
  document.querySelector("dialog")?.remove();
  showSignIn(why);
}

async function signOut(why?: string, forget = false) {
  drafts.clear();
  appealDrafts.clear();
  signedOut(why);
  await api("DELETE", `/moderate/session${forget ? "?forget=true" : ""}`).catch(() => showSignIn("Couldn't reach VoiceAp to sign you out. Check your connection, then close this browser."));
}

function showSignIn(why?: string) {
  document.title = "Moderation · VoiceAp";
  const error = h("p", { class: "error", role: "alert", hidden: !why }, why ?? "");
  const email = h("input", { type: "email", id: "email", autocomplete: "username", required: true });
  const password = h("input", { type: "password", id: "password", autocomplete: "current-password", required: true });
  const button = h("button", { class: "button", type: "submit" }, "Sign in");
  app.replaceChildren(h("main", { class: "signin" },
    h("p", { class: "brand" }, "VoiceAp ", h("b", {}, "UG")),
    h("h1", {}, "Sign in to moderate"),
    error,
    h("form", { class: "form", onSubmit: async (e) => {
      e.preventDefault();
      button.disabled = true;
      error.hidden = true;
      try {
        const credentials = { email: email.value, password: password.value };
        const next = await api<Me | CodeStep>("POST", "/moderate/session", credentials);
        if ("ticket" in next) showCode(next, credentials);
        else welcome(next);
      } catch (err) {
        error.textContent = message(err, "Couldn't reach VoiceAp. Check your connection.");
        error.hidden = false;
        button.disabled = false;
      }
    } },
      h("div", {}, h("label", { for: "email" }, "Email"), email),
      h("div", {}, h("label", { for: "password" }, "Password"), password),
      h("div", {}, button)),
    h("p", { class: "muted" }, "Use the email and password you use in the app. We'll send a code to your UG email. You'll be signed out after 8 hours, or 30 minutes without activity."),
  ));
  email.focus();
}

function welcome(who: Me) {
  lastActive = Date.now();
  localStorage.setItem(ACTIVE_KEY, String(lastActive));
  enter(who);
}

/** The second step. The password stays in memory only, to ask for another code. */
function showCode(step: CodeStep, credentials: { email: string; password: string }) {
  const note = h("p", { class: "note", role: "status", hidden: true }, "We sent a new code.");
  const error = h("p", { class: "error", role: "alert", hidden: true });
  const fail = (e: unknown) => { note.hidden = true; error.textContent = message(e, "Couldn't reach VoiceAp. Check your connection."); error.hidden = false; };
  const code = h("input", { type: "text", id: "code", class: "code", inputmode: "numeric", autocomplete: "one-time-code", maxlength: 6, required: true, pattern: "[0-9]{6}", title: "6 digits" });
  const trust = h("input", { type: "checkbox", id: "trust" });
  const button = h("button", { class: "button", type: "submit" }, "Sign in");
  const again = h("button", { class: "link", type: "button", onClick: async () => {
    again.disabled = true;
    error.hidden = note.hidden = true;
    try {
      const next = await api<Me | CodeStep>("POST", "/moderate/session", credentials);
      if (!("ticket" in next)) { welcome(next); return; }
      step = next;
      note.hidden = false;
      code.value = "";
      code.focus();
    } catch (e) { fail(e); }
    again.disabled = false;
  } }, "Send a new code");
  app.replaceChildren(h("main", { class: "signin" },
    h("p", { class: "brand" }, "VoiceAp ", h("b", {}, "UG")),
    h("h1", {}, "Check your email"),
    h("p", {}, "We sent a 6-digit code to ", h("strong", {}, step.sentTo), ". It works for 10 minutes."),
    note, error,
    h("form", { class: "form", onSubmit: async (e) => {
      e.preventDefault();
      button.disabled = true;
      error.hidden = true;
      try {
        welcome(await api<Me>("POST", "/moderate/session/code", { ticket: step.ticket, code: code.value, trust: trust.checked }));
      } catch (err) {
        fail(err);
        button.disabled = false;
        code.select();
      }
    } },
      h("div", {}, h("label", { for: "code" }, "Code"), code),
      h("div", {},
        h("label", { class: "check", for: "trust" }, trust, "Trust this computer for 30 days"),
        h("p", { class: "muted" }, "Only on your own computer. You'll still need your password.")),
      h("div", { class: "actions" }, button, again)),
    h("p", {}, h("button", { class: "link flush", type: "button", onClick: () => showSignIn() }, "‹ Use another account")),
  ));
  code.focus();
}

// ── The desk ────────────────────────────────────────────────────────────────
let parts: { nav: HTMLElement; offline: HTMLElement; panes: HTMLElement; list: HTMLElement; detail: HTMLElement };
/** Goes up whenever another page is opened, so a slow answer for the last one is dropped. */
let visit = 0;
let refreshDetail: (() => Promise<void>) | null = null;

function enter(who: Me) {
  if (draftsOf !== who.handle) { drafts.clear(); appealDrafts.clear(); }
  me = who;
  draftsOf = who.handle;
  parts = {
    nav: h("nav", { "aria-label": "Queues" }),
    offline: h("p", { class: "offline", role: "status", hidden: true }, "Can't reach VoiceAp. Trying again…"),
    list: h("section", { class: "list", "aria-label": "Queue" }),
    detail: h("main", { class: "detail" }),
    panes: h("div", { class: "panes" }),
  };
  parts.panes.append(parts.list, parts.detail);
  app.replaceChildren(h("div", { class: "desk" },
    h("header", { class: "bar" },
      h("span", { class: "brand" }, "VoiceAp ", h("b", {}, who.communities[0]!.shortName)),
      parts.nav,
      h("div", { class: "who" }, h("span", { class: "muted" }, `@${who.handle}`), who.trusted && h("button", { class: "link", type: "button", onClick: () => void signOut("This computer will ask for a code next time.", true) }, "Forget this computer"),
        h("button", { class: "link", type: "button", onClick: () => void signOut() }, "Sign out"))),
    parts.offline, parts.panes));
  open();
}

/** Show what the address says. */
function open() {
  if (!me) return;
  const { tab, id } = route();
  visit++;
  refreshDetail = null;
  parts.panes.className = `panes${id ? " has-detail" : ""}${tab === "words" ? " words-only" : ""}`;
  parts.detail.scrollTop = 0;
  if (tab === "words") void showWords();
  else if (!id) parts.detail.replaceChildren(h("p", { class: "empty" }, tab === "appeals" ? "Choose an appeal to review it." : "Choose a case to see it."));
  else if (tab === "appeals") void showAppeal(id);
  else void showCase(id);
  drawList();
  void loadLists();
}

async function loadLists() {
  if (!me) return;
  const now = me;
  const { tab } = route();
  try {
    const [cases, appeals, resolved] = await Promise.all([
      api<CaseSummary[]>("GET", `${community()}/cases?status=open`),
      api<AppealSummary[]>("GET", `${community()}/appeals`),
      tab === "resolved" ? api<CaseSummary[]>("GET", `${community()}/cases?status=resolved`) : lists.resolved,
    ]);
    if (me !== now) return;
    Object.assign(lists, { open: cases, appeals, resolved });
    parts.offline.hidden = true;
    drawList();
  } catch (e) {
    if (me !== now) return;
    if (e instanceof ApiError && e.status === 403) { signedOut(e.message); return; } // no longer a moderator
    parts.offline.hidden = false;
  }
}

function drawList() {
  const { tab, id } = route();
  const focused = document.activeElement?.getAttribute("href");
  const n = { open: lists.open?.length, appeals: lists.appeals?.length } as Partial<Record<Tab, number>>;
  document.title = `${n.open ? `(${n.open}) ` : ""}Moderation · VoiceAp`;
  parts.nav.replaceChildren(...(Object.keys(TABS) as Tab[]).map((t) =>
    h("a", { href: `#/${t}`, "aria-current": t === tab && "page" }, TABS[t], n[t] ? h("span", { class: "count" }, String(n[t])) : null)));
  if (tab !== "words") {
    const rows: HTMLElement[] | undefined = tab === "appeals" ? lists.appeals?.map((a) => appealRow(a, id)) : lists[tab]?.map((c) => caseRow(c, tab, id));
    parts.list.replaceChildren(!rows ? h("p", { class: "empty" }, "Loading…")
      : rows.length ? h("ul", {}, ...rows.map((r) => h("li", {}, r)))
      : h("p", { class: "empty" }, { open: "Nothing to review. Nice.", appeals: "No appeals waiting.", resolved: "No resolved cases yet." }[tab]));
  }
  // Redrawing must not lose the place of someone using the keyboard.
  if (focused?.startsWith("#/")) app.querySelector<HTMLElement>(`a[href="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
}

function caseRow(c: CaseSummary, tab: Tab, current: string | null) {
  const pr = priority(c.severity);
  const post = c.target.post;
  return h("a", { class: "row", href: `#/${tab}/${c.id}`, "aria-current": c.id === current && "true" },
    h("span", { class: "line" },
      h("span", { class: `tag${pr.urgent ? " urgent" : c.severity >= 3 ? " soon" : ""}` }, pr.label),
      c.overdue && h("strong", { class: "danger" }, "Overdue"),
      c.autoHidden && c.status === "open" && h("span", { class: "muted" }, "Hidden"),
      time(c.status === "open" ? c.openedAt : c.resolvedAt ?? c.openedAt, timeAgo(c.status === "open" ? c.openedAt : c.resolvedAt ?? c.openedAt))),
    h("strong", {}, `${c.target.type === "post" ? "Voice" : "Account"} · ${c.target.user.displayName} @${c.target.user.handle}`),
    post && h("span", { class: "clamp" }, post.body || (post.media.length === 1 ? "Photo" : "Photos")),
    h("span", { class: "muted" }, caseSources(c)),
    c.looking.length > 0 && h("span", { class: "looking" }, lookingLabel(c.looking)));
}

function appealRow(a: AppealSummary, current: string | null) {
  return h("a", { class: "row", href: `#/appeals/${a.id}`, "aria-current": a.id === current && "true" },
    h("span", { class: "line" },
      h("span", { class: "tag" }, `${actionLabel(a.decision)}${a.decision.rule ? ` · rule ${a.decision.rule.position}` : ""}`),
      a.decision.byYou && h("span", { class: "muted" }, "Your decision"),
      time(a.createdAt, timeAgo(a.createdAt))),
    h("strong", {}, `${a.appellant.displayName} @${a.appellant.handle}`),
    h("span", { class: "clamp" }, a.statement));
}

// ── Parts of a case ─────────────────────────────────────────────────────────
function person(p: { displayName: string; handle: string; avatarUrl?: string | null }) {
  return h("div", { class: "person" },
    p.avatarUrl ? h("img", { class: "avatar", src: p.avatarUrl, alt: "" }) : h("span", { class: "avatar", "aria-hidden": "true" }, [...p.displayName][0]?.toUpperCase() ?? "?"),
    h("div", {}, h("h2", { tabindex: -1 }, p.displayName), h("span", { class: "muted" }, `@${p.handle}`)));
}
const photos = (media: PostMedia[]) => media.length > 0 && h("div", { class: "photos" }, ...media.map((m) =>
  h("a", { href: m.fullUrl, target: "_blank", rel: "noopener noreferrer" }, h("img", { src: m.url, width: m.width, height: m.height, alt: m.alt ?? "Photo, no description" }))));
const profilePhotos = (list: ProfilePhoto[]) => list.length > 0 && h("div", { class: "photos" }, ...list.map((p) => {
  const label = p.purpose === "avatar" ? "Profile photo" : "Banner";
  return h("figure", {}, h("img", { src: p.url, alt: label }), h("figcaption", {}, label));
}));
/** The site's name is always shown, since a page can give itself any title. */
const linkCard = (l: PostLink | null) => l && /^https?:/.test(l.url) && h("a", { class: "card", href: l.url, target: "_blank", rel: "noopener noreferrer" },
  l.imageUrl && h("img", { src: l.imageUrl, alt: "" }), h("span", { class: "muted" }, l.host), h("br"), h("strong", {}, l.title));
const voice = (p: { body: string; media: PostMedia[]; link: PostLink | null }, foot: (Node | string)[]) => h("div", { class: "voice" },
  p.body && h("p", { class: "wrap" }, p.body), photos(p.media), linkCard(p.link), h("p", { class: "muted" }, ...foot));
const section = (title: string, ...children: Child[]) => h("section", { class: "stack" }, h("h3", {}, title), ...children);
const back = (tab: Tab) => h("a", { class: "link back", href: `#/${tab}` }, `‹ ${TABS[tab]}`);
const focusHeading = () => parts.detail.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });

function field(label: string, value: string, max: number, hint: string | null, onInput: (v: string) => void) {
  const id = `f${Math.random().toString(36).slice(2)}`;
  const name = h("label", { for: id }, label);
  const help = h("p", { class: "muted", id: `${id}h`, hidden: !hint }, hint ?? "");
  const area = h("textarea", { id, maxlength: max, "aria-describedby": `${id}h` });
  area.value = value;
  area.addEventListener("input", () => onInput(area.value));
  return { box: h("div", {}, name, area, help), name, help, area };
}

function chips<T extends string | number>(a: { legend: string; hideLegend?: boolean; name: string; type?: "radio" | "checkbox"; class?: string; options: { value: T; label: string; bad?: boolean }[]; on: (v: T) => boolean; pick: (v: T, on: boolean) => void }) {
  return h("fieldset", a.hideLegend ? { "aria-label": a.legend } : {},
    a.hideLegend ? null : h("legend", { class: "label" }, a.legend),
    h("div", { class: `chips ${a.class ?? ""}` }, ...a.options.map((o) => h("label", { class: `chip${o.bad ? " bad" : ""}` },
      h("input", { type: a.type ?? "radio", name: a.name, value: o.value, checked: a.on(o.value), onChange: (e) => a.pick(o.value, (e.target as HTMLInputElement).checked) }), o.label))));
}

/** Ask before doing something other people will notice. */
function confirm(a: { title: string; text: string; yes: string; bad?: boolean }): Promise<boolean> {
  return new Promise((done) => {
    const dialog = h("dialog", { "aria-labelledby": "dt", "aria-describedby": "dd", onClose: () => { dialog.remove(); done(dialog.returnValue === "yes"); } },
      h("h2", { id: "dt" }, a.title), h("p", { id: "dd" }, a.text),
      h("div", { class: "actions" },
        h("button", { class: "button outline", type: "button", onClick: () => dialog.close("no") }, "Cancel"),
        h("button", { class: `button${a.bad ? " bad" : ""}`, type: "button", onClick: () => dialog.close("yes") }, a.yes)));
    document.body.append(dialog);
    dialog.showModal();
  });
}

/** What's on screen, ignoring the signatures on photo links, which change every time. */
const same = (x: unknown) => JSON.stringify(x).replace(/\?token=[^"]+/g, "");
/** Redraw now and then even if nothing changed, so "5m ago" and the signed photo links stay right. */
const STALE_MS = 10 * 60_000;

// ── A case ──────────────────────────────────────────────────────────────────
async function showCase(id: string, saved = false) {
  const here = visit;
  const { tab } = route();
  if (!saved) parts.detail.replaceChildren(h("p", { class: "empty" }, "Loading…"));
  let c: CaseDetail;
  try {
    c = await api<CaseDetail>("GET", `/v1/mod/cases/${id}`);
  } catch (e) {
    if (here === visit && me) parts.detail.replaceChildren(back(tab), h("p", { class: "empty", role: "alert" }, message(e, "Couldn't load this case. Check your connection.")));
    return;
  }
  if (here !== visit || !me) return;

  const info = h("div", { class: "case-info stack" });
  const decision = h("div", {});
  let drawn = { info: "", decision: "", at: 0 };
  const draw = (late: boolean) => {
    const key = { info: same(c), decision: same([c.status, c.ladder, c.actions, c.target.photos]) };
    if (key.info !== drawn.info || Date.now() - drawn.at > STALE_MS) {
      info.replaceChildren(...caseInfo(c));
      drawn.at = Date.now();
    }
    if (key.decision !== drawn.decision) {
      decision.replaceChildren(c.status === "open" ? decisionForm(c) : decided(c, late ? "Another moderator just decided this case." : saved ? "Decision saved." : null));
    }
    drawn = { ...drawn, ...key };
  };
  draw(false);
  parts.detail.replaceChildren(h("article", { class: "case" }, back(tab), info, decision));
  if (saved) parts.detail.scrollTop = parts.detail.scrollHeight;
  else focusHeading();

  // Asking again tells other moderators we're still looking, and shows if one of them decided it.
  refreshDetail = async () => {
    const next = await api<CaseDetail>("GET", `/v1/mod/cases/${id}`);
    if (here !== visit || !me) return;
    const was = c.status;
    c = next;
    const late = was === "open" && c.status !== "open";
    draw(late);
    if (late) void loadLists();
  };
}

function caseInfo(c: CaseDetail): Node[] {
  const pr = priority(c.severity);
  const hist = c.history;
  const post = c.target.post;
  const strikes = `${hist.activeStrikes} active ${hist.activeStrikes === 1 ? "strike" : "strikes"}`;
  return [
    h("p", { class: `status${pr.urgent ? " danger" : ""}` },
      `${pr.label} · ${c.reportCount ? reportsLabel(c.reportCount) : "Found automatically"} · Opened `, time(c.openedAt), c.overdue ? " · Overdue" : ""),
    c.looking.length > 0 && h("p", { class: "note", role: "status" }, `${lookingLabel(c.looking)}. Check with them before you decide.`),
    person(c.target.user),
    post ? voice(post, ["Posted ", time(post.createdAt), ` · ${postStateLabel(post.state)}`])
      : h("p", { class: "muted" }, "This report is about the account, not one voice."),
    !post && profilePhotos(c.target.photos),
    c.status === "open" && [...c.flags, ...c.reports].some((x) => x.reason === "self_harm") &&
      h("p", { class: "note" }, "Someone may be at risk. They need help, not a penalty. If it looks real, get a person who can reach them, such as their hall tutor or UG Counselling."),
    c.flags.length > 0 && section("Found automatically",
      h("ul", { class: "items" }, ...c.flags.map((f) => h("li", {}, h("strong", {}, reasonLabel(f.reason)), f.matched && h("div", {}, f.matched)))),
      h("p", { class: "muted" }, "The check only compares words. It can't tell a joke or a quote from the real thing, so read the voice first.")),
    c.reportCount > 0 && section("Reports",
      h("ul", { class: "items" }, ...c.reports.map((r) => h("li", {}, h("strong", {}, reasonLabel(r.reason)), " ", h("span", { class: "muted" }, "· ", time(r.createdAt)),
        r.details && h("div", { class: "wrap" }, `"${r.details}"`)))),
      h("p", { class: "muted" }, "Reporters stay anonymous, even to moderators.")),
    section(`@${c.target.user.handle} in ${me!.communities[0]!.shortName}`,
      h("p", {}, `${hist.voices} ${hist.voices === 1 ? "voice" : "voices"} · ${strikes}${hist.status && hist.status !== "active" ? ` · ${hist.status}` : ""}`),
      hist.suspendedUntil && h("p", { class: "danger" }, `Suspended until ${when(hist.suspendedUntil)}`),
      hist.pastDecisions.length
        ? h("ul", { class: "muted" }, ...hist.pastDecisions.map((d) => h("li", {}, `${actionLabel(d)}${d.rule ? ` · rule ${d.rule}` : ""} · `, time(d.createdAt), d.overturned ? " · overturned on appeal" : "")))
        : h("p", { class: "muted" }, "No earlier decisions.")),
  ].filter((x): x is HTMLElement => !!x);
}

function decided(c: CaseDetail, news: string | null) {
  const next = lists.open?.find((x) => x.id !== c.id && x.target.user.handle !== me!.handle);
  return section("Decision",
    news && h("p", { class: "note", role: "status" }, news),
    ...c.actions.map((a) => h("div", {},
      h("strong", {}, `${actionLabel(a)}${a.rule ? ` · rule ${a.rule}` : ""}`),
      a.userMessage && h("p", { class: "wrap" }, `To the author: "${a.userMessage}"`),
      a.suggested && h("p", { class: "muted" }, `Suggested: ${stepLabel(a.suggested)}`),
      a.note && h("p", { class: "muted wrap" }, `Note: ${a.note}`),
      profilePhotos(a.removedMedia))),
    news && next && h("p", {}, h("a", { class: "button outline", href: `#/open/${next.id}` }, "Next case")));
}

function decisionForm(c: CaseDetail): HTMLElement {
  if (c.target.user.handle === me!.handle) return h("p", { class: "note" }, "This is about you, so another moderator has to handle it.");
  const d: DecisionDraft = drafts.get(c.id) ?? { action: null, removePhotos: [], userMessage: "", note: "" };
  drafts.set(c.id, d);

  const stepName = h("strong", {});
  const stepWhy = h("p", { class: "muted" });
  const suggest = h("div", { class: "suggest", "aria-live": "polite" }, stepName, stepWhy);
  const error = h("p", { class: "error", role: "alert", hidden: true });
  const alsoRemoves = h("p", { class: "note" }, "This also removes the voice.");
  const pick = () => { error.hidden = true; update(); };

  const which = c.target.photos.length > 0 && chips({ legend: "Remove photos", name: "photos", type: "checkbox",
    options: c.target.photos.map((p) => ({ value: p.id, label: p.purpose === "avatar" ? "Profile photo" : "Banner" })),
    on: (v) => d.removePhotos.includes(v), pick: (v, on) => { d.removePhotos = on ? [...d.removePhotos, v] : d.removePhotos.filter((x) => x !== v); pick(); } });
  const rules = chips({ legend: "Which rule was broken?", name: "rule", class: "rules", options: c.rules.map((r) => ({ value: r.position, label: `${r.position}. ${r.title}` })),
    on: (v) => d.rule === v, pick: (v) => { d.rule = v; pick(); } });
  const hours = chips({ legend: "For how long?", name: "hours", options: SUSPENSION_HOURS.map((x) => ({ value: x, label: HOURS_LABEL[x]! })),
    on: (v) => d.hours === v, pick: (v) => { d.hours = v; pick(); } });
  const msg = field(`Message to @${c.target.user.handle} (optional)`, d.userMessage, 500, "They'll see the rule and this message. They won't see your name.", (v) => { d.userMessage = v; });
  const note = field("", d.note, 1000, "Only moderators see this.", (v) => { d.note = v; error.hidden = true; });
  const save = h("button", { class: "button", type: "submit" }, "Save decision");

  function update() {
    const { banRule, step, departs } = suggestionFor(c, d);
    suggest.hidden = !step;
    if (step) {
      const title = `If a rule was broken: ${stepLabel(step)}`;
      if (stepName.textContent !== title) stepName.textContent = title;
      stepWhy.textContent = `${stepReason(c.ladder, banRule)} You decide.`;
    }
    const penalty = d.action !== null && d.action !== "no_action";
    alsoRemoves.hidden = !(penalty && d.action !== "remove" && c.target.type === "post");
    if (which) which.hidden = !penalty;
    rules.hidden = msg.box.hidden = !penalty;
    hours.hidden = d.action !== "suspend";
    note.box.hidden = save.hidden = d.action === null;
    note.name.textContent = departs ? "Why not the suggested step?" : "Note for other moderators (optional)";
  }

  const form = h("form", { class: "form", novalidate: true, onSubmit: async (e) => {
    e.preventDefault();
    const problem = decisionProblem(c, d);
    if (problem) { error.textContent = problem; error.hidden = false; return; }
    if (!(await confirm({ title: "Confirm decision", text: confirmDecision(c, d), yes: "Confirm", bad: d.action !== "no_action" }))) return;
    const here = visit;
    save.disabled = true;
    try {
      await api("POST", `/v1/mod/cases/${c.id}/actions`, decisionInput(c, d));
      drafts.delete(c.id);
      await loadLists();
      if (here === visit) await showCase(c.id, true);
    } catch (err) {
      error.textContent = message(err, "Couldn't save the decision. Check your connection, then try again.");
      error.hidden = false;
      save.disabled = false;
    }
  } },
    suggest,
    chips({ legend: "Your decision", hideLegend: true, name: "action", options: choicesFor(c).map((a) => ({ value: a, label: choiceLabel(c, a), bad: a === "ban" })),
      on: (v) => d.action === v,
      pick: (v) => {
        d.action = v;
        const { step } = suggestionFor(c, d);
        if (v === "suspend" && !d.hours && step?.action === "suspend") {
          d.hours = step.hours;
          hours.querySelector<HTMLInputElement>(`input[value="${d.hours}"]`)!.checked = true;
        }
        pick();
      } }),
    alsoRemoves, which, rules, hours, msg.box, note.box, error, h("div", {}, save));
  update();
  return section("Your decision", form);
}

// ── An appeal ───────────────────────────────────────────────────────────────
async function showAppeal(id: string, saved = false) {
  const here = visit;
  if (!saved) parts.detail.replaceChildren(h("p", { class: "empty" }, "Loading…"));
  let a: AppealSummary;
  try {
    a = await api<AppealSummary>("GET", `/v1/mod/appeals/${id}`);
  } catch (e) {
    if (here === visit && me) parts.detail.replaceChildren(back("appeals"), h("p", { class: "empty", role: "alert" }, message(e, "Couldn't load this appeal. Check your connection.")));
    return;
  }
  if (here !== visit || !me) return;
  const d = a.decision;
  const post = a.target.post;
  parts.detail.replaceChildren(h("article", { class: "case" }, back("appeals"),
    h("div", { class: "stack" },
      h("p", { class: "status" }, "Appealed ", time(a.createdAt)),
      person(a.appellant),
      h("p", { class: "wrap" }, `"${a.statement}"`)),
    section("The decision",
      h("p", {}, h("strong", {}, `${actionLabel(d)}${d.rule ? ` · rule ${d.rule.position}, "${d.rule.title}"` : ""}`)),
      h("p", { class: "muted" }, `${d.byYou ? "By you" : "By another moderator"} · `, time(d.createdAt)),
      d.userMessage && h("p", { class: "wrap" }, `Told them: "${d.userMessage}"`),
      d.note && h("p", { class: "wrap" }, `Moderator note: ${d.note}`),
      post ? voice(post, [postStateLabel(post.state)]) : h("p", { class: "muted" }, "The decision was about the account, not one voice."),
      !post && profilePhotos(d.removedMedia),
      h("p", {}, h("a", { href: `#/resolved/${a.target.caseId}` }, "Open the original case"))),
    a.status !== "open" ? h("p", { class: "note", role: "status" }, `This decision was ${a.status === "overturned" ? "overturned" : "kept"}${a.decidedAt ? ` ${agoText(a.decidedAt)}` : ""}.`)
      : !a.canDecide ? h("p", { class: "note" }, "You made this decision, so a different moderator has to review the appeal.")
      : appealForm(a)));
  if (saved) parts.detail.scrollTop = parts.detail.scrollHeight;
  else focusHeading();
}

function appealForm(a: AppealSummary) {
  const d = appealDrafts.get(a.id) ?? { userMessage: "", note: "" };
  appealDrafts.set(a.id, d);
  const error = h("p", { class: "error", role: "alert", hidden: true });
  const buttons = [["overturned", "Overturn the decision"], ["upheld", "Keep the decision"]] as const;
  const row = h("div", { class: "actions" }, ...buttons.map(([decision, label]) =>
    h("button", { class: `button${decision === "upheld" ? " outline" : ""}`, type: "button", onClick: () => void decide(decision) }, label)));
  async function decide(decision: "upheld" | "overturned") {
    const over = decision === "overturned";
    if (!(await confirm({ title: over ? "Overturn decision?" : "Keep decision?", text: confirmAppeal(a, decision), yes: over ? "Overturn" : "Keep" }))) return;
    const here = visit;
    const all = row.querySelectorAll("button");
    all.forEach((b) => { b.disabled = true; });
    error.hidden = true;
    try {
      await api("POST", `/v1/mod/appeals/${a.id}/decision`, { decision, userMessage: d.userMessage.trim() || undefined, note: d.note.trim() || undefined });
      appealDrafts.delete(a.id);
      await loadLists();
      if (here === visit) await showAppeal(a.id, true);
    } catch (e) {
      error.textContent = message(e, "Couldn't save the decision. Check your connection, then try again.");
      error.hidden = false;
      all.forEach((b) => { b.disabled = false; });
    }
  }
  return section("Your review", h("div", { class: "form" },
    field(`Message to @${a.appellant.handle} (optional)`, d.userMessage, 500, "They won't see your name.", (v) => { d.userMessage = v; }).box,
    field("Note for moderators (optional)", d.note, 1000, "Only moderators see this.", (v) => { d.note = v; }).box,
    error, row));
}

// ── Words to watch ──────────────────────────────────────────────────────────
async function showWords() {
  const here = visit;
  const url = `${community()}/terms`;
  let terms: Term[] | null = null;
  let reason: ScreenReason | null = null;
  const error = h("p", { class: "error", role: "alert", hidden: true });
  const fail = (text: string) => { error.textContent = text; error.hidden = false; };
  const list = h("ul", { class: "items words" });
  const phrase = h("input", { type: "text", id: "phrase", maxlength: 50, autocomplete: "off", autocapitalize: "none", spellcheck: "false" });
  const draw = () => list.replaceChildren(...(!terms ? [h("li", { class: "muted" }, "Loading…")] : terms.length ? terms.map((t) => h("li", {},
    h("div", {}, h("strong", {}, t.phrase), h("div", { class: "muted" }, reasonLabel(t.reason))),
    h("button", { class: "link", type: "button", "aria-label": `Remove "${t.phrase}"`, onClick: async () => {
      error.hidden = true;
      try { await api("DELETE", `${url}/${t.id}`); terms = terms!.filter((x) => x.id !== t.id); draw(); }
      catch (e) { fail(message(e, "Couldn't remove that word. Try again.")); }
    } }, "Remove"))) : [h("li", { class: "muted" }, "No words added yet.")]));
  draw();
  parts.detail.replaceChildren(h("article", { class: "case" },
    h("div", { class: "stack" }, h("h2", { tabindex: -1 }, "Words to watch"),
      h("p", { class: "muted" }, "New voices with these words come to the queue. They stay up until a moderator decides. Common threats and slurs in English are already covered, so add local words, in any language. All moderators share this list.")),
    h("form", { class: "form", novalidate: true, onSubmit: async (e) => {
      e.preventDefault();
      if (!phrase.value.trim()) { fail("Enter a word or phrase"); return; }
      if (!reason) { fail("Choose what it's a sign of"); return; }
      error.hidden = true;
      try {
        const added = await api<Term>("POST", url, { phrase: phrase.value, reason });
        terms = [added, ...(terms ?? []).filter((x) => x.id !== added.id)];
        phrase.value = "";
        phrase.focus();
        draw();
      } catch (err) { fail(message(err, "Couldn't add that word. Try again.")); }
    } },
      h("div", {}, h("label", { for: "phrase" }, "Word or phrase"), phrase),
      chips({ legend: "What is it a sign of?", name: "reason", options: SCREEN_REASONS.map((r) => ({ value: r.id, label: reasonLabel(r.id) })), on: () => false, pick: (v) => { reason = v; error.hidden = true; } }),
      error, h("div", {}, h("button", { class: "button", type: "submit" }, "Add"))),
    list));
  try {
    terms = await api<Term[]>("GET", url);
  } catch (e) { terms = []; fail(message(e, "Couldn't load the words.")); }
  if (here === visit && me) draw();
}

// ── Start ───────────────────────────────────────────────────────────────────
addEventListener("hashchange", open);
setInterval(() => {
  if (!me) return;
  if (isIdle()) { void signOut("You were signed out after 30 minutes without activity."); return; }
  void loadLists(); // also while hidden: the number in the tab's title is how people notice new cases
}, 30_000);
// Only while the page is in view, or a forgotten tab would say someone is looking at the case.
const refresh = () => { if (me && document.visibilityState === "visible") refreshDetail?.().catch(() => {}); };
setInterval(refresh, 60_000);
document.addEventListener("visibilitychange", refresh);

api<Me>("GET", "/moderate/session")
  .then((who) => { if (isIdle()) void signOut("You were signed out after 30 minutes without activity."); else enter(who); })
  .catch((e) => showSignIn(e instanceof ApiError ? (e.status === 401 ? undefined : e.message) : "Couldn't reach VoiceAp. Check your connection."));
