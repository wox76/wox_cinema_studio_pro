// WoxOS Social - Instagram Studio Backend
// - Local AI Caption & Hashtag Enhancement via ComfyUI TextGenerateV2 (Qwen3-VL vision+text)
// - Local AI Image Generation (Qwen Image 2.1 Turbo / Krea 2 Turbo) in native Instagram ratios
// - Direct Publishing to Instagram via:
//     1) Official Meta Instagram Graph API v21.0 (Feed Photo, Reel Video, Story)
//     2) Direct Login via instagrapi (Python) for standard accounts (no Facebook Business setup needed)
//     3) Export & Web fallback

import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  copyFileSync,
  cpSync,
  rmSync,
  readdirSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, extname, join, resolve } from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";

const COMFY_URL = (process.env.COMFY_LOCAL_URL || "http://127.0.0.1:8188").replace(/\/$/, "");

export type IgPublishMethod = "graph" | "direct" | "web";
export type IgPostType = "feed" | "reel" | "story";

export interface InstagramConfig {
  method: IgPublishMethod;
  accountHandle: string;
  // Official Meta Graph API
  accessToken: string;
  igUserId: string;
  publicBaseUrl: string;
  useTempHost: boolean;
  // Direct Login (instagrapi)
  username: string;
  password: string;
  // Automated Chrome Web Browser
  webAutoShare: boolean;
}

export interface InstagramPublishRecord {
  id: string;
  publishedAt: string;
  method: IgPublishMethod;
  postType: IgPostType;
  mediaType: "image" | "video";
  mediaUrl: string;
  caption: string;
  hashtags: string[];
  permalink?: string;
  mediaId?: string;
}

const DEFAULT_CONFIG: InstagramConfig = {
  method: "graph",
  accountHandle: "",
  accessToken: "",
  igUserId: "",
  publicBaseUrl: "",
  useTempHost: true,
  username: "",
  password: "",
  webAutoShare: true,
};

// Temporary public token map for Graph API publishing via tunnel / publicBaseUrl
const publicMediaTokens = new Map<string, { filePath: string; mime: string; expiresAt: number }>();

function dataDir(root: string) {
  const dir = join(root, "out", "social_instagram");
  mkdirSync(dir, { recursive: true });
  mkdirSync(join(dir, "media"), { recursive: true });
  return dir;
}

function configPath(root: string) {
  return join(dataDir(root), "config.json");
}

function historyPath(root: string) {
  return join(dataDir(root), "history.json");
}

export function loadInstagramConfig(root: string): InstagramConfig {
  const p = configPath(root);
  try {
    if (existsSync(p)) {
      const parsed = JSON.parse(readFileSync(p, "utf-8"));
      return { ...DEFAULT_CONFIG, ...parsed };
    }
  } catch {
    /* ignore */
  }
  return { ...DEFAULT_CONFIG };
}

export function saveInstagramConfig(root: string, patch: Partial<InstagramConfig>): InstagramConfig {
  const cur = loadInstagramConfig(root);
  const next: InstagramConfig = {
    method: patch.method === "graph" || patch.method === "direct" || patch.method === "web" ? patch.method : cur.method,
    accountHandle: typeof patch.accountHandle === "string" ? patch.accountHandle.trim().replace(/^@+/, "") : cur.accountHandle,
    accessToken: typeof patch.accessToken === "string" && patch.accessToken !== "••••••••" ? patch.accessToken.trim() : cur.accessToken,
    igUserId: typeof patch.igUserId === "string" ? patch.igUserId.trim() : cur.igUserId,
    publicBaseUrl: typeof patch.publicBaseUrl === "string" ? patch.publicBaseUrl.trim().replace(/\/$/, "") : cur.publicBaseUrl,
    useTempHost: typeof patch.useTempHost === "boolean" ? patch.useTempHost : cur.useTempHost,
    username: typeof patch.username === "string" ? patch.username.trim().replace(/^@+/, "") : cur.username,
    password: typeof patch.password === "string" && patch.password !== "••••••••" ? patch.password : cur.password,
    webAutoShare: typeof patch.webAutoShare === "boolean" ? patch.webAutoShare : cur.webAutoShare,
  };
  writeFileSync(configPath(root), JSON.stringify(next, null, 2), "utf-8");
  return next;
}

export function loadPublishHistory(root: string): InstagramPublishRecord[] {
  const p = historyPath(root);
  try {
    if (existsSync(p)) {
      const arr = JSON.parse(readFileSync(p, "utf-8"));
      if (Array.isArray(arr)) return arr;
    }
  } catch {
    /* ignore */
  }
  return [];
}

function appendPublishHistory(root: string, rec: InstagramPublishRecord) {
  const list = loadPublishHistory(root);
  list.unshift(rec);
  writeFileSync(historyPath(root), JSON.stringify(list.slice(0, 40), null, 2), "utf-8");
}

export function resolvePublicMediaToken(token: string): { filePath: string; mime: string } | null {
  const entry = publicMediaTokens.get(token);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    publicMediaTokens.delete(token);
    return null;
  }
  return existsSync(entry.filePath) ? { filePath: entry.filePath, mime: entry.mime } : null;
}

function isInstagrapiInstalled(pythonBin: string): boolean {
  try {
    const r = spawnSync(pythonBin, ["-c", "import instagrapi"], { timeout: 6000 });
    return r.status === 0;
  } catch {
    return false;
  }
}

async function comfyInfo(nodeName: string): Promise<any | null> {
  try {
    const r = await fetch(`${COMFY_URL}/object_info/${encodeURIComponent(nodeName)}`, {
      signal: AbortSignal.timeout(3000),
    });
    if (!r.ok) return null;
    const d = (await r.json()) as Record<string, any>;
    return d?.[nodeName] || null;
  } catch {
    return null;
  }
}

function comboList(info: any, field: string): string[] {
  const spec = info?.input?.required?.[field] ?? info?.input?.optional?.[field];
  if (!spec) return [];
  if (Array.isArray(spec[0])) return spec[0].map(String);
  if (spec[0] === "COMBO" && Array.isArray(spec[1]?.options)) return spec[1].options.map(String);
  return [];
}

async function detectComfyModels() {
  const [clipInfo, unetInfo, loraInfo, tgInfo] = await Promise.all([
    comfyInfo("CLIPLoader"),
    comfyInfo("UNETLoader"),
    comfyInfo("LoraLoaderModelOnly"),
    comfyInfo("TextGenerateV2"),
  ]);
  const online = Boolean(clipInfo || unetInfo);
  const clips = comboList(clipInfo, "clip_name");
  const unets = comboList(unetInfo, "unet_name");
  const loras = comboList(loraInfo, "lora_name");

  const qwenVlClip =
    clips.find((c) => /qwen3vl_8b/i.test(c)) ||
    clips.find((c) => /qwen3vl_4b/i.test(c)) ||
    clips.find((c) => /qwen.*vl/i.test(c)) ||
    null;

  const qwen21Unet = unets.find((u) => /qwen_image_2\.1/i.test(u)) || null;
  const qwen21Lora = loras.find((l) => /qwen_image_2\.1_turbo/i.test(l)) || null;
  const krea2Unet = unets.find((u) => /krea2/i.test(u)) || null;
  const krea2Clip =
    clips.find((c) => /qwen3vl_4b/i.test(c)) ||
    clips.find((c) => /qwen3vl_8b/i.test(c)) ||
    null;

  return {
    online,
    textGenReady: Boolean(online && tgInfo && qwenVlClip),
    qwenVlClip,
    qwen21Ready: Boolean(online && qwen21Unet && qwenVlClip),
    qwen21Unet,
    qwen21Lora,
    krea2Ready: Boolean(online && krea2Unet && krea2Clip),
    krea2Unet,
    krea2Clip,
  };
}

export async function getInstagramStatus(root: string, pythonBin: string, tunnelPublicUrl = "") {
  const cfg = loadInstagramConfig(root);
  const comfy = await detectComfyModels();
  const instagrapiInstalled = isInstagrapiInstalled(pythonBin);
  return {
    method: cfg.method,
    accountHandle: cfg.accountHandle || cfg.username || "",
    graphConfigured: Boolean(cfg.accessToken && cfg.igUserId),
    graphIgUserId: cfg.igUserId,
    publicBaseUrl: cfg.publicBaseUrl,
    useTempHost: cfg.useTempHost,
    directConfigured: Boolean(cfg.username && cfg.password),
    directUsername: cfg.username,
    instagrapiInstalled,
    webAutoShare: cfg.webAutoShare !== false,
    chromeAvailable: Boolean(findChromeBinary()),
    webProfileExists: existsSync(join(dataDir(root), "chrome_profile", "Default")),
    tunnelPublicUrl,
    comfyOnline: comfy.online,
    textGenReady: comfy.textGenReady,
    qwen21Ready: comfy.qwen21Ready,
    krea2Ready: comfy.krea2Ready,
    history: loadPublishHistory(root),
  };
}

