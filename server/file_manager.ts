// Local File Manager backend for WoxOS
// Safe directory listing, quick places (Wox OUT, ComfyUI Output, Documents, Downloads, Video, Immagini...),
// and real file operations (mkdir, rename, delete, copy, cut/paste).
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, extname, join, parse, resolve, sep } from "node:path";

export type FsPlace = {
  id: string;
  label: string;
  icon: string;
  group: "wox" | "system";
  path: string;
};

export type FsEntryKind = "dir" | "image" | "video" | "audio" | "3d" | "text" | "archive" | "file";

export type FsEntry = {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
  mtimeMs: number;
  ext: string;
  kind: FsEntryKind;
};

const IMG_EXT = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".avif", ".bmp", ".svg", ".ico"]);
const VID_EXT = new Set([".mp4", ".webm", ".mov", ".mkv", ".avi", ".m4v"]);
const AUD_EXT = new Set([".mp3", ".wav", ".ogg", ".flac", ".m4a", ".aac"]);
const MESH_EXT = new Set([".glb", ".gltf", ".obj", ".fbx", ".stl", ".ply", ".usdz", ".blend"]);
const TXT_EXT = new Set([".txt", ".md", ".json", ".js", ".ts", ".py", ".css", ".html", ".yaml", ".yml", ".toml", ".sh", ".bat", ".log", ".csv", ".xml"]);
const ARC_EXT = new Set([".zip", ".tar", ".gz", ".7z", ".rar", ".xz", ".bz2"]);

export function classifyExt(ext: string): FsEntryKind {
  const e = ext.toLowerCase();
  if (IMG_EXT.has(e)) return "image";
  if (VID_EXT.has(e)) return "video";
  if (AUD_EXT.has(e)) return "audio";
  if (MESH_EXT.has(e)) return "3d";
  if (TXT_EXT.has(e)) return "text";
  if (ARC_EXT.has(e)) return "archive";
  return "file";
}

function isDirSafe(p: string): boolean {
  try {
    return Boolean(p) && existsSync(p) && statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function parseXdgUserDirs(home: string): Record<string, string> {
  const out: Record<string, string> = {};
  const cfg = join(home, ".config", "user-dirs.dirs");
  if (!existsSync(cfg)) return out;
  try {
    const raw = readFileSync(cfg, "utf-8");
    for (const line of raw.split(/\r?\n/)) {
      const m = /^\s*(XDG_[A-Z_]+_DIR)\s*=\s*"([^"]+)"/.exec(line);
      if (!m) continue;
      const resolved = m[2].replace(/^\$HOME(?=[/\\]|$)/, home);
      out[m[1]] = resolve(resolved);
    }
  } catch {
    /* ignore */
  }
  return out;
}

function firstExistingDir(candidates: Array<string | undefined>): string | null {
  for (const c of candidates) {
    if (!c) continue;
    const abs = resolve(c);
    if (isDirSafe(abs)) return abs;
  }
  return null;
}

export function getFileManagerPlaces(opts: { woxOutDir: string; comfyDir: string }) {
  const home = resolve(homedir());
  const xdg = parseXdgUserDirs(home);
  const woxOut = resolve(opts.woxOutDir);
  const comfyBase = opts.comfyDir ? resolve(opts.comfyDir) : "";
  const comfyOut = comfyBase ? join(comfyBase, "output") : "";

  const defaultDir =
    firstExistingDir([woxOut, comfyOut, comfyBase, home]) ?? home;

  const places: FsPlace[] = [];
  const seen = new Set<string>();
  const addPlace = (id: string, label: string, icon: string, group: "wox" | "system", dir: string | null) => {
    if (!dir) return;
    const abs = resolve(dir);
    if (seen.has(abs) || !isDirSafe(abs)) return;
    seen.add(abs);
    places.push({ id, label, icon, group, path: abs });
  };

  addPlace("wox-out", "Wox OUT", "🎬", "wox", isDirSafe(woxOut) ? woxOut : null);
  addPlace("wox-history", "Wox History", "🗂️", "wox", isDirSafe(join(woxOut, "history")) ? join(woxOut, "history") : null);
  addPlace("comfy-out", "ComfyUI Output", "🧩", "wox", isDirSafe(comfyOut) ? comfyOut : isDirSafe(comfyBase) ? comfyBase : null);

  addPlace("home", "Home", "🏠", "system", home);
  addPlace("desktop", "Desktop", "🖥️", "system", firstExistingDir([xdg.XDG_DESKTOP_DIR, join(home, "Desktop"), join(home, "Scrivania")]));
  addPlace("documents", "Documents", "📄", "system", firstExistingDir([xdg.XDG_DOCUMENTS_DIR, join(home, "Documents"), join(home, "Documenti")]));
  addPlace("downloads", "Downloads", "⬇️", "system", firstExistingDir([xdg.XDG_DOWNLOAD_DIR, join(home, "Downloads"), join(home, "Scaricati")]));
  addPlace("videos", "Video", "🎥", "system", firstExistingDir([xdg.XDG_VIDEOS_DIR, join(home, "Videos"), join(home, "Video")]));
  addPlace("pictures", "Immagini", "🖼️", "system", firstExistingDir([xdg.XDG_PICTURES_DIR, join(home, "Pictures"), join(home, "Immagini")]));
  addPlace("music", "Musica", "🎵", "system", firstExistingDir([xdg.XDG_MUSIC_DIR, join(home, "Music"), join(home, "Musica")]));

  return {
    defaultDir,
    homeDir: home,
    woxOutDir: isDirSafe(woxOut) ? woxOut : null,
    comfyOutDir: isDirSafe(comfyOut) ? comfyOut : null,
    places,
  };
}

