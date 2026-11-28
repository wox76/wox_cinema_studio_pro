// Native PhotoCraft + PxC (phil-haderer/pxc) ComfyUI Generative AI bridge for WoxOS
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawn, execFileSync } from "node:child_process";
import { createConnection } from "node:net";
import { basename, join, resolve } from "node:path";
import { homedir } from "node:os";

let lastLaunchAttemptMs = 0;

function listFilesIn(dir: string): Set<string> {
  const out = new Set<string>();
  if (!existsSync(dir)) return out;
  try {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isFile() || entry.isSymbolicLink()) out.add(entry.name);
    }
  } catch { /* ignore */ }
  return out;
}

/**
 * Auto-configure PxC (~/.config/pccomfy/settings.json & state.json) with compatible models
 * already installed in local ComfyUI, preserving any manual links set by the user.
 */
export function syncPxcInstalledModels(): { modelsDir: string | null; linked: Record<string, string>; readyModels: string[] } {
  const cfgDir = join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "pccomfy");
  mkdirSync(cfgDir, { recursive: true });
  const settingsPath = join(cfgDir, "settings.json");
  const statePath = join(cfgDir, "state.json");

  let settings: Record<string, unknown> = {};
  try {
    if (existsSync(settingsPath)) settings = JSON.parse(readFileSync(settingsPath, "utf-8"));
  } catch { settings = {}; }

  const candidateDirs = [
    typeof settings.comfy_models_dir === "string" ? settings.comfy_models_dir : "",
    join(homedir(), "opt", "ComfyUI", "models"),
    join(homedir(), "ComfyUI", "models"),
    "/home/wox76/opt/ComfyUI/models",
  ].filter(Boolean);
  const modelsDir = candidateDirs.find((d) => existsSync(d)) || null;
  if (!modelsDir) return { modelsDir: null, linked: {}, readyModels: [] };

  let settingsDirty = false;
  if (settings.comfy_models_dir !== modelsDir) {
    settings.comfy_models_dir = modelsDir;
    settingsDirty = true;
  }

  const unets = listFilesIn(join(modelsDir, "diffusion_models"));
  const clips = listFilesIn(join(modelsDir, "text_encoders"));
  const vaes = listFilesIn(join(modelsDir, "vae"));

  const currentMap: Record<string, string> =
    settings.model_map && typeof settings.model_map === "object" && !Array.isArray(settings.model_map)
      ? { ...(settings.model_map as Record<string, string>) }
      : {};

  // Verified architecture-compatible fallback links (never overwrite an existing user choice)
  const verifiedFallbacks: Array<{ expected: string; available: Set<string>; candidates: string[] }> = [
    {
      expected: "qwen3vl_4b_int8_convrot.safetensors",
      available: clips,
      candidates: ["qwen3vl_4b_fp8_scaled.safetensors", "qwen3vl_4b_bf16.safetensors"],
    },
    {
      expected: "qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors",
      available: clips,
      candidates: ["qwen3vl_32b_minimax_h3_int8_convrot.safetensors"],
    },
  ];

  for (const rule of verifiedFallbacks) {
    if (rule.available.has(rule.expected)) continue;
    if (currentMap[rule.expected] && rule.available.has(currentMap[rule.expected])) continue;
    const match = rule.candidates.find((c) => rule.available.has(c));
    if (match) {
      currentMap[rule.expected] = match;
      settingsDirty = true;
    }
  }

  if (Object.keys(currentMap).length > 0) {
    settings.model_map = currentMap;
  }
  if (settingsDirty) {
    writeFileSync(settingsPath, JSON.stringify(settings, null, 2));
  }

  const hasFile = (expected: string, pool: Set<string>) =>
    pool.has(expected) || (Boolean(currentMap[expected]) && pool.has(currentMap[expected]));

  const readyModels: string[] = [];
  if (
    hasFile("minimax_h3_image_pruned_int8_convrot.safetensors", unets) &&
    hasFile("qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors", clips) &&
    hasFile("minimax_h3_image_vae_fp16.safetensors", vaes)
  ) readyModels.push("minimax");
  if (
    hasFile("qwen_image_2.1_int8_convrot.safetensors", unets) &&
    hasFile("qwen_image_2.1_vae_bf16.safetensors", vaes)
  ) readyModels.push("qwen");
  if (
    hasFile("flux3-image-klein-int8-convrot.safetensors", unets) &&
    hasFile("qwen3vl_4b_int8_convrot.safetensors", clips) &&
    hasFile("flux2-vae.safetensors", vaes)
  ) readyModels.push("flux3");
  if (
    hasFile("flux-2-klein-9b_int8_convrot.safetensors", unets) &&
    hasFile("qwen_3_8b_fp8mixed.safetensors", clips) &&
    hasFile("flux2-vae.safetensors", vaes)
  ) readyModels.push("flux2");
  if (
    hasFile("fibo2_edit_turbo_int8_convrot.safetensors", unets) &&
    hasFile("qwen3vl_4b_int8_convrot.safetensors", clips) &&
    hasFile("flux2-vae.safetensors", vaes)
  ) readyModels.push("fibo");
  if (
    hasFile("krea2_turbo_int8_convrot.safetensors", unets) &&
    hasFile("qwen3vl_4b_int8_convrot.safetensors", clips) &&
    hasFile("qwen_image_vae.safetensors", vaes)
  ) readyModels.push("krea2");
  if (
    hasFile("moss_image_sft_int8_convrot.safetensors", unets) &&
    hasFile("qwen3.5_9b_w4a8_gptq.safetensors", clips) &&
    hasFile("flux2-vae_small.safetensors", vaes)
  ) readyModels.push("moss");

  // Ensure state.json selects a ready model + its workflow on startup instead of empty "Choose a model"
  const DEFAULT_WORKFLOW: Record<string, { mode: string; workflow: string }> = {
    minimax: { mode: "txt2img", workflow: "minimax-h3-image-t2i.json" },
    qwen: { mode: "txt2img", workflow: "qwen-image-21-t2i.json" },
    flux3: { mode: "txt2img", workflow: "flux3-klein-t2i.json" },
    flux2: { mode: "txt2img", workflow: "flux2-klein-t2i.json" },
    fibo: { mode: "txt2img", workflow: "fibo2-t2i.json" },
    krea2: { mode: "txt2img", workflow: "krea2-turbo-t2i.json" },
    moss: { mode: "txt2img", workflow: "moss-image-t2i.json" },
  };
  if (readyModels.length > 0) {
    let state: Record<string, unknown> = {};
    try {
      if (existsSync(statePath)) state = JSON.parse(readFileSync(statePath, "utf-8"));
    } catch { state = {}; }
    const needsModel = !state.model || typeof state.model !== "string" || !readyModels.includes(state.model);
    const needsWorkflow = !state.workflow || state.workflow === "Built-in (checkpoint)";
    if (needsModel || needsWorkflow) {
      const chosen = needsModel ? readyModels[0] : (state.model as string);
      const def = DEFAULT_WORKFLOW[chosen] || { mode: "txt2img", workflow: "krea2-turbo-t2i.json" };
      state.model = chosen;
      state.mode = def.mode;
      state.workflow = def.workflow;
      writeFileSync(statePath, JSON.stringify(state, null, 2));
    }
  }

  return { modelsDir, linked: currentMap, readyModels };
}