export async function installInstagrapi(pythonBin: string): Promise<{ ok: boolean; log: string }> {
  return new Promise((resolvePromise, rejectPromise) => {
    const proc = spawn(
      pythonBin,
      ["-m", "pip", "install", "--no-warn-script-location", "--prefer-binary", "instagrapi", "pillow"],
      { stdio: ["ignore", "pipe", "pipe"] }
    );
    let out = "";
    proc.stdout?.on("data", (d) => { out += d.toString(); });
    proc.stderr?.on("data", (d) => { out += d.toString(); });
    proc.on("error", (err) => rejectPromise(err));
    proc.on("close", (code) => {
      if (code === 0) resolvePromise({ ok: true, log: out.slice(-1500) });
      else rejectPromise(new Error(`Installazione instagrapi fallita (codice ${code}): ${out.slice(-500)}`));
    });
  });
}

async function uploadBufferToComfy(buf: Buffer, filename: string): Promise<string> {
  const form = new FormData();
  form.append("image", new Blob([new Uint8Array(buf)], { type: "image/png" }), filename);
  form.append("overwrite", "true");
  const r = await fetch(`${COMFY_URL}/upload/image`, { method: "POST", body: form });
  if (!r.ok) throw new Error(`Upload immagine a ComfyUI fallito (HTTP ${r.status})`);
  const d = (await r.json()) as { name?: string };
  return d.name || filename;
}

async function queueAndWaitComfy(graph: Record<string, any>, timeoutMs = 120000): Promise<any> {
  const clientId = `wox_ig_${randomUUID().slice(0, 8)}`;
  const r = await fetch(`${COMFY_URL}/prompt`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ prompt: graph, client_id: clientId }),
  });
  const body = (await r.json().catch(() => ({}))) as any;
  if (!r.ok || !body.prompt_id) {
    throw new Error(body?.error?.message || `ComfyUI ha rifiutato il workflow (HTTP ${r.status})`);
  }
  const promptId = String(body.prompt_id);
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await new Promise((res) => setTimeout(res, 500));
    const hr = await fetch(`${COMFY_URL}/history/${encodeURIComponent(promptId)}`);
    if (!hr.ok) continue;
    const hist = (await hr.json()) as Record<string, any>;
    const entry = hist?.[promptId];
    if (!entry) continue;
    if (entry.status?.status_str === "error") {
      const msg = (entry.status?.messages || []).find((m: any) => m?.[0] === "execution_error")?.[1]?.exception_message;
      throw new Error(msg || "Errore durante l'esecuzione su ComfyUI");
    }
    if (entry.outputs && Object.keys(entry.outputs).length > 0) {
      return entry;
    }
  }
  throw new Error("Timeout esecuzione ComfyUI");
}

export function resolveLocalMediaFile(root: string, mediaUrl: string): { filePath: string; mime: string } | null {
  if (!mediaUrl) return null;
  // 1. /api/history/:id/files/:file
  const histMatch = /^\/api\/history\/([^/]+)\/files\/(.+)$/.exec(mediaUrl.split("?")[0]);
  if (histMatch) {
    const id = decodeURIComponent(histMatch[1]).replace(/[^a-zA-Z0-9_-]/g, "");
    const file = decodeURIComponent(histMatch[2]).replace(/^(\.\.[/\\])+/, "");
    const p = join(root, "out", "history", id, file);
    if (existsSync(p)) return { filePath: p, mime: guessMime(p) };
  }
  // 2. /api/social/instagram/media/:file
  const igMatch = /^\/api\/social\/instagram\/media\/([^/?]+)$/.exec(mediaUrl.split("?")[0]);
  if (igMatch) {
    const file = decodeURIComponent(igMatch[1]).replace(/[^a-zA-Z0-9._-]/g, "");
    const p = join(dataDir(root), "media", file);
    if (existsSync(p)) return { filePath: p, mime: guessMime(p) };
  }
  // 3. /api/fs/file?path=...
  if (mediaUrl.startsWith("/api/fs/file")) {
    try {
      const u = new URL(mediaUrl, "http://local");
      const rawPath = u.searchParams.get("path");
      if (rawPath && existsSync(rawPath)) return { filePath: resolve(rawPath), mime: guessMime(rawPath) };
    } catch { /* ignore */ }
  }
  return null;
}

function guessMime(p: string): string {
  const e = extname(p).toLowerCase();
  if (e === ".jpg" || e === ".jpeg") return "image/jpeg";
  if (e === ".png") return "image/png";
  if (e === ".webp") return "image/webp";
  if (e === ".mp4" || e === ".m4v") return "video/mp4";
  if (e === ".mov") return "video/quicktime";
  if (e === ".webm") return "video/webm";
  return "application/octet-stream";
}

function decodeDataUrl(dataUrl: string): { buf: Buffer; ext: string; mime: string } | null {
  const m = /^data:([^;]+);base64,(.+)$/.exec(dataUrl);
  if (!m) return null;
  const mime = m[1].toLowerCase();
  const ext = mime.includes("mp4") ? ".mp4" : mime.includes("jpeg") || mime.includes("jpg") ? ".jpg" : mime.includes("webp") ? ".webp" : ".png";
  return { buf: Buffer.from(m[2], "base64"), ext, mime };
}

