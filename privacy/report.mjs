import { createHash, createPrivateKey, createPublicKey, sign, verify } from "node:crypto";

const MAX_REPORT_LENGTH = 8000; // Matches the deployed Yandex filter's input limit.
const START_LESSON = "Начни историю прямо сейчас, с первого предложения. Без вступлений.";

export class ReportPrivacyError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function redactReportIdentity(text, name) {
  const knownName = typeof name === "string" ? name.trim() : "";
  const aliases = [...new Set([knownName, ...knownName.split(/\s+/).filter(part => part.length >= 3)])]
    .filter(Boolean).sort((a, b) => b.length - a.length);
  let clean = String(text ?? "");
  for (const alias of aliases) {
    const escaped = alias.replace(/[.*+?^$\{\}()|[\]\\]/g, "\\$&");
    clean = clean.replace(new RegExp("(?<![\\p{L}\\p{N}_])" + escaped + "(?![\\p{L}\\p{N}_])", "giu"), "[имя удалено]");
  }
  return clean.replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "[идентификатор удалён]");
}

// Check the assembled report as one document so separated fragments are assessed together.
// Keep aggregate metrics for all sessions; large reports use a bounded sample of whole turns.
export function buildReportInput(sessions, { childName, messagesPerSession = 8, period = "" } = {}) {
  const redact = value => redactReportIdentity(value, childName);
  const sections = sessions.map(session => {
    const messages = (Array.isArray(session.messages) ? session.messages : []).filter(message =>
      message && ["user", "assistant"].includes(message.role) &&
      typeof message.content === "string" && message.content !== START_LESSON);
    return {
      heading: redact("Тема: " + (session.topic_label || "Математика") + " | Стадия: " + (session.phase || "не указана") +
        " | Реплик ученика: " + messages.filter(m => m.role === "user").length),
      turns: messages.slice(-messagesPerSession).map(m => redact((m.role === "user" ? "Ученик: " : "Архи: ") + m.content))
    };
  });
  const done = sessions.filter(session => session.phase === "done").length;
  const heading = redact("Учебный отчёт о школьнике.\nТем начато: " + sessions.length + ", завершено: " + done +
    (period ? "\nПериод: " + period : "") + "\n");
  const suffix = "\nМатериал — выборка учебных диалогов. Не делай выводов о пропущенных репликах.";
  const available = MAX_REPORT_LENGTH - heading.length - suffix.length;
  if (available <= 0) throw new ReportPrivacyError(422, "Слишком большой объём данных для безопасного отчёта.");
  // Reserve space for all the topic headings we can fit before adding dialogue excerpts.
  const included = [];
  let used = 0;
  for (const section of sections) {
    const cost = section.heading.length + 2;
    if (used + cost > available) continue;
    included.push({ ...section, excerpts: [] });
    used += cost;
  }
  for (let offset = 1; offset <= messagesPerSession; offset++) {
    for (const section of included) {
      const turn = section.turns[section.turns.length - offset];
      if (!turn || used + turn.length + 1 > available) continue;
      section.excerpts.unshift(turn);
      used += turn.length + 1;
    }
  }
  return heading + included.map(section => [section.heading, ...section.excerpts].join("\n")).join("\n\n") + suffix;
}

export async function checkedReport(params, text, callModel, { env = process.env, request = fetch } = {}) {
  let approved;
  try {
    const endpoint = env.FILTER_URL || "";
    const appUrl = new URL(env.APP_URL || "https://mathlore.onrender.com");
    if (appUrl.protocol !== "https:" || appUrl.username || appUrl.password)
      throw new Error("Report filter requires an HTTPS APP_URL");
    if (!/^https:\/\/functions\.yandexcloud\.net\/[a-z0-9-]+$/.test(endpoint) ||
        typeof text !== "string" || !text.trim() || text.length > MAX_REPORT_LENGTH)
      throw new Error("Filter configuration or input");
    const ticketKey = createPrivateKey({ key: Buffer.from(env.FILTER_TICKET_SIGN_KEY || "", "base64"), format: "der", type: "pkcs8" });
    const verifyKey = createPublicKey({ key: Buffer.from(env.FILTER_VERIFY_KEY || "", "base64"), format: "der", type: "spki" });
    const payload = JSON.stringify({ text });
    const digest = createHash("sha256").update(payload).digest("hex");
    const expires = Date.now() + 45_000;
    const ticket = sign(null, Buffer.from(expires + ":" + digest), ticketKey).toString("base64url");
    const result = await request(endpoint, {
      method: "POST", redirect: "error",
      headers: { "Content-Type": "application/json", Origin: appUrl.origin },
      body: JSON.stringify({ payload, expires, ticket }),
      signal: AbortSignal.timeout(30_000)
    });
    if (result.status === 422) {
      let verdict;
      try { verdict = (await result.json()).status; } catch { /* No explicit verdict. */ }
      throw new ReportPrivacyError(422, "Не удалось безопасно проверить историю занятия для отчёта.",
        verdict === "blocked" ? "privacy_blocked" : "privacy_review");
    }
    if (!result.ok) throw new Error("Filter unavailable");
    approved = await result.json();
    if (approved.text !== text || typeof approved.proof !== "string" || !/^[\w-]{86}$/.test(approved.proof) ||
        !verify(null, Buffer.from(approved.text), verifyKey, Buffer.from(approved.proof, "base64url")))
      throw new Error("Invalid filter proof");
  } catch (error) {
    if (error instanceof ReportPrivacyError) throw error;
    throw new ReportPrivacyError(503, "Проверка отчёта временно недоступна. Попробуйте позже.");
  }
  return callModel({
    model: params.model, max_tokens: params.max_tokens, system: params.system,
    messages: [{ role: "user", content: approved.text }]
  });
}
