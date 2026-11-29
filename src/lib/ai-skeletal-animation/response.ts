/** Parse data only. No eval, coefficient guessing, or closing truncated arrays. */
export class AnimationJsonError extends Error {
  constructor(message: string) { super(message); this.name = "AnimationJsonError"; }
}
function objectsInText(text: string) {
  const fragments: string[] = [];
  let start = -1, quoted = false, escaped = false;
  const stack: string[] = [];
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (start < 0) {
      if (char === "{" || char === "[") { start = i; stack.push(char); }
      continue;
    }
    if (quoted) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') quoted = false;
      continue;
    }
    if (char === '"') { quoted = true; continue; }
    if (char === "{" || char === "[") stack.push(char);
    else if (char === "}" || char === "]") {
      const open = stack.pop();
      if (open !== (char === "}" ? "{" : "[")) { start = -1; stack.length = 0; continue; }
      if (!stack.length) { fragments.push(text.slice(start, i + 1)); start = -1; }
    }
  }
  return { fragments, incomplete: start >= 0 };
}
export function parseAnimationJson(content: string): unknown {
  const text = content.trim().replace(/^<(think|analysis)>[\s\S]*?<\/\1>\s*/i, "").trim();
  try { return JSON.parse(text); } catch { /* A compatible gateway may wrap a complete JSON object. */ }
  const candidates: unknown[] = [];
  // Prefer fenced content so examples in the surrounding explanation cannot
  // accidentally be mistaken for the final animation.
  const fences = [...text.matchAll(/```[^\r\n]*\r?\n([\s\S]*?)```/g)];
  for (const fence of fences) {
    try { candidates.push(JSON.parse(fence[1].trim())); } catch { /* Preserve invalid content for one model correction. */ }
  }
  if (candidates.length === 1 && fences.length === 1) {
    const outside = text.replace(/```[^\r\n]*\r?\n[\s\S]*?```/g, "");
    for (const fragment of objectsInText(outside).fragments) {
      try { JSON.parse(fragment); }
      catch { continue; }
      throw new AnimationJsonError("AI 在数据块之外还返回了其他 JSON，无法确定应使用哪一个。");
    }
    return candidates[0];
  }
  if (candidates.length && fences.length > 1) throw new AnimationJsonError("AI 返回了多个 JSON 数据块，无法确定应使用哪一个。");
  const extracted = objectsInText(text);
  for (const fragment of extracted.fragments) {
    try { candidates.push(JSON.parse(fragment)); } catch { /* Never repair numeric arrays by guessing missing values. */ }
  }
  if (candidates.length === 1 && !extracted.incomplete) return candidates[0];
  if (candidates.length > 1) throw new AnimationJsonError("AI 返回了多个 JSON 对象，无法确定应使用哪一个。");
  throw new AnimationJsonError(extracted.incomplete ? "AI 返回的 JSON 数据被截断或括号未闭合。" : "AI 返回的内容不是合法 JSON 数据。");
}
