// Integrated PxC AI backend for WoxOS PhotoCraft (runs ComfyUI workflows directly inside WoxOS)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";

const COMFY_URL = process.env.COMFY_URL || "http://127.0.0.1:8188";

export type PhotoCraftAiMode =
  | "txt2img"
  | "edit"
  | "inpaint"
  | "remove"
  | "outpaint"
  | "upscale"
  | "refine"
  | "remove_bg";

export type PhotoCraftAiModel = "qwen" | "krea2";

export type PhotoCraftAiJob = {
  id: string;
  mode: PhotoCraftAiMode;
  model: PhotoCraftAiModel;
  status: "queued" | "running" | "done" | "error" | "cancelled";
  progress: number;
  step: number;
  maxSteps: number;
  phase: string;
  promptId?: string;
  outputFile?: string;
  outputUrl?: string;
  error?: string;
  createdAt: number;
  finishedAt?: number;
};

const jobs = new Map<string, PhotoCraftAiJob>();

function ensureDir(dir: string) {
  mkdirSync(dir, { recursive: true });
}

function roundTo(v: number, mult: number): number {
  return Math.max(mult * 8, Math.round(v / mult) * mult);
}

function decodeDataUrl(dataUrl: string): { buf: Buffer; mime: string; ext: string } {
  const m = /^data:([^;,]+);base64,(.+)$/s.exec(dataUrl.trim());
  if (!m) throw new Error("Formato immagine non valido (atteso data URL base64).");
  const mime = m[1];
  const ext = mime.includes("jpeg") || mime.includes("jpg") ? "jpg" : mime.includes("webp") ? "webp" : "png";
  return { buf: Buffer.from(m[2], "base64"), mime, ext };
}

async function uploadImageToComfy(buf: Buffer, filename: string, mime = "image/png"): Promise<string> {
  const form = new FormData();
  form.append("image", new Blob([new Uint8Array(buf)], { type: mime }), filename);
  form.append("overwrite", "true");
  const resp = await fetch(`${COMFY_URL}/upload/image`, { method: "POST", body: form });
  if (!resp.ok) {
    throw new Error(`ComfyUI upload fallito (HTTP ${resp.status})`);
  }
  const data = (await resp.json()) as { name: string; subfolder?: string };
  return data.subfolder ? `${data.subfolder}/${data.name}` : data.name;
}

async function checkComfyModels(): Promise<{
  comfyOnline: boolean;
  qwenReady: boolean;
  krea2Ready: boolean;
  birefnetReady: boolean;
  qwenTurboLora: string | null;
  krea2Clip: string | null;
}> {
  try {
    const resp = await fetch(`${COMFY_URL}/object_info`, { signal: AbortSignal.timeout(3000) });
    if (!resp.ok) {
      return { comfyOnline: false, qwenReady: false, krea2Ready: false, birefnetReady: false, qwenTurboLora: null, krea2Clip: null };
    }
    const info = (await resp.json()) as Record<string, any>;
    const listOf = (node: string, field: string): string[] => {
      const spec = info?.[node]?.input?.required?.[field];
      if (!Array.isArray(spec)) return [];
      if (Array.isArray(spec[0])) return spec[0];
      if (spec[0] === "COMBO" && Array.isArray(spec[1]?.options)) return spec[1].options;
      return [];
    };
    const unets = new Set(listOf("UNETLoader", "unet_name"));
    const clips = new Set(listOf("CLIPLoader", "clip_name"));
    const vaes = new Set(listOf("VAELoader", "vae_name"));
    const loras = listOf("LoraLoaderModelOnly", "lora_name");
    const bgModels = new Set(listOf("LoadBackgroundRemovalModel", "bg_removal_name"));

    const qwenReady =
      Boolean(info.TextEncodeQwenImage21) &&
      unets.has("qwen_image_2.1_int8_convrot.safetensors") &&
      clips.has("qwen3vl_8b_int8_convrot.safetensors") &&
      vaes.has("qwen_image_2.1_vae_bf16.safetensors");

    const qwenTurboLora =
      loras.find((l) => l.replace(/\\/g, "/") === "qwen/qwen_image_2.1_turbo_lora_avg_rank_178_bf16.safetensors") ||
      loras.find((l) => l.toLowerCase().includes("qwen_image_2.1_turbo")) ||
      null;

    const krea2Clip = clips.has("qwen3vl_4b_int8_convrot.safetensors")
      ? "qwen3vl_4b_int8_convrot.safetensors"
      : clips.has("qwen3vl_4b_fp8_scaled.safetensors")
        ? "qwen3vl_4b_fp8_scaled.safetensors"
        : null;

    const krea2Ready =
      unets.has("krea2_turbo_int8_convrot.safetensors") &&
      Boolean(krea2Clip) &&
      vaes.has("qwen_image_vae.safetensors");

    const birefnetReady = Boolean(info.RemoveBackground) && bgModels.has("birefnet.safetensors");

    return { comfyOnline: true, qwenReady, krea2Ready, birefnetReady, qwenTurboLora, krea2Clip };
  } catch {
    return { comfyOnline: false, qwenReady: false, krea2Ready: false, birefnetReady: false, qwenTurboLora: null, krea2Clip: null };
  }
}

