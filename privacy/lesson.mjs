import { checkedReport, ReportPrivacyError } from "./report.mjs";
import { makeQueue } from "./ai-queue.mjs";

const enqueue = makeQueue();
export const DEFAULT_CLAUDE = "anthropic/claude-sonnet-5";
export const CLAUDE = Object.freeze({
  [DEFAULT_CLAUDE]: { label: "Claude Sonnet 5 · Polza AI" },
  "anthropic/claude-sonnet-5.5": { label: "Claude Sonnet 5.5 · Polza AI" }
});

export function polzaReady(env = process.env) {
  return !!(env.POLZA_API_KEY?.trim() && env.FILTER_TICKET_SIGN_KEY &&
    env.FILTER_VERIFY_KEY && env.FILTER_URL && env.APP_URL);
}

// Reuse the signed Yandex text check. No truncation, including tutor examples.
// The existing middleware also requires a separate proof for every chat turn.
async function screen(text, deps) {
  if (text.length > 96000)
    throw new ReportPrivacyError(422, "Lesson too long", "lesson_too_long");
  if (!text.trim() || /data:[^,]*;base64,|https?:\/\/(?!www\.w3\.org\/2000\/svg")/iu.test(text))
    throw new ReportPrivacyError(422, "Unsupported input", "privacy_review");
  if (/[\w.+-]+@[\w.-]+\.[a-zа-я]{2,}|(?:\+7|8)[ ()-]*(?:\d[ ()-]*){9}\d/iu.test(text))
    throw new ReportPrivacyError(422, "Contact details", "privacy_blocked");
  for (let start = 0; start < text.length;) {
    let end = Math.min(start + 8000, text.length);
    if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end--;
    await checkedReport({}, text.slice(start, end), () => true, deps);
    if (end === text.length) break;
    start = end - 512;
    if (/[\uDC00-\uDFFF]/.test(text[start])) start--;
  }
}

export async function claudeLesson({ model, system, messages },
  { env = process.env, request = fetch } = {}) {
  if (!Object.hasOwn(CLAUDE, model) || typeof model !== "string" || !polzaReady(env))
    throw new Error("Claude unavailable");
  if (typeof system !== "string" || !system.trim() || !Array.isArray(messages) ||
      !messages.length || messages.length > 100)
    throw new ReportPrivacyError(422, "privacy_check_required");
  const turns = [{ role: "system", content: system }];
  for (const { role, content } of messages) {
    if (!["user", "assistant"].includes(role) || typeof content !== "string" ||
        !content.trim() || content.length > 8000)
      throw new ReportPrivacyError(422, "privacy_check_required");
    turns.push({ role, content });
  }
  await screen(turns.map(t => t.content).join("\n"), { env, request });
  const body = JSON.stringify({ model, messages: turns, max_tokens: 1024, stream: false, store: false });
  const result = await enqueue(() => request("https://polza.ai/api/v1/chat/completions", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(60000),
    headers: { Authorization: "Bearer " + env.POLZA_API_KEY.trim(), "Content-Type": "application/json" },
    body
  }));
  const answer = result.choices?.[0];
  const text = answer?.message?.content;
  const input = result.usage?.prompt_tokens;
  const output = result.usage?.completion_tokens;
  if (typeof text !== "string" || !text.trim() ||
      ![input, output].every(n => Number.isSafeInteger(n) && n >= 0))
    throw new Error("Invalid Claude response");
  return { content: [{ type: "text", text }], usage: { input_tokens: input, output_tokens: output },
    stop_reason: answer.finish_reason };
}
