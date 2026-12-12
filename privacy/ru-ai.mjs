// Russian model provider, with no foreign fallback and no request/response logging.
export const RU_MODELS = Object.freeze({
  "yandexgpt-5.1": { label: "YandexGPT Pro 5.1" },
  "aliceai-llm": { label: "Alice AI LLM" },
  "aliceai-llm-flash": { label: "Alice AI LLM Flash" }
});
export const DEFAULT_RU_MODEL = "yandexgpt-5.1";
export function isRuModel(model) {
  return Object.hasOwn(RU_MODELS, model);
}
function textContent(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content) || content.some(b => b?.type !== "text" || typeof b.text !== "string"))
    throw new Error("Only checked text may be sent to AI Studio");
  return content.map(b => b.text).join("\n");
}
export async function createRuChat({ model = DEFAULT_RU_MODEL, system, messages, max_tokens }, { env = process.env, request = fetch } = {}) {
  if (!isRuModel(model)) throw new Error("Unsupported Russian model");
  if (!env.YANDEX_API_KEY || !/^[a-z0-9]+$/.test(env.YANDEX_FOLDER_ID || ""))
    throw new Error("AI Studio configuration is missing");
  if (!Array.isArray(messages) || messages.some(m => !["user", "assistant"].includes(m?.role)))
    throw new Error("Invalid chat messages");
  const payload = {
    model: "gpt://" + env.YANDEX_FOLDER_ID + "/" + model,
    messages: [
      ...(system ? [{ role: "system", content: textContent(system) }] : []),
      ...messages.map(m => ({ role: m.role, content: textContent(m.content) }))
    ],
    max_tokens: Math.min(4096, Math.max(1, Number(max_tokens) || 1024)),
    stream: false,
    store: false
  };
  const response = await request("https://ai.api.cloud.yandex.net/v1/chat/completions", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(60000),
    headers: {
      "Authorization": "Api-Key " + env.YANDEX_API_KEY,
      "x-folder-id": env.YANDEX_FOLDER_ID,
      "x-data-logging-enabled": "false",
      "Content-Type": "application/json"
    },
    body: JSON.stringify(payload)
  });
  if (!response.ok) throw new Error("AI Studio HTTP " + response.status);
  const data = await response.json();
  const choice = data.choices?.[0];
  if (typeof choice?.message?.content !== "string") throw new Error("Invalid AI Studio reply");
  return {
    content: [{ type: "text", text: choice.message.content }],
    usage: {
      input_tokens: Number(data.usage?.prompt_tokens) || 0,
      output_tokens: Number(data.usage?.completion_tokens) || 0
    },
    stop_reason: choice.finish_reason ?? null
  };
}