function parseCaptionAndTags(rawText: string, desiredCount: number): { caption: string; hashtags: string[] } {
  const cleaned = String(rawText || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();

  // 1. Try JSON parse first
  try {
    const jsonMatch = /\{[\s\S]*\}/.exec(cleaned);
    if (jsonMatch) {
      const obj = JSON.parse(jsonMatch[0]);
      if (typeof obj.caption === "string") {
        const tags = Array.isArray(obj.hashtags)
          ? obj.hashtags.map((t: any) => String(t).trim()).filter(Boolean)
          : [];
        const normTags = normalizeHashtags(tags, desiredCount);
        const cap = obj.caption.replace(/(^|\s)#[a-zA-Z0-9_\u00C0-\u024F]+/g, "").replace(/\n{3,}/g, "\n\n").trim();
        if (cap) return { caption: cap, hashtags: normTags };
      }
    }
  } catch { /* fall through to text parsing */ }

  // 2. Plain text extraction: pull all #hashtags and clean caption body
  const foundTags = cleaned.match(/#[a-zA-Z0-9_\u00C0-\u024F]+/g) || [];
  const capOnly = cleaned
    .replace(/^(?:caption|descrizione|testo)\s*:\s*/i, "")
    .replace(/(?:^|\n)\s*(?:hashtag[s]?|tag)\s*:\s*[\s\S]*$/i, "")
    .replace(/(^|\s)#[a-zA-Z0-9_\u00C0-\u024F]+/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return {
    caption: capOnly || cleaned,
    hashtags: normalizeHashtags(foundTags, desiredCount),
  };
}

function normalizeHashtags(tags: string[], maxCount: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const clean = raw
      .replace(/^#+/, "")
      .replace(/[^a-zA-Z0-9_\u00C0-\u024F]/g, "")
      .trim();
    if (!clean || clean.length < 2) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(`#${clean}`);
    if (out.length >= maxCount) break;
  }
  return out;
}

function fallbackEnhanceCaption(rawCaption: string, imagePrompt: string, tone: string, tagCount: number) {
  const base = (rawCaption || imagePrompt || "Nuova creazione visiva realizzata con Wox Cinema Studio PRO").trim();
  const toneEmoji: Record<string, string> = {
    coinvolgente: "✨",
    professionale: "🎯",
    minimal: "🤍",
    storytelling: "📖",
    divertente: "🔥",
    promo: "🚀",
  };
  const emo = toneEmoji[tone] || "✨";
  const ctaByTone: Record<string, string> = {
    coinvolgente: "Cosa ne pensi? Scrivimelo nei commenti! 👇",
    professionale: "Salva il post per ispirazione e condividi la tua opinione.",
    minimal: "—",
    storytelling: "Ogni dettaglio racconta una storia. Qual è la tua parte preferita?",
    divertente: "Tagga qualcuno che deve assolutamente vederlo! 😂👇",
    promo: "Scopri di più e salva questo post per non perderlo! 🔖",
  };
  const words = `${rawCaption} ${imagePrompt}`
    .toLowerCase()
    .replace(/[^a-z0-9\u00C0-\u024F\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !["della", "dello", "degli", "delle", "nella", "nello", "questo", "questa", "quello", "come", "sono", "alla", "con", "per", "una"].includes(w));
  const defaults = [
    "instagram", "instagood", "photography", "visualart", "creative", "cinematic",
    "aiart", "contentcreator", "italia", "estetica", "inspiration", "reelsitalia",
    "digitalart", "storytelling", "woxstudio",
  ];
  const tags = normalizeHashtags([...words.slice(0, 8), ...defaults], tagCount);
  const caption = `${emo} ${base.charAt(0).toUpperCase()}${base.slice(1)}${/[.!?]$/.test(base) ? "" : "."}\n\n${ctaByTone[tone] || ctaByTone.coinvolgente}`;
  return { caption, hashtags: tags, engine: "local-fallback" };
}

export async function enhanceInstagramCaption(opts: {
  root: string;
  rawCaption?: string;
  description?: string;
  imagePrompt?: string;
  mediaUrl?: string;
  mediaDataUrl?: string;
  mediaType?: "image" | "video";
  tone?: string;
  language?: string;
  tagCount?: number;
  hashtagCount?: number;
}): Promise<{ caption: string; hashtags: string[]; engine: string }> {
  const tone = opts.tone || "coinvolgente";
  const rawCount = Number(opts.tagCount ?? opts.hashtagCount);
  const tagCount = Math.max(1, Math.min(30, Number.isFinite(rawCount) && rawCount > 0 ? rawCount : 5));
  const rawCaption = String(opts.rawCaption ?? opts.description ?? "").trim();
  const imagePrompt = String(opts.imagePrompt || "").trim();

  const comfy = await detectComfyModels();
  if (!comfy.textGenReady || !comfy.qwenVlClip) {
    return fallbackEnhanceCaption(rawCaption, imagePrompt, tone, tagCount);
  }

  // Optionally upload the photo so Qwen3-VL actually SEES the image!
  let comfyImageName: string | null = null;
  if (opts.mediaType !== "video") {
    try {
      let buf: Buffer | null = null;
      if (opts.mediaDataUrl) {
        const dec = decodeDataUrl(opts.mediaDataUrl);
        if (dec) buf = dec.buf;
      } else if (opts.mediaUrl) {
        const local = resolveLocalMediaFile(opts.root, opts.mediaUrl);
        if (local && local.mime.startsWith("image/")) {
          buf = readFileSync(local.filePath);
        }
      }
      if (buf && buf.length > 100) {
        comfyImageName = await uploadBufferToComfy(buf, `ig_cap_${Date.now()}.png`);
      }
    } catch {
      comfyImageName = null;
    }
  }

  const toneDesc: Record<string, string> = {
    coinvolgente: "coinvolgente, caldo e autentico, con un hook iniziale forte e una call-to-action finale",
    professionale: "professionale, curato, autorevole e pulito",
    minimal: "minimalista, elegante, breve ed estetico (massimo 2-3 righe essenziali)",
    storytelling: "narrativo ed emozionale, stile storytelling personale",
    divertente: "ironico, brillante, virale e leggero",
    promo: "persuasivo orientato al marketing con forte call-to-action finale",
  };

  const contextLines = [
    rawCaption ? `Bozza descrizione dell'utente: "${rawCaption}"` : "",
    imagePrompt ? `Prompt/tema dell'immagine: "${imagePrompt}"` : "",
    opts.mediaType === "video" ? "Tipo contenuto: Video / Instagram Reel." : "Tipo contenuto: Post fotografico Instagram.",
  ].filter(Boolean).join("\n");

  const userPrompt = `Sei un esperto Social Media Manager italiano per Instagram.
${comfyImageName ? "Osserva attentamente l'immagine allegata e usa anche le indicazioni dell'utente qui sotto." : "Usa le indicazioni dell'utente qui sotto."}
${contextLines || "Crea una descrizione accattivante per questo contenuto."}

Compito:
1. Migliora e riscrivi la descrizione in italiano con tono ${toneDesc[tone] || toneDesc.coinvolgente}. Usa emoji ben dosate e vai a capo per renderla leggibile su smartphone. NON inserire gli hashtag dentro il campo caption.
2. Genera esattamente ${tagCount} hashtag mirati e ad alto potenziale di scoperta (mix italiano e inglese pertinenti al soggetto reale).

Rispondi ESCLUSIVAMENTE con un JSON valido in questo formato esatto (senza testo prima o dopo):
{"caption": "...", "hashtags": ["#tag1", "#tag2"]}`;

  const clipType = /qwen3vl_4b/i.test(comfy.qwenVlClip) ? "krea2" : "qwen_image";
  const graph: Record<string, any> = {
    "1": {
      class_type: "CLIPLoader",
      inputs: { clip_name: comfy.qwenVlClip, type: clipType, device: "default" },
    },
    "2": {
      class_type: "TextGenerateV2",
      inputs: {
        clip: ["1", 0],
        prompt: userPrompt,
        max_length: 512,
        sampling_mode: "on",
        "sampling_mode.temperature": 0.72,
        "sampling_mode.top_k": 40,
        "sampling_mode.top_p": 0.9,
        "sampling_mode.min_p": 0.05,
        "sampling_mode.repetition_penalty": 1.06,
        "sampling_mode.presence_penalty": 0,
        "sampling_mode.seed": Math.floor(Math.random() * 2_000_000_000),
        thinking: false,
        use_default_template: true,
        mtp: "off",
      },
    },
    "3": {
      class_type: "PreviewAny",
      inputs: { source: ["2", 0] },
    },
  };

  if (comfyImageName) {
    graph["4"] = {
      class_type: "LoadImage",
      inputs: { image: comfyImageName },
    };
    graph["2"].inputs["images.image1"] = ["4", 0];
  }

  try {
    const entry = await queueAndWaitComfy(graph, 90000);
    const textOut = entry?.outputs?.["3"]?.text?.[0] || "";
    if (!textOut) return fallbackEnhanceCaption(rawCaption, imagePrompt, tone, tagCount);
    const parsed = parseCaptionAndTags(String(textOut), tagCount);
    return {
      caption: parsed.caption,
      hashtags: parsed.hashtags.length ? parsed.hashtags : fallbackEnhanceCaption(rawCaption, imagePrompt, tone, tagCount).hashtags,
      engine: `ComfyUI · ${comfy.qwenVlClip}${comfyImageName ? " (Vision)" : ""}`,
    };
  } catch (err) {
    console.warn("[social-instagram] ComfyUI TextGenerateV2 fallback:", (err as Error)?.message || err);
    return fallbackEnhanceCaption(rawCaption, imagePrompt, tone, tagCount);
  }
}

const IG_RATIOS: Record<string, { w: number; h: number }> = {
  "4:5": { w: 896, h: 1120 },
  "1:1": { w: 1024, h: 1024 },
  "9:16": { w: 768, h: 1344 },
  "16:9": { w: 1344, h: 768 },
};

export async function generateInstagramImage(opts: {
  root: string;
  prompt: string;
  aspect?: string;
  model?: "qwen" | "krea2";
}): Promise<{ url: string; fileName: string; width: number; height: number; modelUsed: string }> {
  const prompt = String(opts.prompt || "").trim();
  if (!prompt) throw new Error("Descrivi l'immagine che vuoi generare.");

  const comfy = await detectComfyModels();
  if (!comfy.online) throw new Error("ComfyUI non è raggiungibile su 127.0.0.1:8188.");

  const dims = IG_RATIOS[opts.aspect || "4:5"] || IG_RATIOS["4:5"];
  const wantKrea = opts.model === "krea2" || (!comfy.qwen21Ready && comfy.krea2Ready);
  const seed = Math.floor(Math.random() * 2_000_000_000);

  let graph: Record<string, any>;
  let modelUsed = "";
  const pxcWorkflows = join(opts.root, "photocraft", "pxc", "workflows");

  if (wantKrea && comfy.krea2Ready) {
    modelUsed = "Krea 2 Turbo (8 step)";
    const wfPath = join(pxcWorkflows, "krea2-turbo-t2i.json");
    if (existsSync(wfPath)) {
      graph = JSON.parse(readFileSync(wfPath, "utf-8"));
      graph["2"].inputs.clip_name = comfy.krea2Clip;
      graph["4"].inputs.text = prompt;
      delete graph["11"]; delete graph["13"]; delete graph["14"];
      graph["8"].inputs.width = dims.w;
      graph["8"].inputs.height = dims.h;
      graph["40"].inputs.seed = seed;
      graph["40"].inputs.steps = 8;
    } else {
      throw new Error("Workflow krea2-turbo-t2i.json non trovato (esegui Auto-Install).");
    }
  } else if (comfy.qwen21Ready) {
    modelUsed = "Qwen Image 2.1 Turbo (8 step)";
    const wfPath = join(pxcWorkflows, "qwen-image-21-t2i.json");
    if (existsSync(wfPath)) {
      graph = JSON.parse(readFileSync(wfPath, "utf-8"));
      graph["8"].inputs.prompt = prompt;
      delete graph["14"]; delete graph["15"]; delete graph["16"]; delete graph["17"];
      graph["9"].inputs.width = dims.w;
      graph["9"].inputs.height = dims.h;
      if (comfy.qwen21Lora && graph["2"]) {
        graph["2"].inputs.lora_name = comfy.qwen21Lora;
        graph["2"].inputs.strength_model = 1;
        graph["10"].inputs.steps = 8;
      } else {
        graph["3"].inputs.model = ["1", 0];
        delete graph["2"];
        graph["10"].inputs.steps = 25;
      }
      graph["10"].inputs.seed = seed;
    } else {
      throw new Error("Workflow qwen-image-21-t2i.json non trovato (esegui Auto-Install).");
    }
  } else {
    throw new Error("Nessun modello immagine (Qwen Image 2.1 o Krea 2 Turbo) pronto su ComfyUI.");
  }

  const entry = await queueAndWaitComfy(graph, 180000);
  const outputs = entry?.outputs || {};
  let imgInfo: any = null;
  for (const nid of ["12", "60", ...Object.keys(outputs)]) {
    if (Array.isArray(outputs[nid]?.images) && outputs[nid].images.length > 0) {
      imgInfo = outputs[nid].images[0];
      break;
    }
  }
  if (!imgInfo) throw new Error("Nessuna immagine restituita da ComfyUI.");

  const q = new URLSearchParams({
    filename: imgInfo.filename,
    subfolder: imgInfo.subfolder || "",
    type: imgInfo.type || "temp",
  });
  const imgResp = await fetch(`${COMFY_URL}/view?${q.toString()}`);
  if (!imgResp.ok) throw new Error(`Impossibile scaricare l'immagine generata (HTTP ${imgResp.status})`);
  const buf = Buffer.from(await imgResp.arrayBuffer());

  const fileName = `ig_${Date.now()}_${randomBytes(3).toString("hex")}.png`;
  const savedPath = join(dataDir(opts.root), "media", fileName);
  writeFileSync(savedPath, buf);

  return {
    url: `/api/social/instagram/media/${encodeURIComponent(fileName)}`,
    fileName,
    width: dims.w,
    height: dims.h,
    modelUsed,
  };
}

function convertImageToJpeg(pythonBin: string, inputPath: string, outputPath: string): void {
  const py = `
import sys
from PIL import Image, ImageOps
src, dst = sys.argv[1], sys.argv[2]
im = ImageOps.exif_transpose(Image.open(src))
if im.mode in ("RGBA", "LA", "P"):
    bg = Image.new("RGB", im.size, (255, 255, 255))
    rgba = im.convert("RGBA")
    bg.paste(rgba, mask=rgba.split()[3])
    im = bg
else:
    im = im.convert("RGB")
im.save(dst, "JPEG", quality=95, optimize=True)
`;
  const r = spawnSync(pythonBin, ["-c", py, inputPath, outputPath], { timeout: 30000, encoding: "utf-8" });
  if (r.status !== 0) {
    throw new Error(`Conversione JPEG per Instagram fallita: ${r.stderr || r.stdout}`);
  }
}

async function uploadToTemporaryHost(filePath: string, fileName: string, mime: string): Promise<string> {
  const buf = readFileSync(filePath);
  const fd = new FormData();
  fd.append("reqtype", "fileupload");
  fd.append("time", "1h");
  fd.append("fileToUpload", new Blob([new Uint8Array(buf)], { type: mime }), fileName);
  const r = await fetch("https://litterbox.catbox.moe/resources/internals/api.php", {
    method: "POST",
    body: fd,
    signal: AbortSignal.timeout(90000),
  });
  const text = (await r.text()).trim();
  if (!r.ok || !text.startsWith("https://")) {
    throw new Error(`Host temporaneo non disponibile (${r.status}): ${text.slice(0, 120)}. Imposta un URL pubblico o avvia il Tunnel WoxOS.`);
  }
  return text;
}

async function publishViaMetaGraphApi(opts: {
  cfg: InstagramConfig;
  localPath: string;
  mime: string;
  mediaType: "image" | "video";
  postType: IgPostType;
  fullCaption: string;
  tunnelPublicUrl?: string;
}): Promise<{ mediaId: string; permalink?: string }> {
  const { cfg, localPath, mime, mediaType, postType, fullCaption, tunnelPublicUrl } = opts;
  if (!cfg.accessToken || !cfg.igUserId) {
    throw new Error("Configura prima Access Token e Instagram Business Account ID in ⚙️ Configura Instagram.");
  }

  let publicMediaUrl = "";
  const baseUrl = (cfg.publicBaseUrl || tunnelPublicUrl || "").replace(/\/$/, "");
  if (baseUrl && baseUrl.startsWith("https://")) {
    const token = `${randomBytes(12).toString("hex")}${extname(localPath)}`;
    publicMediaTokens.set(token, {
      filePath: localPath,
      mime,
      expiresAt: Date.now() + 20 * 60 * 1000,
    });
    publicMediaUrl = `${baseUrl}/api/social/instagram/public/${encodeURIComponent(token)}`;
  } else if (cfg.useTempHost) {
    publicMediaUrl = await uploadToTemporaryHost(localPath, basename(localPath), mime);
  } else {
    throw new Error("Meta Graph API richiede un URL HTTPS pubblico per il file (attiva il Tunnel WoxOS, imposta Public Base URL, oppure abilita l'host temporaneo 1h).");
  }

  const graphBase = `https://graph.facebook.com/v21.0/${encodeURIComponent(cfg.igUserId)}`;
  const createParams = new URLSearchParams({ access_token: cfg.accessToken });
  if (postType === "story") {
    createParams.set("media_type", "STORIES");
    createParams.set(mediaType === "video" ? "video_url" : "image_url", publicMediaUrl);
  } else if (mediaType === "video" || postType === "reel") {
    createParams.set("media_type", "REELS");
    createParams.set("video_url", publicMediaUrl);
    if (fullCaption) createParams.set("caption", fullCaption);
  } else {
    createParams.set("image_url", publicMediaUrl);
    if (fullCaption) createParams.set("caption", fullCaption);
  }

  const cResp = await fetch(`${graphBase}/media`, { method: "POST", body: createParams });
  const cJson = (await cResp.json().catch(() => ({}))) as any;
  if (!cResp.ok || !cJson.id) {
    throw new Error(cJson?.error?.message || `Meta Graph API creazione media fallita (HTTP ${cResp.status})`);
  }
  const creationId = String(cJson.id);

  // Poll container status (required for video/reels, also safe for images)
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    const stResp = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(creationId)}?fields=status_code,status&access_token=${encodeURIComponent(cfg.accessToken)}`
    );
    const stJson = (await stResp.json().catch(() => ({}))) as any;
    const code = String(stJson?.status_code || "").toUpperCase();
    if (code === "FINISHED" || code === "PUBLISHED" || (!code && mediaType === "image")) break;
    if (code === "ERROR" || code === "EXPIRED") {
      throw new Error(`Instagram elaborazione media fallita: ${stJson?.status || code}`);
    }
    await new Promise((r) => setTimeout(r, 2500));
  }

  const pubParams = new URLSearchParams({
    creation_id: creationId,
    access_token: cfg.accessToken,
  });
  const pResp = await fetch(`${graphBase}/media_publish`, { method: "POST", body: pubParams });
  const pJson = (await pResp.json().catch(() => ({}))) as any;
  if (!pResp.ok || !pJson.id) {
    throw new Error(pJson?.error?.message || `Meta Graph API pubblicazione fallita (HTTP ${pResp.status})`);
  }
  const mediaId = String(pJson.id);

  let permalink: string | undefined;
  try {
    const metaResp = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(mediaId)}?fields=permalink&access_token=${encodeURIComponent(cfg.accessToken)}`
    );
    const metaJson = (await metaResp.json().catch(() => ({}))) as any;
    if (metaJson?.permalink) permalink = String(metaJson.permalink);
  } catch { /* ignore */ }

  return { mediaId, permalink };
}

async function publishViaInstagrapi(opts: {
  root: string;
  pythonBin: string;
  cfg: InstagramConfig;
  localPath: string;
  mediaType: "image" | "video";
  postType: IgPostType;
  fullCaption: string;
  verificationCode?: string;
}): Promise<{ mediaId: string; permalink?: string }> {
  const { root, pythonBin, cfg, localPath, mediaType, postType, fullCaption, verificationCode } = opts;
  if (!cfg.username || !cfg.password) {
    throw new Error("Inserisci Username e Password Instagram in ⚙️ Configura Instagram.");
  }
  if (!isInstagrapiInstalled(pythonBin)) {
    throw new Error("Libreria Python 'instagrapi' non ancora installata. Clicca 'Installa instagrapi' nelle impostazioni Account Instagram.");
  }

  const sessionPath = join(dataDir(root), "ig_session.json");
  const py = `
import json, os, sys
from pathlib import Path
from instagrapi import Client

session_file = Path(sys.argv[1])
username = os.environ["IG_USER"]
password = os.environ["IG_PASS"]
totp = os.environ.get("IG_TOTP", "").strip()
media_path = sys.argv[2]
media_type = sys.argv[3]
post_type = sys.argv[4]
caption = os.environ.get("IG_CAPTION", "")

cl = Client()
if session_file.exists():
    try:
        cl.load_settings(str(session_file))
    except Exception:
        pass

if totp:
    cl.login(username, password, verification_code=totp)
else:
    cl.login(username, password)

try:
    cl.dump_settings(str(session_file))
except Exception:
    pass

if post_type == "story":
    if media_type == "video":
        res = cl.video_upload_to_story(media_path)
    else:
        res = cl.photo_upload_to_story(media_path)
elif media_type == "video" or post_type == "reel":
    res = cl.clip_upload(media_path, caption=caption)
else:
    res = cl.photo_upload(media_path, caption=caption)

code = getattr(res, "code", None)
pk = str(getattr(res, "pk", "") or getattr(res, "id", ""))
permalink = f"https://www.instagram.com/p/{code}/" if code else (f"https://www.instagram.com/{username}/" if username else "")
print("WOX_IG_RESULT:" + json.dumps({"mediaId": pk, "permalink": permalink}))
`;

  return new Promise((resolvePromise, rejectPromise) => {
    const proc = spawn(pythonBin, ["-c", py, sessionPath, localPath, mediaType, postType], {
      env: {
        ...process.env,
        IG_USER: cfg.username,
        IG_PASS: cfg.password,
        IG_TOTP: verificationCode || "",
        IG_CAPTION: fullCaption,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    proc.stdout?.on("data", (d) => { stdout += d.toString(); });
    proc.stderr?.on("data", (d) => { stderr += d.toString(); });
    proc.on("error", (err) => rejectPromise(err));
    proc.on("close", (code) => {
      const marker = stdout.split("\n").find((l) => l.startsWith("WOX_IG_RESULT:"));
      if (code === 0 && marker) {
        try {
          const parsed = JSON.parse(marker.slice("WOX_IG_RESULT:".length));
          resolvePromise(parsed);
          return;
        } catch { /* fall through */ }
      }
      const errMsg = (stderr || stdout).trim().split("\n").slice(-4).join(" | ");
      rejectPromise(new Error(`Pubblicazione Instagram fallita: ${errMsg || `codice ${code}`}`));
    });
  });
}

// ---------- Automated Chrome Web Publishing (CDP + Persistent Profile) ----------

const IG_CHROME_PORT = 9245;

export interface WebPublishProgress {
  running: boolean;
  step: string;
  waitingLogin: boolean;
  startedAt: number | null;
}

const webProgress: WebPublishProgress = {
  running: false,
  step: "",
  waitingLogin: false,
  startedAt: null,
};

export function getWebPublishProgress(): WebPublishProgress {
  return { ...webProgress };
}

function findChromeBinary(): string | null {
  const envBin = process.env.WOX_CHROME_BIN || process.env.CHROME_BIN;
  const candidates = [
    envBin,
    join(homedir(), ".local", "bin", "google-chrome"),
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/snap/bin/chromium",
  ].filter(Boolean) as string[];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  for (const name of ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"]) {
    const r = spawnSync("which", [name], { encoding: "utf-8", timeout: 2500 });
    const p = (r.stdout || "").trim();
    if (r.status === 0 && p && existsSync(p)) return p;
  }
  return null;
}

async function getChromeTargets(): Promise<any[] | null> {
  try {
    const r = await fetch(`http://127.0.0.1:${IG_CHROME_PORT}/json`, { signal: AbortSignal.timeout(1500) });
    if (!r.ok) return null;
    const arr = await r.json();
    return Array.isArray(arr) ? arr : null;
  } catch {
    return null;
  }
}

function syncRealChromeProfile(profileDir: string): boolean {
  const marker = join(profileDir, ".synced_from_chrome_v1");
  if (existsSync(marker)) return true;

  const srcRoot = join(homedir(), ".config", "google-chrome");
  const srcDef = join(srcRoot, "Default");
  if (!existsSync(srcDef)) return false;

  const dstDef = join(profileDir, "Default");
  mkdirSync(dstDef, { recursive: true });

  const safeCopyFile = (src: string, dst: string) => {
    try {
      if (existsSync(src)) copyFileSync(src, dst);
    } catch { /* ignore locked/missing */ }
  };

  const safeCopyDir = (src: string, dst: string) => {
    try {
      if (!existsSync(src)) return;
      rmSync(dst, { recursive: true, force: true });
      cpSync(src, dst, {
        recursive: true,
        force: true,
        filter: (p) => !/(?:^|\/)(?:LOCK|Singleton.*|.*-journal)$/i.test(p),
      });
    } catch { /* ignore */ }
  };

  // Copy real Chrome profile state so Chrome opens as normal user profile (NOT empty/guest/incognito)
  safeCopyFile(join(srcRoot, "Local State"), join(profileDir, "Local State"));
  for (const fname of [
    "Cookies",
    "Preferences",
    "Secure Preferences",
    "Bookmarks",
    "Login Data",
    "Login Data For Account",
    "Web Data",
  ]) {
    safeCopyFile(join(srcDef, fname), join(dstDef, fname));
  }

  // Mark exit_type as Normal so Chrome never shows "Restore pages?" popup
  const dstPrefs = join(dstDef, "Preferences");
  try {
    if (existsSync(dstPrefs)) {
      const prefs = JSON.parse(readFileSync(dstPrefs, "utf-8"));
      if (prefs && typeof prefs === "object") {
        prefs.profile = { ...(prefs.profile || {}), exit_type: "Normal", exited_cleanly: true };
        writeFileSync(dstPrefs, JSON.stringify(prefs), "utf-8");
      }
    }
  } catch { /* ignore */ }

  safeCopyDir(join(srcDef, "Local Storage"), join(dstDef, "Local Storage"));
  safeCopyDir(join(srcDef, "Session Storage"), join(dstDef, "Session Storage"));

  // Copy Instagram IndexedDB folders if present
  const srcIdb = join(srcDef, "IndexedDB");
  if (existsSync(srcIdb)) {
    const dstIdb = join(dstDef, "IndexedDB");
    mkdirSync(dstIdb, { recursive: true });
    try {
      for (const entry of readdirSync(srcIdb)) {
        if (entry.toLowerCase().includes("instagram")) {
          safeCopyDir(join(srcIdb, entry), join(dstIdb, entry));
        }
      }
    } catch { /* ignore */ }
  }

  writeFileSync(marker, new Date().toISOString(), "utf-8");
  return true;
}

async function ensureInstagramChrome(root: string): Promise<any[]> {
  let targets = await getChromeTargets();
  if (targets) return targets;

  const chromeBin = findChromeBinary();
  if (!chromeBin) {
    throw new Error("Google Chrome / Chromium non trovato sul sistema.");
  }
  const profileDir = join(dataDir(root), "chrome_profile");
  mkdirSync(profileDir, { recursive: true });
  // Sync real Chrome profile (theme, bookmarks, Instagram cookies/session) so it opens in normal mode, not guest/incognito
  syncRealChromeProfile(profileDir);

  const env = { ...process.env };
  if (!env.DISPLAY && !env.WAYLAND_DISPLAY) env.DISPLAY = ":0";

  const child = spawn(
    chromeBin,
    [
      `--remote-debugging-port=${IG_CHROME_PORT}`,
      `--user-data-dir=${profileDir}`,
      "--profile-directory=Default",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-blink-features=AutomationControlled",
      "--new-window",
      "--window-size=1180,880",
      "https://www.instagram.com/",
    ],
    { detached: true, stdio: "ignore", env },
  );
  child.unref();

  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 350));
    targets = await getChromeTargets();
    if (targets && targets.some((t) => t.type === "page")) return targets;
  }
  throw new Error("Chrome avviato ma la porta di controllo remoto non ha risposto.");
}

async function connectCdp(wsUrl: string) {
  const ws = new WebSocket(wsUrl);
  await new Promise<void>((resolveWs, rejectWs) => {
    const timer = setTimeout(() => rejectWs(new Error("Timeout connessione WebSocket Chrome CDP")), 8000);
    ws.onopen = () => { clearTimeout(timer); resolveWs(); };
    ws.onerror = () => { clearTimeout(timer); rejectWs(new Error("Errore connessione Chrome CDP")); };
  });

  let nextId = 0;
  const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  const listeners: ((method: string, params: any) => void)[] = [];
  ws.onmessage = (ev) => {
    try {
      const m = JSON.parse(String(ev.data));
      if (m.id && pending.has(m.id)) {
        const { resolve: res, reject: rej } = pending.get(m.id)!;
        pending.delete(m.id);
        if (m.error) rej(new Error(m.error.message || "CDP error"));
        else res(m.result);
      } else if (m.method) {
        for (const fn of listeners) {
          try { fn(m.method, m.params); } catch { /* ignore */ }
        }
      }
    } catch { /* ignore */ }
  };

  const send = (method: string, params: Record<string, any> = {}): Promise<any> =>
    new Promise((resolveCmd, rejectCmd) => {
      const id = ++nextId;
      const timer = setTimeout(() => {
        pending.delete(id);
        rejectCmd(new Error(`CDP timeout: ${method}`));
      }, 20000);
      pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolveCmd(v); },
        reject: (e) => { clearTimeout(timer); rejectCmd(e); },
      });
      ws.send(JSON.stringify({ id, method, params }));
    });

  const evalJs = async <T = any>(expression: string): Promise<T> => {
    const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (r?.exceptionDetails) {
      throw new Error(r.exceptionDetails.text || "JS eval error su Instagram");
    }
    return r?.result?.value as T;
  };

  return {
    send,
    evalJs,
    onEvent: (fn: (method: string, params: any) => void) => { listeners.push(fn); },
    close: () => { try { ws.close(); } catch { /* ignore */ } },
  };
}