export async function getPhotoCraftAiStatus() {
  const st = await checkComfyModels();
  return {
    comfyUrl: COMFY_URL,
    ...st,
    models: [
      ...(st.qwenReady
        ? [{
            id: "qwen",
            name: "Qwen Image 2.1",
            turbo: Boolean(st.qwenTurboLora),
            modes: ["inpaint", "remove", "edit", "txt2img", "outpaint", "upscale", "refine"],
          }]
        : []),
      ...(st.krea2Ready
        ? [{
            id: "krea2",
            name: "Krea 2 Turbo",
            turbo: true,
            modes: ["txt2img", "inpaint", "remove"],
          }]
        : []),
    ],
  };
}

function loadWorkflowJson(root: string, name: string): Record<string, any> {
  const p = join(root, "photocraft", "pxc", "workflows", name);
  if (!existsSync(p)) throw new Error(`Workflow mancante: ${name}`);
  return JSON.parse(readFileSync(p, "utf-8"));
}

function buildWorkflow(opts: {
  root: string;
  mode: PhotoCraftAiMode;
  model: PhotoCraftAiModel;
  prompt: string;
  width: number;
  height: number;
  steps?: number;
  turbo: boolean;
  seed: number;
  scale?: number;
  imageName?: string;
  maskName?: string;
  qwenTurboLora: string | null;
  krea2Clip: string | null;
}): { graph: Record<string, any>; maxSteps: number } {
  const { root, mode, model, prompt, seed, turbo, qwenTurboLora, krea2Clip } = opts;

  // 1. BiRefNet Remove Background
  if (mode === "remove_bg") {
    const g = loadWorkflowJson(root, "birefnet-remove-bg.json");
    g["1"].inputs.image = opts.imageName;
    return { graph: g, maxSteps: 1 };
  }

  // 2. Krea 2 Turbo
  if (model === "krea2") {
    if (mode === "txt2img") {
      const g = loadWorkflowJson(root, "krea2-turbo-t2i.json");
      g["2"].inputs.clip_name = krea2Clip || "qwen3vl_4b_fp8_scaled.safetensors";
      // Bypass LLM prompt enhancer (nodes 11/13/14) for fast direct prompt execution
      g["4"].inputs.text = prompt || "beautiful high quality photograph";
      delete g["11"];
      delete g["13"];
      delete g["14"];
      g["8"].inputs.width = roundTo(opts.width || 1024, 16);
      g["8"].inputs.height = roundTo(opts.height || 1024, 16);
      const steps = Math.max(4, Math.min(30, opts.steps || 8));
      g["40"].inputs.seed = seed;
      g["40"].inputs.steps = steps;
      return { graph: g, maxSteps: steps };
    }
    // Krea 2 Inpaint / Remove
    const g = loadWorkflowJson(root, "krea2-turbo-inpaint.json");
    g["2"].inputs.clip_name = krea2Clip || "qwen3vl_4b_fp8_scaled.safetensors";
    g["10"].inputs.image = opts.imageName;
    g["11"].inputs.image = opts.maskName;
    // Never include the object name to remove in a positive diffusion prompt (it would re-draw the object!)
    g["20"].inputs.text =
      mode === "remove"
        ? "empty clean natural background continuing the surrounding surface and lighting seamlessly, photorealistic, no foreground object"
        : (prompt || "natural seamless photo detail matching surroundings");
    const steps = Math.max(4, Math.min(30, opts.steps || 8));
    g["40"].inputs.seed = seed;
    g["40"].inputs.steps = steps;
    return { graph: g, maxSteps: steps };
  }

  // 3. Qwen Image 2.1
  if (mode === "txt2img") {
    const g = loadWorkflowJson(root, "qwen-image-21-t2i.json");
    // Bypass optional qwen3.5_9b prompt enhancer (nodes 14/15/16/17)
    g["8"].inputs.prompt = prompt || "high quality studio photograph";
    delete g["14"];
    delete g["15"];
    delete g["16"];
    delete g["17"];
    g["9"].inputs.width = roundTo(opts.width || 1024, 32);
    g["9"].inputs.height = roundTo(opts.height || 1024, 32);
    const useTurbo = turbo && Boolean(qwenTurboLora);
    if (useTurbo && qwenTurboLora) {
      g["2"].inputs.lora_name = qwenTurboLora;
      g["2"].inputs.strength_model = 1;
    } else {
      g["3"].inputs.model = ["1", 0];
      delete g["2"];
    }
    const steps = Math.max(4, Math.min(40, opts.steps || (useTurbo ? 8 : 25)));
    g["10"].inputs.seed = seed;
    g["10"].inputs.steps = steps;
    return { graph: g, maxSteps: steps };
  }

  if (mode === "upscale" || mode === "refine") {
    const g = loadWorkflowJson(root, mode === "refine" ? "qwen-image-21-refine.json" : "qwen-image-21-upscale.json");
    g["6"].inputs.image = opts.imageName;
    const scale = mode === "refine" ? 1.0 : Math.max(1.2, Math.min(2.5, opts.scale || 1.5));
    const targetMp = Math.max(1.0, Math.min(6.0, ((opts.width || 1024) * (opts.height || 1024) * scale * scale) / 1_000_000));
    if (g["13"]?.inputs) g["13"].inputs.megapixels = Number(targetMp.toFixed(2));
    if (prompt?.trim()) g["8"].inputs.prompt = prompt.trim();
    if (g["2"] && qwenTurboLora) {
      g["2"].inputs.lora_name = qwenTurboLora;
    }
    const steps = Math.max(4, Math.min(35, opts.steps || (mode === "refine" ? 8 : 16)));
    g["10"].inputs.seed = seed;
    g["10"].inputs.steps = steps;
    return { graph: g, maxSteps: steps };
  }

  // Qwen Image 2.1 Edit / Inpaint (Fill) / Remove / Outpaint (Expand)
  const g = loadWorkflowJson(root, "qwen-image-21-edit.json");
  g["6"].inputs.image = opts.imageName;
  // Remove unused mask & reference LoadImage slots
  delete g["7"];
  for (let nid = 13; nid <= 20; nid++) delete g[String(nid)];
  for (let i = 2; i <= 9; i++) delete g["8"].inputs[`images.image_${i}`];

  let finalPrompt = (prompt || "").trim().replace(/[.!]+$/, "");
  if (mode === "inpaint") {
    // Official PxC Qwen Image 2.1 Fill wording (FILL_PROMPT_LARGE + <image1> prefix):
    // Put the user's instruction first right after <image1>, fill the red outline edge-to-edge,
    // and place "Also remove the red outline itself." at the end so Qwen never just wipes the outline.
    const desc = finalPrompt || "natural seamless detail";
    finalPrompt = `<image1> ${desc}. Make it as large as the red outline, filling it from edge to edge, replacing what is inside the red outline and blending naturally into the scene (light, shadows, perspective). Do not change anything outside the red outline. Also remove the red outline itself.`;
  } else if (mode === "remove") {
    // Proven PxC removal phrasing: command to erase everything inside the red outline and paint the empty scenery behind it.
    if (finalPrompt) {
      finalPrompt = `<image1> Erase ${finalPrompt} inside the red outline completely, including every part of it, shadows, and anything attached to it. Paint the empty scenery behind it, continuing the surroundings naturally. Also remove the red outline itself.`;
    } else {
      finalPrompt = `<image1> Erase everything inside the red outline completely: the whole object or subject from top to bottom, including every part of it, shadows, and anything attached to it. Paint the empty scenery behind it, continuing the surroundings naturally. Also remove the red outline itself.`;
    }
  } else if (mode === "outpaint") {
    finalPrompt = finalPrompt
      ? `<image1> ${finalPrompt}. The white margin around the image is empty canvas. Extend the scene seamlessly into it, continuing what is visible at its edge, and leave no white. Keep the existing picture unchanged.`
      : `<image1> The white margin around the image is empty canvas. Extend the scene seamlessly into it, continuing what is visible at its edge, and leave no white. Keep the existing picture unchanged.`;
  } else if (finalPrompt && !finalPrompt.toLowerCase().includes("<image1>")) {
    // Official PxC Qwen Image 2.1 Edit wording: <image1> directly followed by the instruction
    finalPrompt = `<image1> ${finalPrompt}`;
  }

  g["8"].inputs.prompt = finalPrompt || "<image1> Enhance this image naturally while preserving details.";

  const useTurbo = turbo && Boolean(qwenTurboLora);
  if (useTurbo && qwenTurboLora) {
    g["2"].inputs.lora_name = qwenTurboLora;
    g["2"].inputs.strength_model = 1;
  } else {
    g["3"].inputs.model = ["1", 0];
    delete g["2"];
  }
  const steps = Math.max(4, Math.min(40, opts.steps || (useTurbo ? 8 : 25)));
  g["10"].inputs.seed = seed;
  g["10"].inputs.steps = steps;
  return { graph: g, maxSteps: steps };
}