export function listDirectory(dirPath: string, showHidden = false) {
  const abs = resolve(dirPath);
  if (!isDirSafe(abs)) {
    throw new Error(`Cartella non trovata: ${abs}`);
  }
  const dirents = readdirSync(abs, { withFileTypes: true });
  const entries: FsEntry[] = [];
  for (const d of dirents) {
    if (!showHidden && d.name.startsWith(".")) continue;
    const full = join(abs, d.name);
    let st;
    try {
      st = statSync(full);
    } catch {
      continue;
    }
    const isDir = st.isDirectory();
    const ext = isDir ? "" : extname(d.name).toLowerCase();
    entries.push({
      name: d.name,
      path: full,
      isDir,
      size: isDir ? 0 : st.size,
      mtimeMs: Math.round(st.mtimeMs),
      ext,
      kind: isDir ? "dir" : classifyExt(ext),
    });
  }
  entries.sort((a, b) => Number(b.isDir) - Number(a.isDir) || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));
  const parentDir = dirname(abs);
  return {
    path: abs,
    parent: parentDir !== abs ? parentDir : null,
    sep,
    entries,
  };
}

function validateSimpleName(name: string): string {
  const clean = String(name ?? "").trim();
  if (!clean) throw new Error("Il nome non può essere vuoto");
  if (clean === "." || clean === "..") throw new Error("Nome non valido");
  if (clean.includes("/") || clean.includes("\\") || clean.includes("\0")) {
    throw new Error("Il nome non può contenere caratteri / o \\");
  }
  return clean;
}

function isProtectedPath(p: string, extras: string[] = []): boolean {
  const abs = resolve(p);
  const parsed = parse(abs);
  if (abs === parsed.root) return true;
  if (abs === resolve(homedir())) return true;
  for (const ex of extras) {
    if (ex && abs === resolve(ex)) return true;
  }
  return false;
}

export function makeDirectory(parentDir: string, name: string) {
  const absParent = resolve(parentDir);
  if (!isDirSafe(absParent)) throw new Error("Cartella di destinazione non valida");
  const clean = validateSimpleName(name);
  const target = join(absParent, clean);
  if (existsSync(target)) throw new Error(`Esiste già "${clean}"`);
  mkdirSync(target);
  return { path: target, name: clean };
}

export function renameEntry(targetPath: string, newName: string, protectedPaths: string[] = []) {
  const src = resolve(targetPath);
  if (!existsSync(src)) throw new Error("Elemento non trovato");
  if (isProtectedPath(src, protectedPaths)) throw new Error("Impossibile rinominare questa cartella di sistema");
  const clean = validateSimpleName(newName);
  const dst = join(dirname(src), clean);
  if (src === dst) return { oldPath: src, newPath: dst, name: clean };
  if (existsSync(dst)) throw new Error(`Esiste già un file o cartella chiamato "${clean}"`);
  renameSync(src, dst);
  return { oldPath: src, newPath: dst, name: clean };
}

export function deleteEntries(paths: string[], protectedPaths: string[] = []) {
  const deleted: string[] = [];
  for (const raw of paths) {
    const abs = resolve(String(raw || ""));
    if (!existsSync(abs)) continue;
    if (isProtectedPath(abs, protectedPaths)) {
      throw new Error(`Impossibile eliminare la cartella protetta: ${abs}`);
    }
    rmSync(abs, { recursive: true, force: true });
    deleted.push(abs);
  }
  return { deleted };
}

function uniqueDestPath(destDir: string, name: string, isDir: boolean): string {
  let candidate = join(destDir, name);
  if (!existsSync(candidate)) return candidate;
  const ext = isDir ? "" : extname(name);
  const stem = isDir ? name : name.slice(0, name.length - ext.length);
  for (let i = 1; i < 1000; i++) {
    const suffix = i === 1 ? " (copia)" : ` (copia ${i})`;
    candidate = join(destDir, `${stem}${suffix}${ext}`);
    if (!existsSync(candidate)) return candidate;
  }
  return join(destDir, `${stem}-${Date.now()}${ext}`);
}

export function pasteEntries(sources: string[], destDir: string, cut = false, protectedPaths: string[] = []) {
  const absDest = resolve(destDir);
  if (!isDirSafe(absDest)) throw new Error("Cartella di destinazione non trovata");
  const results: Array<{ from: string; to: string }> = [];

  for (const raw of sources) {
    const src = resolve(String(raw || ""));
    if (!existsSync(src)) continue;
    const st = statSync(src);
    const isDir = st.isDirectory();
    if (cut && isProtectedPath(src, protectedPaths)) {
      throw new Error(`Impossibile spostare la cartella protetta: ${src}`);
    }
    if (isDir && (absDest === src || absDest.startsWith(src + sep))) {
      throw new Error(`Impossibile copiare una cartella dentro se stessa: ${basename(src)}`);
    }
    if (cut && dirname(src) === absDest) {
      results.push({ from: src, to: src });
      continue;
    }
    const dst = uniqueDestPath(absDest, basename(src), isDir);
    if (cut) {
      try {
        renameSync(src, dst);
      } catch {
        cpSync(src, dst, { recursive: true });
        rmSync(src, { recursive: true, force: true });
      }
    } else {
      cpSync(src, dst, { recursive: true });
    }
    results.push({ from: src, to: dst });
  }
  return { results, cut };
}