export async function openInstagramChromeLogin(root: string): Promise<{ ok: true; message: string }> {
  const targets = await ensureInstagramChrome(root);
  const page = targets.find((t) => t.type === "page" && String(t.url || "").includes("instagram.com"))
    || targets.find((t) => t.type === "page");
  if (page?.webSocketDebuggerUrl) {
    const cdp = await connectCdp(page.webSocketDebuggerUrl);
    try {
      await cdp.send("Page.bringToFront");
      if (!String(page.url || "").includes("instagram.com")) {
        await cdp.send("Page.navigate", { url: "https://www.instagram.com/" });
      }
    } finally {
      cdp.close();
    }
  }
  return { ok: true, message: "Finestra Chrome Instagram aperta! Effettua l'accesso una sola volta: i cookie verranno ricordati per le pubblicazioni future." };
}

async function publishViaChromeWeb(opts: {
  root: string;
  localPath: string;
  mediaType: "image" | "video";
  postType: IgPostType;
  fullCaption: string;
  autoShare: boolean;
}): Promise<{ mediaId: string; permalink?: string; note?: string }> {
  if (webProgress.running) {
    throw new Error("Una pubblicazione Web automatica è già in corso nella finestra Chrome.");
  }
  webProgress.running = true;
  webProgress.waitingLogin = false;
  webProgress.startedAt = Date.now();
  webProgress.step = "🌐 Avvio Chrome con sessione Instagram...";

  let cdp: Awaited<ReturnType<typeof connectCdp>> | null = null;
  try {
    let targets = await ensureInstagramChrome(opts.root);
    let page = targets.find((t) => t.type === "page" && String(t.url || "").includes("instagram.com"))
      || targets.find((t) => t.type === "page");
    if (!page?.webSocketDebuggerUrl) {
      const created = await fetch(`http://127.0.0.1:${IG_CHROME_PORT}/json/new?https://www.instagram.com/`, { method: "PUT" }).catch(() => null);
      if (created?.ok) page = await created.json();
    }
    if (!page?.webSocketDebuggerUrl) {
      throw new Error("Impossibile aprire una scheda di controllo in Chrome.");
    }

    cdp = await connectCdp(page.webSocketDebuggerUrl);
    await cdp.send("Page.enable");
    await cdp.send("DOM.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Network.enable").catch(() => {});

    // Bulletproof guarantee: intercept Instagram's /api/v1/media/configure* POST request via CDP Fetch!
    // If Meta's Lexical editor failed to sync React state (sending caption= empty), inject opts.fullCaption directly into the POST body!
    let fetchInterceptActive = false;
    if (opts.fullCaption) {
      try {
        await cdp.send("Fetch.enable", {
          patterns: [{ urlPattern: "*instagram.com/api/v1/media/configure*", requestStage: "Request" }],
        });
        fetchInterceptActive = true;
      } catch (e) {
        console.warn("[Social-IG] Fetch.enable warning:", (e as Error).message);
      }
    }

    cdp.onEvent((method, params) => {
      if (method === "Fetch.requestPaused" && cdp) {
        const requestId = params?.requestId;
        const reqMethod = String(params?.request?.method || "");
        const reqUrl = String(params?.request?.url || "");
        const postData = typeof params?.request?.postData === "string" ? params.request.postData : "";
        let patchedB64: string | undefined;
        try {
          if (reqMethod === "POST" && postData && opts.fullCaption) {
            if (postData.trim().startsWith("{")) {
              const obj = JSON.parse(postData);
              if (!String(obj.caption || "").trim()) {
                obj.caption = opts.fullCaption;
                patchedB64 = Buffer.from(JSON.stringify(obj), "utf-8").toString("base64");
                console.log("[Social-IG] Injected caption into JSON configure request:", reqUrl, "len:", opts.fullCaption.length);
              }
            } else {
              const sp = new URLSearchParams(postData);
              const existingCap = sp.get("caption") || "";
              if (!existingCap.trim()) {
                sp.set("caption", opts.fullCaption);
                const nextBody = sp.toString();
                patchedB64 = Buffer.from(nextBody, "utf-8").toString("base64");
                console.log("[Social-IG] Injected caption into form configure request:", reqUrl, "len:", opts.fullCaption.length);
              } else {
                console.log("[Social-IG] Configure request already carried caption len:", existingCap.length);
              }
            }
          }
        } catch (err) {
          console.warn("[Social-IG] Fetch patch parse warning:", (err as Error).message);
        }
        void cdp.send("Fetch.continueRequest", patchedB64 ? { requestId, postData: patchedB64 } : { requestId }).catch(() => {});
      } else if (method === "Network.requestWillBeSent") {
        const url = String(params?.request?.url || "");
        if (/\/media\/configure/i.test(url)) {
          const postData = String(params?.request?.postData || "");
          console.log("[Social-IG] Instagram configure request:", url, "postDataLen:", postData.length, "preview:", postData.slice(0, 320));
        }
      }
    });
    await cdp.send("Page.bringToFront");

    const curUrl = await cdp.evalJs<string>("location.href");
    if (!curUrl || !curUrl.includes("instagram.com") || curUrl.includes("/accounts/login")) {
      webProgress.step = "🌐 Caricamento instagram.com...";
      await cdp.send("Page.navigate", { url: "https://www.instagram.com/" });
      await new Promise((r) => setTimeout(r, 2500));
    }

    const dismissPopups = async () => {
      await cdp!.evalJs(`(() => {
        const texts = ["consenti tutti i cookie", "allow all cookies", "rifiuta cookie facoltativi", "decline optional cookies", "non ora", "not now"];
        for (const btn of document.querySelectorAll("button, div[role='button']")) {
          const t = (btn.textContent || "").trim().toLowerCase();
          if (texts.includes(t) && btn.offsetParent !== null) {
            btn.click();
            return t;
          }
        }
        return null;
      })()`);
    };

    const isLoggedIn = async (): Promise<boolean> => {
      return cdp!.evalJs<boolean>(`(() => {
        if (location.pathname.includes("/accounts/login")) return false;
        if (document.querySelector("input[name='username']")) return false;
        // Logged-in sidebar has Create / Home / Profile icons
        const hasCreate = !!(
          document.querySelector("svg[aria-label='Nuovo post']") ||
          document.querySelector("svg[aria-label='New post']") ||
          document.querySelector("svg[aria-label='Crea']") ||
          document.querySelector("svg[aria-label='Create']") ||
          document.querySelector("a[href='/direct/inbox/']") ||
          [...document.querySelectorAll("a, span")].some((el) => {
            const t = (el.textContent || "").trim().toLowerCase();
            return t === "crea" || t === "create";
          })
        );
        return hasCreate;
      })()`);
    };

    // Wait for page render & login (if first time, wait up to 3 minutes for user to log in!)
    const loginDeadline = Date.now() + 180_000;
    let logged = false;
    while (Date.now() < loginDeadline) {
      await dismissPopups();
      logged = await isLoggedIn();
      if (logged) break;
      webProgress.waitingLogin = true;
      webProgress.step = "🔐 Accedi al tuo account Instagram nella finestra Chrome aperta (solo la prima volta — poi WoxOS prosegue da solo!)";
      await new Promise((r) => setTimeout(r, 1500));
    }
    webProgress.waitingLogin = false;
    if (!logged) {
      throw new Error("Timeout in attesa del login su Instagram nella finestra Chrome. Effettua l'accesso e riprova!");
    }

    // Close any stray modal first
    await dismissPopups();
    await new Promise((r) => setTimeout(r, 600));

    // Step 1: Click "+ Crea" / "Nuovo post" / "Create"
    webProgress.step = "➕ Apertura editor 'Crea nuovo post' su Instagram...";
    const clickedCreate = await cdp.evalJs<string | null>(`(() => {
      const clickClickable = (node) => {
        let el = node;
        while (el && el !== document.body) {
          if (el.tagName === "A" || el.tagName === "BUTTON" || el.getAttribute("role") === "button" || el.getAttribute("role") === "link") {
            el.click();
            return true;
          }
          el = el.parentElement;
        }
        node.click();
        return true;
      };
      const svgLabels = ["Nuovo post", "New post", "Crea", "Create"];
      for (const lbl of svgLabels) {
        const svg = document.querySelector(\`svg[aria-label="\${lbl}"]\`);
        if (svg && svg.getBoundingClientRect().width > 0) {
          clickClickable(svg);
          return "svg:" + lbl;
        }
      }
      for (const el of document.querySelectorAll("a, div[role='button'], span")) {
        const t = (el.textContent || "").trim().toLowerCase();
        if ((t === "crea" || t === "create") && el.getBoundingClientRect().width > 0) {
          clickClickable(el);
          return "text:" + t;
        }
      }
      return null;
    })()`);

    if (!clickedCreate) {
      throw new Error("Impossibile trovare il pulsante 'Crea' (+) su Instagram Web.");
    }
    await new Promise((r) => setTimeout(r, 900));

    // Step 2: If a submenu appears ("Post" vs "Video in diretta" / "Live video"), click "Post"
    await cdp.evalJs(`(() => {
      const hasFileInput = !!document.querySelector("div[role='dialog'] input[type='file'], form input[type='file']");
      if (hasFileInput) return "already-dialog";
      for (const el of document.querySelectorAll("a, button, div[role='button'], div[role='menuitem'], span")) {
        const t = (el.textContent || "").trim().toLowerCase();
        if (t === "post" && el.getBoundingClientRect().width > 0) {
          let target = el;
          while (target && target !== document.body && target.tagName !== "A" && target.tagName !== "BUTTON" && !target.getAttribute("role")) {
            target = target.parentElement;
          }
          (target || el).click();
          return "clicked-post-submenu";
        }
      }
      return null;
    })()`);

    // Step 3: Wait for <input type="file"> and inject the photo/video via CDP DOM.setFileInputFiles!
    webProgress.step = `📤 Caricamento ${opts.mediaType === "video" ? "video" : "foto"} su Instagram...`;
    let fileNodeId = 0;
    for (let i = 0; i < 25; i++) {
      const doc = await cdp.send("DOM.getDocument", { depth: -1 });
      const q1 = await cdp.send("DOM.querySelector", {
        nodeId: doc.root.nodeId,
        selector: "div[role='dialog'] input[type='file']",
      }).catch(() => ({ nodeId: 0 }));
      const q2 = q1?.nodeId ? q1 : await cdp.send("DOM.querySelector", {
        nodeId: doc.root.nodeId,
        selector: "form input[type='file']",
      }).catch(() => ({ nodeId: 0 }));
      if (q2?.nodeId) {
        fileNodeId = q2.nodeId;
        break;
      }
      await new Promise((r) => setTimeout(r, 350));
    }
    if (!fileNodeId) {
      throw new Error("Finestra di upload Instagram non comparsa (input file non trovato).");
    }

    await cdp.send("DOM.setFileInputFiles", {
      nodeId: fileNodeId,
      files: [opts.localPath],
    });
    await new Promise((r) => setTimeout(r, opts.mediaType === "video" ? 2600 : 1500));

    // Dismiss Reel announcement popup if Instagram shows "I post video ora sono condivisi come reel" -> "OK"
    await cdp.evalJs(`(() => {
      for (const btn of document.querySelectorAll("div[role='dialog'] button")) {
        const t = (btn.textContent || "").trim().toLowerCase();
        if (t === "ok" && btn.offsetParent !== null) { btn.click(); return "ok"; }
      }
      return null;
    })()`);

    // Optional: Preserve original aspect ratio ("Originale" / "Original") so 4:5 or 9:16 isn't forced into 1:1 square
    await cdp.evalJs(`(async () => {
      const cropBtn = document.querySelector("div[role='dialog'] svg[aria-label='Seleziona ritaglio'], div[role='dialog'] svg[aria-label='Select crop']");
      if (!cropBtn) return false;
      const btn = cropBtn.closest("button") || cropBtn.parentElement;
      if (!btn) return false;
      btn.click();
      await new Promise(r => setTimeout(r, 350));
      for (const el of document.querySelectorAll("div[role='dialog'] button, div[role='dialog'] div[role='button'], div[role='dialog'] span")) {
        const t = (el.textContent || "").trim().toLowerCase();
        if (t === "originale" || t === "original") {
          (el.closest("button, div[role='button']") || el).click();
          return true;
        }
      }
      return false;
    })()`);
    await new Promise((r) => setTimeout(r, 500));

    // Helper to click button inside Instagram's dialog by exact text
    const clickDialogButton = async (labels: string[]): Promise<boolean> => {
      return cdp!.evalJs<boolean>(`(() => {
        const wanted = ${JSON.stringify(labels.map((s) => s.toLowerCase()))};
        const dialogs = [...document.querySelectorAll("div[role='dialog']")];
        const scope = dialogs[dialogs.length - 1] || document;
        for (const el of scope.querySelectorAll("button, div[role='button']")) {
          const t = (el.textContent || "").trim().toLowerCase();
          if (wanted.includes(t) && el.getBoundingClientRect().width > 0) {
            el.click();
            return true;
          }
        }
        return false;
      })()`);
    };

    // Step 4: Click "Avanti" / "Next" (Crop -> Filters/Edit)
    webProgress.step = "⏭️ Conferma ritaglio e avanzamento (1/2)...";
    let moved1 = false;
    for (let i = 0; i < 15; i++) {
      moved1 = await clickDialogButton(["Avanti", "Next"]);
      if (moved1) break;
      await new Promise((r) => setTimeout(r, 400));
    }
    if (!moved1) throw new Error("Pulsante 'Avanti' (ritaglio) non trovato su Instagram.");
    await new Promise((r) => setTimeout(r, 1100));

    // Step 5: Click "Avanti" / "Next" (Filters -> Caption)
    webProgress.step = "⏭️ Avanzamento alla descrizione (2/2)...";
    for (let i = 0; i < 15; i++) {
      const moved2 = await clickDialogButton(["Avanti", "Next"]);
      if (moved2) break;
      await new Promise((r) => setTimeout(r, 400));
    }
    await new Promise((r) => setTimeout(r, 1200));

    // Step 6: Focus caption editor (Meta Lexical) and insert caption + hashtags using REAL TRUSTED input,
    // verifying Instagram's OWN character counter ("N/2.200") so React state is 100% committed before Share!
    if (opts.fullCaption) {
      webProgress.step = "✍️ Inserimento descrizione AI e hashtag...";
      let boxRect: { x: number; y: number; tag: string; isContentEditable: boolean } | null = null;
      for (let i = 0; i < 25; i++) {
        boxRect = await cdp.evalJs(`(() => {
          const dialogs = [...document.querySelectorAll("div[role='dialog']")];
          const scope = dialogs[dialogs.length - 1] || document;
          const candidates = [
            scope.querySelector("[data-lexical-editor='true']"),
            scope.querySelector("div[role='textbox'][contenteditable='true']"),
            scope.querySelector("div[aria-label*='didascalia' i][contenteditable='true']"),
            scope.querySelector("div[aria-label*='caption' i][contenteditable='true']"),
            scope.querySelector("div[contenteditable='true']"),
            scope.querySelector("textarea[aria-label*='didascalia' i]"),
            scope.querySelector("textarea[aria-label*='caption' i]"),
            scope.querySelector("textarea"),
          ].filter(Boolean);
          for (const box of candidates) {
            const r = box.getBoundingClientRect();
            if (r.width > 40 && r.height > 20) {
              box.scrollIntoView({ block: "center" });
              const r2 = box.getBoundingClientRect();
              return {
                x: Math.round(r2.left + Math.min(40, r2.width / 2)),
                y: Math.round(r2.top + Math.min(28, r2.height / 2)),
                tag: box.tagName,
                isContentEditable: !!box.isContentEditable,
              };
            }
          }
          return null;
        })()`);
        if (boxRect) break;
        await new Promise((r) => setTimeout(r, 350));
      }

      if (!boxRect) {
        throw new Error("Campo didascalia non trovato su Instagram! La finestra Chrome è rimasta aperta: incolla la descrizione e clicca Condividi.");
      }

      const realClickCaption = async () => {
        await cdp!.send("Page.bringToFront");
        await cdp!.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: boxRect!.x, y: boxRect!.y });
        await cdp!.send("Input.dispatchMouseEvent", { type: "mousePressed", x: boxRect!.x, y: boxRect!.y, button: "left", clickCount: 1 });
        await cdp!.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: boxRect!.x, y: boxRect!.y, button: "left", clickCount: 1 });
        await new Promise((r) => setTimeout(r, 250));
      };

      const selectAllAndClear = async () => {
        await cdp!.send("Input.dispatchKeyEvent", { type: "keyDown", modifiers: 2, key: "a", code: "KeyA", windowsVirtualKeyCode: 65, commands: ["selectAll"] });
        await cdp!.send("Input.dispatchKeyEvent", { type: "keyUp", modifiers: 2, key: "a", code: "KeyA", windowsVirtualKeyCode: 65 });
        await new Promise((r) => setTimeout(r, 80));
        await cdp!.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
        await cdp!.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
        await new Promise((r) => setTimeout(r, 120));
      };

      // Reads BOTH DOM text length AND Instagram's own React character counter ("N/2.200" or "N/2,200")!
      const readIgCaptionState = async (): Promise<{ domLen: number; counter: number | null }> => {
        return cdp!.evalJs(`(() => {
          const dialogs = [...document.querySelectorAll("div[role='dialog']")];
          const scope = dialogs[dialogs.length - 1] || document;
          const box = scope.querySelector("[data-lexical-editor='true']")
            || scope.querySelector("div[role='textbox'][contenteditable='true']")
            || scope.querySelector("div[contenteditable='true']")
            || scope.querySelector("textarea");
          const txt = !box ? "" : (box.tagName === "TEXTAREA" ? (box.value || "") : (box.innerText || box.textContent || ""));
          const m = (scope.innerText || "").match(/(\\d[\\d.,]*)\\s*\\/\\s*2[.,]200/);
          const counter = m ? parseInt(m[1].replace(/[.,]/g, ""), 10) : null;
          return { domLen: txt.trim().length, counter };
        })()`);
      };

      const isStateCommitted = (st: { domLen: number; counter: number | null }) => {
        if (st.counter !== null) return st.counter > 0;
        return st.domLen >= Math.min(5, opts.fullCaption.trim().length);
      };

      // Method 1 (Cleanest for Meta Lexical): Trusted CDP Input.insertText line-by-line + Enter!
      let igState = { domLen: 0, counter: null as number | null };
      await realClickCaption();
      await selectAllAndClear();
      const lines = opts.fullCaption.split("\n");
      for (let li = 0; li < lines.length; li++) {
        const line = lines[li];
        if (line.length > 0) {
          await cdp.send("Input.insertText", { text: line });
          await new Promise((r) => setTimeout(r, 75));
        }
        if (li < lines.length - 1) {
          await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
          await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
          await new Promise((r) => setTimeout(r, 60));
        }
      }
      await new Promise((r) => setTimeout(r, 500));
      igState = await readIgCaptionState();
      console.log("[Social-IG] Method 1 (trusted Input.insertText) state:", igState);

      // Method 2: Fallback via real X11 clipboard (xclip) + Ctrl+V if DOM stayed empty
      if (!isStateCommitted(igState)) {
        const envClip = { ...process.env };
        if (!envClip.DISPLAY && !envClip.WAYLAND_DISPLAY) envClip.DISPLAY = ":0";
        const clipRes = spawnSync("xclip", ["-selection", "clipboard", "-i"], {
          input: opts.fullCaption,
          encoding: "utf-8",
          stdio: ["pipe", "ignore", "ignore"],
          env: envClip,
          timeout: 4000,
        });
        if (clipRes.status === 0) {
          await realClickCaption();
          await selectAllAndClear();
          await cdp.send("Input.dispatchKeyEvent", {
            type: "keyDown",
            modifiers: 2,
            key: "v",
            code: "KeyV",
            windowsVirtualKeyCode: 86,
            commands: ["paste"],
          });
          await cdp.send("Input.dispatchKeyEvent", {
            type: "keyUp",
            modifiers: 2,
            key: "v",
            code: "KeyV",
            windowsVirtualKeyCode: 86,
          });
          await new Promise((r) => setTimeout(r, 700));
          igState = await readIgCaptionState();
          console.log("[Social-IG] Method 2 (real xclip Ctrl+V) state:", igState);
        }
      }

      // Trigger one final trusted Space + Backspace so Lexical flushes React onChange cleanly, and wait 800ms
      if (isStateCommitted(igState)) {
        await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: " ", code: "Space", text: " ", windowsVirtualKeyCode: 32 });
        await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: " ", code: "Space", windowsVirtualKeyCode: 32 });
        await new Promise((r) => setTimeout(r, 120));
        await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
        await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
        await new Promise((r) => setTimeout(r, 800));
        igState = await readIgCaptionState();
        console.log("[Social-IG] Final verified Instagram caption state:", igState);
      }

      // Close any hashtag autocomplete popover without losing focus or closing modal
      await cdp.evalJs(`(() => {
        const dialogs = [...document.querySelectorAll("div[role='dialog']")];
        const scope = dialogs[dialogs.length - 1];
        const hdr = scope?.querySelector("h1, h2, [role='heading']");
        if (hdr) hdr.click();
      })()`);
      await new Promise((r) => setTimeout(r, 500));

      // Re-verify AFTER blur/header click (proves Lexical did NOT reset caption on blur!)
      igState = await readIgCaptionState();
      if (!isStateCommitted(igState)) {
        throw new Error(`Instagram non ha registrato la didascalia (contatore: ${igState.counter ?? 0}/2.200, testo DOM: ${igState.domLen}). La finestra Chrome è rimasta aperta: premi Ctrl+V nella didascalia e clicca Condividi.`);
      }
      webProgress.step = `✔ Descrizione e hashtag confermati da Instagram (${igState.counter ?? igState.domLen}/2.200)!`;
    }

    // Step 7: Auto-click "Condividi" / "Share" (unless user chose preview-only)
    if (!opts.autoShare) {
      webProgress.step = "👀 Anteprima pronta su Chrome! Controlla e clicca 'Condividi'.";
      return {
        mediaId: `web_draft_${Date.now()}`,
        permalink: "https://www.instagram.com/",
        note: "Foto/video, descrizione e hashtag caricati su Instagram! Controlla nella finestra Chrome e clicca 'Condividi'.",
      };
    }

    webProgress.step = "🚀 Pubblicazione su Instagram (clic su Condividi)...";
    const shared = await clickDialogButton(["Condividi", "Share"]);
    if (!shared) {
      throw new Error("Caption inserita su Chrome, ma il pulsante 'Condividi' non è stato trovato: clicca 'Condividi' nella finestra Chrome.");
    }

    // Wait for upload confirmation ("Il tuo post è stato condiviso" / "Your post has been shared" / "Il tuo reel è stato condiviso")
    const shareDeadline = Date.now() + (opts.mediaType === "video" ? 120_000 : 45_000);
    while (Date.now() < shareDeadline) {
      await new Promise((r) => setTimeout(r, 1200));
      const done = await cdp.evalJs<boolean>(`(() => {
        const bodyTxt = (document.body.innerText || "").toLowerCase();
        return bodyTxt.includes("è stato condiviso")
          || bodyTxt.includes("has been shared")
          || bodyTxt.includes("post condiviso")
          || bodyTxt.includes("reel condiviso");
      })()`);
      if (done) break;
    }

    webProgress.step = "🎉 Post pubblicato su Instagram!";
    return {
      mediaId: `web_${Date.now()}`,
      permalink: "https://www.instagram.com/",
    };
  } finally {
    if (cdp) {
      if (fetchInterceptActive) {
        await cdp.send("Fetch.disable").catch(() => {});
      }
      cdp.close();
    }
    webProgress.running = false;
    webProgress.waitingLogin = false;
  }
}