async function fetchOutputImage(promptId: string): Promise<{ buf: Buffer; ext: string } | null> {
  const histResp = await fetch(`${COMFY_URL}/history/${encodeURIComponent(promptId)}`);
  if (!histResp.ok) return null;
  const hist = (await histResp.json()) as Record<string, any>;
  const entry = hist?.[promptId];
  if (!entry) return null;
  if (entry.status?.status_str === "error") {
    const msgs = entry.status?.messages || [];
    const errMsg = msgs.find((m: any) => m?.[0] === "execution_error")?.[1]?.exception_message;
    throw new Error(errMsg || "Errore durante l'esecuzione del workflow su ComfyUI.");
  }
  const outputs = entry.outputs || {};
  // Prefer pc:output (node 12 / 60 / 6) or any node returning images
  const preferred = ["12", "60", "6", ...Object.keys(outputs)];
  for (const nid of preferred) {
    const imgs = outputs[nid]?.images;
    if (Array.isArray(imgs) && imgs.length > 0) {
      const im = imgs[0];
      const q = new URLSearchParams({
        filename: im.filename,
        subfolder: im.subfolder || "",
        type: im.type || "temp",
      });
      const imgResp = await fetch(`${COMFY_URL}/view?${q.toString()}`);
      if (!imgResp.ok) throw new Error(`Impossibile scaricare output da ComfyUI (HTTP ${imgResp.status})`);
      const buf = Buffer.from(await imgResp.arrayBuffer());
      const ext = im.filename?.toLowerCase().endsWith(".jpg") ? "jpg" : "png";
      return { buf, ext };
    }
  }
  return null;
}

