import { DAY_MS, type Env } from "./env";
import { HttpError, noContent, parseJson } from "./http";
import { enforce } from "./limits";

export const SUGGESTION_BODY_BYTES = 2 * 1024;
export const SUGGESTION_RETENTION_MS = 30 * DAY_MS;

export const submitTemplateSuggestion = async (env: Env, request: Request, requestOrigin: string, body: Uint8Array) => {
  // Use Fetch Metadata if the browser supplies it. The Origin fallback also
  // works on preview deployments, where APP_ORIGIN is not the site's address.
  const site = request.headers.get("sec-fetch-site");
  const origin = request.headers.get("origin");
  if (site === "cross-site" || site === "same-site" || (site !== "same-origin" && origin !== null && origin !== requestOrigin)) {
    throw new HttpError(403, "origin_not_allowed");
  }

  const contentType = request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
  if (contentType !== "application/json") throw new HttpError(415, "unsupported_media_type");

  // The address is only a rate-limit key. It is never written to the database or logs.
  await enforce(env.RL_IP, `template-suggestion:${request.headers.get("cf-connecting-ip") ?? "unknown"}`);

  const input = parseJson(body);
  if (Object.keys(input).length !== 1 || typeof input.prompt !== "string") throw new HttpError(400, "bad_request");
  const prompt = input.prompt.trim();
  if (!prompt || prompt.length > 300 || prompt.includes("\0")) throw new HttpError(400, "bad_request");

  await env.DB.prepare("INSERT INTO template_suggestions (prompt, created_at) VALUES (?, ?)")
    .bind(prompt, Date.now()).run();
  return noContent();
};
