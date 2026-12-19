/**
 * Check that photo scanning works, with one of your own pictures or a plain blue one:
 *   pnpm scan:test [picture.jpg]
 * Works whatever PHOTO_SCAN says. The picture is sent to OpenAI.
 */
import { resolve } from "node:path";
import sharp from "sharp";
import { reasonLabel } from "@voiceap/shared";
import { loadConfig } from "./config.js";
import { openaiScanner } from "./lib/openai.js";

const { OPENAI_API_KEY } = loadConfig();
if (!OPENAI_API_KEY) {
  console.error("Add your key to apps/api/.env first: OPENAI_API_KEY=…");
  process.exit(1);
}
// pnpm runs this inside apps/api; INIT_CWD is the folder you typed the command in.
const file = process.argv[2] && resolve(process.env.INIT_CWD ?? ".", process.argv[2]);
try {
  const picture = file ? sharp(file).autoOrient().resize({ width: 800, height: 800, fit: "inside", withoutEnlargement: true }) : sharp({ create: { width: 400, height: 300, channels: 3, background: "#2F4A75" } });
  const reasons = await openaiScanner(OPENAI_API_KEY).scan(await picture.flatten({ background: "#fff" }).jpeg({ quality: 80 }).toBuffer());
  console.log(reasons.length ? `Moderators would be asked to look: ${reasons.map(reasonLabel).join(", ")}` : "Nothing found. Scanning works.");
} catch (e) {
  const message = (e as Error).message;
  console.error(message);
  if (message.includes(" 401 ")) console.error("Check OPENAI_API_KEY in apps/api/.env.");
  if (message.includes(" 429 ")) console.error("OpenAI's limit was reached, or the account isn't set up for API use yet. See platform.openai.com/settings.");
  process.exitCode = 1;
}
