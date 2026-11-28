// PhotoCraft (storytold/photocraft) integration for Wox Cinema Studio Pro / WoxOS
import { toast } from "./util.js";
import { isOsEmbedded, osBus } from "./os_bus.js";

function inferImageMime(name = "", fallback = "image/png") {
  const lower = String(name).toLowerCase();
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".svg")) return "image/svg+xml";
  if (lower.endsWith(".avif")) return "image/avif";
  if (lower.endsWith(".bmp")) return "image/bmp";
  if (lower.endsWith(".tif") || lower.endsWith(".tiff")) return "image/tiff";
  if (lower.endsWith(".psd") || lower.endsWith(".psb")) return "image/vnd.adobe.photoshop";
  return fallback;
}

export function openPhotoCraft() {
  if (isOsEmbedded()) {
    osBus.send({ type: "wox:open-app", appId: "photocraft" });
    return;
  }
  window.open("/photocraft/", "wox_photocraft");
}

export async function launchPhotoCraftPxc(mediaItem = null) {
  const payload = {};
  if (mediaItem?.path) payload.filePath = mediaItem.path;
  const rawUrl = mediaItem?.url || mediaItem?.full || mediaItem?.src;
  if (rawUrl) payload.imageUrl = new URL(rawUrl, location.origin).href;
  if (mediaItem?.name || mediaItem?.fileName || mediaItem?.file) {
    payload.fileName = mediaItem.fileName || mediaItem.name || mediaItem.file;
  }
  toast("✨ Avvio PhotoCraft + PxC AI (ComfyUI)...", { duration: 3000 });
  try {
    const r = await fetch("/api/photocraft/pxc/launch", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
    toast(`✔ ${data.message || "PhotoCraft + PxC AI avviato!"}`, { duration: 4000 });
    return data;
  } catch (err) {
    toast(`Errore avvio PxC AI: ${err?.message || err}`, { error: true });
    return null;
  }
}

export async function sendToPhotoCraft(mediaItem) {
  const url = mediaItem?.url || mediaItem?.full || mediaItem?.src;
  if (!url) {
    toast("Nessuna immagine trovata da inviare a PhotoCraft", { error: true });
    return;
  }

  const name = mediaItem.fileName || mediaItem.name || mediaItem.file || "immagine.png";
  const mime = mediaItem.mime || inferImageMime(name);
  const absUrl = new URL(url, location.origin).href;

  if (isOsEmbedded()) {
    osBus.send({
      type: "wox:send-to-photocraft",
      item: {
        url: absUrl,
        name,
        mime,
        type: "image",
      },
    });
    toast(`🎨 Invio "${name}" a PhotoCraft...`, { duration: 2500 });
    return;
  }

  // Standalone browser mode: open PhotoCraft tab and transmit via BroadcastChannel
  const txId = `pc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const win = window.open("/photocraft/", "wox_photocraft");
  toast(`🎨 Apertura "${name}" in PhotoCraft...`, { duration: 2500 });

  const payload = {
    type: "WOX_PHOTOCRAFT_IMPORT",
    url: absUrl,
    name,
    mime,
    txId,
  };

  let bc = null;
  try {
    if (typeof BroadcastChannel !== "undefined") bc = new BroadcastChannel("wox-os-bus");
  } catch { /* ignore */ }

  const sendPayload = () => {
    try { win?.postMessage(payload, location.origin); } catch { /* ignore */ }
    try { bc?.postMessage({ type: "wox:photocraft-import", url: absUrl, name, mime, txId }); } catch { /* ignore */ }
  };

  setTimeout(sendPayload, 800);
  setTimeout(() => {
    sendPayload();
    try { bc?.close(); } catch { /* ignore */ }
  }, 2400);
}