export async function publishToInstagram(opts: {
  root: string;
  pythonBin: string;
  mediaUrl?: string;
  mediaDataUrl?: string;
  mediaType?: "image" | "video";
  postType?: IgPostType;
  caption: string;
  hashtags: string[];
  method?: IgPublishMethod;
  verificationCode?: string;
  tunnelPublicUrl?: string;
}): Promise<{ ok: true; record: InstagramPublishRecord }> {
  const cfg = loadInstagramConfig(opts.root);
  const method: IgPublishMethod = opts.method || cfg.method || "graph";
  const postType: IgPostType = opts.postType || (opts.mediaType === "video" ? "reel" : "feed");

  // Resolve source media to a local file
  let srcPath = "";
  let mime = "";
  if (opts.mediaDataUrl) {
    const dec = decodeDataUrl(opts.mediaDataUrl);
    if (!dec) throw new Error("Media data URL non valido.");
    const tmpName = `upload_${Date.now()}_${randomBytes(3).toString("hex")}${dec.ext}`;
    srcPath = join(dataDir(opts.root), "media", tmpName);
    writeFileSync(srcPath, dec.buf);
    mime = dec.mime;
  } else if (opts.mediaUrl) {
    const local = resolveLocalMediaFile(opts.root, opts.mediaUrl);
    if (!local) throw new Error("Impossibile trovare il file media selezionato sul disco.");
    srcPath = local.filePath;
    mime = local.mime;
  } else {
    throw new Error("Seleziona o genera prima una foto o un video da pubblicare.");
  }

  const mediaType: "image" | "video" = opts.mediaType || (mime.startsWith("video/") ? "video" : "image");

  // Prepare Instagram-compliant file (Photos MUST be JPEG sRGB for Instagram!)
  let uploadPath = srcPath;
  let uploadMime = mime;
  if (mediaType === "image") {
    const jpgPath = join(dataDir(opts.root), "media", `ig_ready_${Date.now()}_${randomBytes(2).toString("hex")}.jpg`);
    if (extname(srcPath).toLowerCase() === ".jpg" || extname(srcPath).toLowerCase() === ".jpeg") {
      copyFileSync(srcPath, jpgPath);
    } else {
      convertImageToJpeg(opts.pythonBin, srcPath, jpgPath);
    }
    uploadPath = jpgPath;
    uploadMime = "image/jpeg";
  }

  const tags = normalizeHashtags(opts.hashtags || [], 30);
  const fullCaption = [String(opts.caption || "").trim(), tags.join(" ")].filter(Boolean).join("\n\n").slice(0, 2200);

  let published: { mediaId: string; permalink?: string; note?: string };
  if (method === "direct") {
    published = await publishViaInstagrapi({
      root: opts.root,
      pythonBin: opts.pythonBin,
      cfg,
      localPath: uploadPath,
      mediaType,
      postType,
      fullCaption,
      verificationCode: opts.verificationCode,
    });
  } else if (method === "graph") {
    published = await publishViaMetaGraphApi({
      cfg,
      localPath: uploadPath,
      mime: uploadMime,
      mediaType,
      postType,
      fullCaption,
      tunnelPublicUrl: opts.tunnelPublicUrl,
    });
  } else {
    published = await publishViaChromeWeb({
      root: opts.root,
      localPath: uploadPath,
      mediaType,
      postType,
      fullCaption,
      autoShare: cfg.webAutoShare !== false,
    });
  }

  const record: InstagramPublishRecord = {
    id: `igpub_${Date.now()}`,
    publishedAt: new Date().toISOString(),
    method,
    postType,
    mediaType,
    mediaUrl: opts.mediaUrl || `/api/social/instagram/media/${encodeURIComponent(basename(uploadPath))}`,
    caption: String(opts.caption || "").trim(),
    hashtags: tags,
    mediaId: published.mediaId,
    permalink: published.permalink,
  };
  if (!published.note) appendPublishHistory(opts.root, record);
  return { ok: true, record, ...(published.note ? { note: published.note } : {}) };
}