export async function startPhotoCraftAiJob(
  root: string,
  outDir: string,
  req: {
    mode: PhotoCraftAiMode;
    model?: PhotoCraftAiModel;
    prompt?: string;
    width?: number;
    height?: number;
    steps?: number;
    turbo?: boolean;
    seed?: number;
    scale?: number;
    imageDataUrl?: string;
    maskDataUrl?: string;
  }
): Promise<PhotoCraftAiJob> {
  const status = await checkComfyModels();
  if (!status.comfyOnline) {
    throw new Error("ComfyUI non è online su 127.0.0.1:8188.");
  }

  const mode = req.mode || "edit";
  let model: PhotoCraftAiModel = req.model || (status.qwenReady ? "qwen" : "krea2");
  if (mode !== "remove_bg") {
    if (model === "qwen" && !status.qwenReady) {
      if (status.krea2Ready && ["txt2img", "inpaint", "remove"].includes(mode)) model = "krea2";
      else throw new Error("Qwen Image 2.1 non è disponibile su ComfyUI.");
    }
    if (model === "krea2" && !status.krea2Ready) {
      throw new Error("Krea 2 Turbo non è disponibile su ComfyUI.");
    }
  } else if (!status.birefnetReady) {
    throw new Error("BiRefNet (birefnet.safetensors) non trovato su ComfyUI.");
  }

  const id = `pcai_${Date.now()}_${randomBytes(3).toString("hex")}`;
  const seed = Number.isFinite(req.seed) && (req.seed as number) > 0
    ? Math.floor(req.seed as number)
    : Math.floor(Math.random() * 2_000_000_000) + 1;

  let imageName: string | undefined;
  let maskName: string | undefined;

  if (mode !== "txt2img") {
    if (!req.imageDataUrl) throw new Error("Serve un'immagine sorgente per questa modalità.");
    const dec = decodeDataUrl(req.imageDataUrl);
    imageName = await uploadImageToComfy(dec.buf, `${id}_src.${dec.ext}`, dec.mime);
  }
  if ((mode === "inpaint" || mode === "remove") && model === "krea2") {
    if (!req.maskDataUrl) throw new Error("Disegna prima la maschera sulla zona da modificare.");
    const decM = decodeDataUrl(req.maskDataUrl);
    maskName = await uploadImageToComfy(decM.buf, `${id}_mask.${decM.ext}`, decM.mime);
  }

  const { graph, maxSteps } = buildWorkflow({
    root,
    mode,
    model,
    prompt: req.prompt || "",
    width: req.width || 1024,
    height: req.height || 1024,
    steps: req.steps,
    turbo: req.turbo !== false,
    seed,
    scale: req.scale,
    imageName,
    maskName,
    qwenTurboLora: status.qwenTurboLora,
    krea2Clip: status.krea2Clip,
  });

  const clientId = `wox_pcai_${id}`;
  const job: PhotoCraftAiJob = {
    id,
    mode,
    model,
    status: "queued",
    progress: 0.02,
    step: 0,
    maxSteps,
    phase: "Invio a ComfyUI...",
    createdAt: Date.now(),
  };
  jobs.set(id, job);

  // Open WebSocket listener before queueing so we don't miss step updates
  let ws: WebSocket | null = null;
  try {
    ws = new WebSocket(`${COMFY_URL.replace(/^http/, "ws")}/ws?clientId=${encodeURIComponent(clientId)}`);
    ws.onmessage = (ev) => {
      if (typeof ev.data !== "string") return;
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === "execution_start" && msg.data?.prompt_id === job.promptId) {
          job.status = "running";
          job.phase = "Caricamento modello su GPU...";
          job.progress = Math.max(job.progress, 0.08);
        } else if (msg.type === "executing" && msg.data?.prompt_id === job.promptId) {
          job.status = "running";
          if (msg.data.node === "10" || msg.data.node === "40") {
            job.phase = `Generazione (0/${job.maxSteps})...`;
          } else if (msg.data.node === "11" || msg.data.node === "50") {
            job.phase = "Decodifica immagine (VAE)...";
            job.progress = Math.max(job.progress, 0.94);
          } else if (msg.data.node === "8" || msg.data.node === "4") {
            job.phase = "Codifica prompt e immagine...";
            job.progress = Math.max(job.progress, 0.14);
          }
        } else if (msg.type === "progress" && (!msg.data?.prompt_id || msg.data.prompt_id === job.promptId)) {
          const v = Number(msg.data?.value || 0);
          const mx = Number(msg.data?.max || job.maxSteps || 8);
          job.status = "running";
          job.step = v;
          job.maxSteps = mx;
          job.progress = Math.min(0.93, 0.15 + (v / Math.max(1, mx)) * 0.78);
          job.phase = `Step ${v} / ${mx}`;
        } else if (msg.type === "execution_error" && msg.data?.prompt_id === job.promptId) {
          job.status = "error";
          job.error = msg.data?.exception_message || "Errore ComfyUI";
          job.finishedAt = Date.now();
        }
      } catch { /* ignore */ }
    };
  } catch { /* fallback to polling only */ }

  const qResp = await fetch(`${COMFY_URL}/prompt`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ prompt: graph, client_id: clientId }),
  });
  if (!qResp.ok) {
    const errText = await qResp.text().catch(() => "");
    try { ws?.close(); } catch { /* ignore */ }
    job.status = "error";
    job.error = `ComfyUI ha rifiutato il workflow (HTTP ${qResp.status}): ${errText.slice(0, 260)}`;
    job.finishedAt = Date.now();
    throw new Error(job.error);
  }
  const qData = (await qResp.json()) as { prompt_id?: string; error?: any };
  if (!qData.prompt_id) {
    try { ws?.close(); } catch { /* ignore */ }
    job.status = "error";
    job.error = `ComfyUI prompt error: ${JSON.stringify(qData).slice(0, 260)}`;
    job.finishedAt = Date.now();
    throw new Error(job.error);
  }
  job.promptId = qData.prompt_id;
  job.status = "running";

  // Background poll loop to collect the result file when ready
  void (async () => {
    const aiDir = join(outDir, "photocraft_ai");
    ensureDir(aiDir);
    const deadline = Date.now() + 10 * 60 * 1000;
    try {
      while (Date.now() < deadline && job.status !== "cancelled" && job.status !== "error") {
        await new Promise((r) => setTimeout(r, 700));
        const res = await fetchOutputImage(job.promptId!);
        if (res) {
          const fname = `${job.id}.${res.ext}`;
          writeFileSync(join(aiDir, fname), res.buf);
          job.outputFile = fname;
          job.outputUrl = `/api/photocraft/ai/files/${encodeURIComponent(fname)}`;
          job.progress = 1;
          job.status = "done";
          job.phase = "Completato!";
          job.finishedAt = Date.now();
          return;
        }
      }
      if (job.status === "running" || job.status === "queued") {
        job.status = "error";
        job.error = "Timeout generazione ComfyUI.";
        job.finishedAt = Date.now();
      }
    } catch (err) {
      if (job.status !== "cancelled") {
        job.status = "error";
        job.error = String((err as Error)?.message || err);
        job.finishedAt = Date.now();
      }
    } finally {
      try { ws?.close(); } catch { /* ignore */ }
    }
  })();

  return job;
}

export function getPhotoCraftAiJob(id: string): PhotoCraftAiJob | null {
  return jobs.get(id) || null;
}

export async function cancelPhotoCraftAiJob(id: string): Promise<boolean> {
  const job = jobs.get(id);
  if (!job) return false;
  job.status = "cancelled";
  job.phase = "Annullato";
  job.finishedAt = Date.now();
  try {
    await fetch(`${COMFY_URL}/interrupt`, { method: "POST" });
  } catch { /* ignore */ }
  return true;
}

export function photoCraftAiFilePath(outDir: string, fileName: string): string | null {
  const clean = fileName.replace(/[^a-zA-Z0-9._-]/g, "");
  if (!clean) return null;
  const full = join(outDir, "photocraft_ai", clean);
  return existsSync(full) ? full : null;
}