export type PxcStatus = {
  nativeInstalled: boolean;
  pxcInstalled: boolean;
  nativePath: string;
  pxcDir: string;
  pxcScript: string;
  controlPortOpen: boolean;
  comfyOnline: boolean;
  pxcRunning: boolean;
};

function checkTcpPort(host: string, port: number, timeoutMs = 350): Promise<boolean> {
  return new Promise((done) => {
    const sock = createConnection({ host, port });
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      try { sock.destroy(); } catch { /* ignore */ }
      done(ok);
    };
    sock.setTimeout(timeoutMs);
    sock.once("connect", () => finish(true));
    sock.once("timeout", () => finish(false));
    sock.once("error", () => finish(false));
  });
}

function isPxcProcessRunning(): boolean {
  try {
    const out = execFileSync("pgrep", ["-f", "pxc\\.pyw"], { encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"] });
    return out.trim().length > 0;
  } catch {
    return false;
  }
}

function isNativePhotoCraftRunning(): boolean {
  try {
    const out = execFileSync("pgrep", ["-x", "photocraft"], { encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"] });
    return out.trim().length > 0;
  } catch {
    return false;
  }
}

export function pxcPaths(root: string) {
  const nativePath = join(root, "photocraft", "native", "bin", "photocraft");
  const pxcDir = join(root, "photocraft", "pxc");
  const pxcScript = join(pxcDir, "pxc.sh");
  const pxcPython = join(pxcDir, ".venv", "bin", "python");
  return { nativePath, pxcDir, pxcScript, pxcPython };
}

export async function getPxcStatus(root: string): Promise<PxcStatus> {
  const { nativePath, pxcDir, pxcScript, pxcPython } = pxcPaths(root);
  const [controlPortOpen, comfyOnline] = await Promise.all([
    checkTcpPort("127.0.0.1", 7878),
    checkTcpPort("127.0.0.1", 8188),
  ]);
  return {
    nativeInstalled: existsSync(nativePath),
    pxcInstalled: existsSync(pxcScript) && existsSync(pxcPython),
    nativePath,
    pxcDir,
    pxcScript,
    controlPortOpen,
    comfyOnline,
    pxcRunning: isPxcProcessRunning(),
  };
}

function guiEnv(nativePath: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PHOTOCRAFT: nativePath,
    DISPLAY: process.env.DISPLAY || ":0",
  };
  if (!env.XAUTHORITY) {
    const defaultAuth = join(homedir(), ".Xauthority");
    if (existsSync(defaultAuth)) env.XAUTHORITY = defaultAuth;
  }
  return env;
}

async function resolveImageToLocalPath(opts: {
  filePath?: string;
  imageUrl?: string;
  fileName?: string;
  outDir: string;
  serverOrigin: string;
}): Promise<string | null> {
  if (opts.filePath) {
    const abs = resolve(opts.filePath);
    if (existsSync(abs)) return abs;
  }
  if (!opts.imageUrl) return null;

  try {
    const parsed = new URL(opts.imageUrl, opts.serverOrigin);
    if (parsed.pathname === "/api/fs/raw") {
      const p = parsed.searchParams.get("path");
      if (p && existsSync(resolve(p))) return resolve(p);
    }
    const histMatch = /^\/api\/history\/([^/]+)\/files\/(.+)$/.exec(parsed.pathname);
    if (histMatch) {
      const runId = decodeURIComponent(histMatch[1]);
      const file = decodeURIComponent(histMatch[2]);
      const cand = join(opts.outDir, "history", runId, file);
      if (existsSync(cand)) return cand;
    }
    // Fallback: download into PxC exchange dir
    const resp = await fetch(parsed.href);
    if (!resp.ok) return null;
    const buf = Buffer.from(await resp.arrayBuffer());
    const exchangeDir = join(homedir(), ".cache", "pccomfy", "exchange");
    mkdirSync(exchangeDir, { recursive: true });
    const rawName = (opts.fileName || basename(parsed.pathname) || "wox_image.png").replace(/[^a-zA-Z0-9._-]/g, "_");
    const target = join(exchangeDir, `wox_${Date.now()}_${rawName}`);
    writeFileSync(target, buf);
    return target;
  } catch {
    return null;
  }
}

export async function launchPxcSession(
  root: string,
  opts: { filePath?: string; imageUrl?: string; fileName?: string; outDir: string; serverOrigin: string }
): Promise<{ ok: boolean; status: PxcStatus; openedFile: string | null; readyModels: string[]; message: string }> {
  const sync = syncPxcInstalledModels();
  const statusBefore = await getPxcStatus(root);
  if (!statusBefore.nativeInstalled) {
    throw new Error("PhotoCraft nativo non trovato in photocraft/native/bin/photocraft");
  }
  if (!statusBefore.pxcInstalled) {
    throw new Error("PxC non trovato in photocraft/pxc");
  }

  const env = guiEnv(statusBefore.nativePath);

  // Launch PxC (which starts PhotoCraft with --control 7878 if not open, and opens the PxC AI window).
  // Never spawn a second instance if PhotoCraft+PxC is already running or was launched within 10s.
  const now = Date.now();
  const alreadyRunning = statusBefore.pxcRunning && statusBefore.controlPortOpen;
  let launchedNow = false;
  if (!alreadyRunning && now - lastLaunchAttemptMs > 10000) {
    lastLaunchAttemptMs = now;
    // If a stray native PhotoCraft is running WITHOUT --control 7878 and PxC is not running,
    // pxc.sh would fail to bind port 7878; let launcher.py attach only when port 7878 is open or no stray exists.
    if (!statusBefore.controlPortOpen && isNativePhotoCraftRunning() && !statusBefore.pxcRunning) {
      try { execFileSync("pkill", ["-x", "photocraft"], { stdio: "ignore" }); } catch { /* ignore */ }
      await new Promise((r) => setTimeout(r, 400));
    }
    const child = spawn("bash", [statusBefore.pxcScript], {
      cwd: statusBefore.pxcDir,
      env,
      detached: true,
      stdio: "ignore",
    });
    child.unref();
    launchedNow = true;
  }

  const localFile = await resolveImageToLocalPath(opts);

  if (localFile) {
    // Wait briefly for PhotoCraft's control channel (7878) to come online before sending the file tab
    const deadline = Date.now() + 14000;
    let portReady = statusBefore.controlPortOpen;
    while (!portReady && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 120));
      portReady = await checkTcpPort("127.0.0.1", 7878);
    }
    if (portReady) {
      // Running `photocraft <file>` opens the file as a new tab in the running PhotoCraft instance
      const tabChild = spawn(statusBefore.nativePath, [localFile], {
        cwd: statusBefore.pxcDir,
        env,
        detached: true,
        stdio: "ignore",
      });
      tabChild.unref();
    }
  }

  const statusAfter = await getPxcStatus(root);
  const modelsLabel = sync.readyModels.length ? ` (${sync.readyModels.join(", ")})` : "";
  const message = localFile
    ? `Aperto "${basename(localFile)}" in PhotoCraft + PxC AI${modelsLabel}`
    : alreadyRunning && !launchedNow
      ? `PhotoCraft + PxC AI${modelsLabel} è già aperto sul desktop`
      : `PhotoCraft + PxC AI${modelsLabel} avviato sul desktop`;

  return { ok: true, status: statusAfter, openedFile: localFile, readyModels: sync.readyModels, message };
}
