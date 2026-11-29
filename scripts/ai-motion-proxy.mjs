import http from "node:http";
import { pathToFileURL } from "node:url";
import { timingSafeEqual } from "node:crypto";
const REQUEST_TIMEOUT_MS = 30 * 60 * 1000;

/** Fixed-upstream relay for a static site. Never accept a caller-provided upstream. */
export function createMotionProxy({
  origins = (process.env.MOTION_ALLOWED_ORIGINS || "http://localhost:3000,http://127.0.0.1:3000").split(",").map((o) => o.trim()).filter(Boolean),
  apiKey = process.env.OPENAI_API_KEY || "",
  accessToken = process.env.MOTION_PROXY_TOKEN || "",
  upstream = "https://api.openai.com/v1/chat/completions",
  fetchImpl = fetch,
} = {}) {
  if (apiKey && !accessToken) throw Error("使用服务端 OPENAI_API_KEY 时必须设置 MOTION_PROXY_TOKEN，防止匿名消耗额度。");
  const equal = (a, b) => {
    const left = Buffer.from(a), right = Buffer.from(b);
    return left.length === right.length && timingSafeEqual(left, right);
  };
  return http.createServer(async (req, res) => {
    const origin = req.headers.origin;
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Vary", "Origin");
    if (origin && !origins.includes(origin)) { res.writeHead(403).end(); return; }
    if (origin) res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.setHeader("Access-Control-Max-Age", "600");
    const json = (status, message) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify({ error: { message } })); };
    const isModels = req.url === "/v1/models";
    if (!isModels && req.url !== "/v1/chat/completions") { json(404, "Unknown endpoint"); return; }
    if (req.method === "OPTIONS") { res.writeHead(204).end(); return; }
    if (req.method !== (isModels ? "GET" : "POST")) { json(405, isModels ? "GET required" : "POST required"); return; }
    const bearer = /^Bearer (.+)$/.exec(req.headers.authorization || "")?.[1] || "";
    if (accessToken && !equal(bearer, accessToken)) { json(401, "Invalid proxy token"); return; }
    const key = apiKey || bearer;
    if (!key) { json(401, "API key required"); return; }
    if (!isModels && !(req.headers["content-type"] || "").toLowerCase().startsWith("application/json")) { json(415, "JSON required"); return; }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    const disconnect = () => { if (!res.writableEnded) controller.abort(); };
    res.on("close", disconnect);
    req.setTimeout(REQUEST_TIMEOUT_MS, () => controller.abort());
    try {
      let payload;
      if (!isModels) {
        const chunks = []; let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 2 * 1024 * 1024) { json(413, "Request exceeds 2 MB"); return; }
          chunks.push(chunk);
        }
        let body;
        try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { json(400, "Invalid JSON"); return; }
        if (!body || typeof body.model !== "string" || !Array.isArray(body.messages) || !body.messages.length || body.messages.length > 30) { json(400, "Invalid chat request"); return; }
        payload = JSON.stringify({ model: body.model, messages: body.messages, response_format: body.response_format, max_completion_tokens: Math.min(16000, Math.max(1, Number(body.max_completion_tokens) || 16000)), stream: false });
      }
      // Copy only supported fields. Credentials and upstream URLs never come from JSON.
      const target = new URL(upstream);
      if (isModels) target.pathname = target.pathname.replace(/\/chat\/completions$/, "/models");
      const response = await fetchImpl(target.href, {
        method: isModels ? "GET" : "POST", signal: controller.signal,
        headers: { Authorization: `Bearer ${key}`, ...(!isModels ? { "Content-Type": "application/json" } : {}) },
        ...(!isModels ? { body: payload } : {}),
      });
      // Buffer JSON responses only; don't relay upstream cookies or arbitrary headers.
      const output = await response.text();
      if (res.destroyed) return;
      if (output.length > 2 * 1024 * 1024) { json(502, "Upstream response too large"); return; }
      if (!response.ok) { json(response.status, `OpenAI returned HTTP ${response.status}. Check key, quota, model and Structured Outputs support.`); return; }
      res.writeHead(200, { "Content-Type": "application/json" }); res.end(output);
    } catch {
      if (!res.destroyed && !res.writableEnded) json(controller.signal.aborted ? 504 : 502, controller.signal.aborted ? "Upstream timeout or request cancelled" : "Unable to reach OpenAI");
    } finally { clearTimeout(timer); res.off("close", disconnect); }
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.MOTION_PROXY_PORT || 8787);
  const host = process.env.MOTION_PROXY_HOST || "127.0.0.1";
  createMotionProxy().listen(port, host, () => process.stdout.write(`AI Motion proxy listening at http://${host}:${port}/v1\n`));
}
