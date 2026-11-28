// WoxOS Native File Manager
// Opens in Wox Cinema Studio PRO OUT (fallback: ComfyUI Output), with quick sidebar places
// (Documents, Downloads, Video, Immagini, Musica, Desktop, Home) and full file ops
// (copy, cut, paste, rename, delete, mkdir, preview, download, send to Video Studio Editor).
import { el, api } from "./util.js";

function fmtBytes(n) {
  if (!Number.isFinite(n) || n <= 0) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i += 1; }
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

function fmtDate(ms) {
  if (!ms) return "";
  try {
    return new Date(ms).toLocaleString("it-IT", {
      day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
    });
  } catch {
    return "";
  }
}

function fileUrl(path, download = false) {
  return `/api/fs/file?path=${encodeURIComponent(path)}${download ? "&download=1" : ""}`;
}

function kindGlyph(kind) {
  switch (kind) {
    case "dir": return "📁";
    case "image": return "🖼️";
    case "video": return "🎬";
    case "audio": return "🎵";
    case "3d": return "🧊";
    case "text": return "📝";
    case "archive": return "📦";
    default: return "📄";
  }
}

const PHOTOCRAFT_EXTRA_EXT = new Set([".psd", ".psb", ".tif", ".tiff", ".tga", ".exr", ".hdr", ".heic", ".heif"]);
function isPhotoCraftFile(entry) {
  if (!entry || entry.isDir) return false;
  if (entry.kind === "image") return true;
  return PHOTOCRAFT_EXTRA_EXT.has((entry.ext || "").toLowerCase());
}

export function createFileManagerView({ onToast, onSendToEditor, onSendToPhotoCraft, onSendToPhotoCraftPxc } = {}) {
  const toast = (m) => onToast?.(m);

  let placesData = null;
  let currentPath = "";
  let parentPath = null;
  let pathSep = "/";
  let rawEntries = [];
  let selectedPaths = new Set();
  let lastClickedIdx = -1;
  let clipboard = { paths: [], cut: false };
  let historyStack = [];
  let historyIdx = -1;
  let viewMode = "grid"; // grid | list
  let sortMode = "name"; // name | date | size
  let showHidden = false;
  let filterText = "";
  let ctxMenu = null;

  const sidebarWoxList = el("div", { class: "os-finder-nav" });
  const sidebarSysList = el("div", { class: "os-finder-nav" });
  const breadcrumbWrap = el("div", { class: "os-fm-crumbs" });
  const contentEl = el("div", { class: "os-fm-content" });
  const statusLeft = el("span", {}, "Caricamento...");
  const statusRight = el("span", { class: "os-fm-clip-status" }, "");

  function closeCtxMenu() {
    if (ctxMenu) {
      ctxMenu.remove();
      ctxMenu = null;
    }
  }

  // Inline sleek modal dialog inside the File Manager window (no ugly/blocked browser prompt)
  function openInputDialog({ title, label, initial = "", confirmText = "Conferma", danger = false, isConfirmOnly = false }) {
    return new Promise((resolve) => {
      const inp = isConfirmOnly
        ? null
        : el("input", { class: "os-fm-modal-input", type: "text", value: initial });
      const close = (val) => {
        overlay.remove();
        resolve(val);
      };
      const submit = () => close(isConfirmOnly ? true : (inp.value || "").trim());
      const overlay = el(
        "div",
        {
          class: "os-fm-modal-bg",
          onclick: (e) => { if (e.target === overlay) close(null); },
        },
        el(
          "div",
          { class: "os-fm-modal-box" },
          el("div", { class: "os-fm-modal-title" }, title),
          label ? el("div", { class: "os-fm-modal-desc" }, label) : null,
          inp,
          el(
            "div",
            { class: "os-fm-modal-acts" },
            el("button", { class: "os-widget-btn", type: "button", onclick: () => close(null) }, "Annulla"),
            el("button", {
              class: `os-widget-btn${danger ? " danger" : " accent"}`,
              type: "button",
              onclick: submit,
            }, confirmText)
          )
        )
      );
      overlay.addEventListener("keydown", (e) => {
        if (e.key === "Escape") { e.stopPropagation(); close(null); }
        else if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); submit(); }
      });
      root.append(overlay);
      if (inp) {
        inp.focus();
        const dot = initial.lastIndexOf(".");
        if (dot > 0) inp.setSelectionRange(0, dot);
        else inp.select();
      } else {
        overlay.querySelector("button:last-child")?.focus();
      }
    });
  }

  function openPreview(entry) {
    if (!entry || entry.isDir) return;
    const url = fileUrl(entry.path);
    const close = () => overlay.remove();
    let mediaEl;
    if (entry.kind === "image") {
      mediaEl = el("img", { class: "os-fm-prev-media", src: url, alt: entry.name });
    } else if (entry.kind === "video") {
      mediaEl = el("video", { class: "os-fm-prev-media", src: url, controls: true, autoplay: true, playsinline: true });
    } else if (entry.kind === "audio") {
      mediaEl = el("audio", { src: url, controls: true, autoplay: true, style: { width: "min(480px, 80%)" } });
    } else if (entry.kind === "text") {
      const pre = el("pre", { class: "os-fm-prev-text" }, "Caricamento testo...");
      fetch(url).then((r) => r.text()).then((txt) => {
        pre.textContent = txt.length > 120000 ? `${txt.slice(0, 120000)}\n\n... (troncato)` : txt;
      }).catch(() => { pre.textContent = "Impossibile leggere il file."; });
      mediaEl = pre;
    } else if (isPhotoCraftFile(entry) && onSendToPhotoCraft) {
      onSendToPhotoCraft({
        url: new URL(fileUrl(entry.path), location.origin).href,
        name: entry.name,
        type: "image",
      });
      return;
    } else {
      window.open(fileUrl(entry.path, true), "_blank");
      return;
    }

    const canSendPhotoCraft = isPhotoCraftFile(entry) && onSendToPhotoCraft;
    const canSendEditor = (entry.kind === "image" || entry.kind === "video" || entry.kind === "audio") && onSendToEditor;
    const overlay = el(
      "div",
      {
        class: "os-fm-modal-bg",
        onclick: (e) => { if (e.target === overlay) close(); },
      },
      el(
        "div",
        { class: "os-fm-prev-box" },
        el(
          "div",
          { class: "os-fm-prev-head" },
          el("strong", { style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, `${kindGlyph(entry.kind)} ${entry.name}`),
          el("div", { class: "os-widget-actions" },
            canSendPhotoCraft
              ? el("button", {
                  class: "os-widget-btn accent",
                  type: "button",
                  onclick: () => {
                    onSendToPhotoCraft({
                      url: new URL(url, location.origin).href,
                      name: entry.name,
                      type: "image",
                    });
                    close();
                  },
                }, "🎨 Apri in PhotoCraft")
              : null,
            canSendEditor
              ? el("button", {
                  class: "os-widget-btn accent",
                  type: "button",
                  onclick: () => {
                    onSendToEditor({
                      url: new URL(url, location.origin).href,
                      name: entry.name,
                      type: entry.kind,
                    });
                    close();
                  },
                }, "🎞️ Invia a Editor")
              : null,
            el("a", { class: "os-widget-btn", href: fileUrl(entry.path, true), download: entry.name, style: { textDecoration: "none", display: "inline-flex", alignItems: "center" } }, "⬇️ Scarica"),
            el("button", { class: "os-widget-btn", type: "button", onclick: close }, "✕")
          )
        ),
        el("div", { class: "os-fm-prev-stage" }, mediaEl)
      )
    );
    overlay.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
    root.append(overlay);
  }

  function visibleEntries() {
    const q = filterText.trim().toLowerCase();
    let list = q ? rawEntries.filter((e) => e.name.toLowerCase().includes(q)) : [...rawEntries];
    list.sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      if (sortMode === "date") return (b.mtimeMs || 0) - (a.mtimeMs || 0);
      if (sortMode === "size") return (b.size || 0) - (a.size || 0);
      return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
    });
    return list;
  }

  function selectedEntries() {
    return rawEntries.filter((e) => selectedPaths.has(e.path));
  }

  // ---- ACTIONS ----
  async function doNewFolder() {
    if (!currentPath) return;
    const name = await openInputDialog({
      title: "Nuova cartella",
      label: `Crea dentro: ${currentPath}`,
      initial: "Nuova cartella",
      confirmText: "Crea",
    });
    if (!name) return;
    try {
      const res = await api("/api/fs/mkdir", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ parent: currentPath, name }),
      });
      toast(`📁 Cartella "${res.name}" creata`);
      await loadDir(currentPath, { pushHistory: false, selectPath: res.path });
    } catch (err) {
      toast(`Errore creazione cartella: ${err?.message || err}`);
    }
  }

  function doCopy(cut = false) {
    const sel = selectedEntries();
    if (!sel.length) return;
    clipboard = { paths: sel.map((e) => e.path), cut };
    toast(cut
      ? `✂️ Tagliati ${sel.length} element${sel.length === 1 ? "o" : "i"}`
      : `📋 Copiati ${sel.length} element${sel.length === 1 ? "o" : "i"}`);
    updateActionBar();
    renderEntries();
  }

  async function doPaste() {
    if (!clipboard.paths.length || !currentPath) return;
    try {
      const wasCut = clipboard.cut;
      const res = await api("/api/fs/copy", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sources: clipboard.paths, destDir: currentPath, cut: wasCut }),
      });
      const n = res?.results?.length || 0;
      if (wasCut) clipboard = { paths: [], cut: false };
      toast(wasCut
        ? `📥 Spostati ${n} element${n === 1 ? "o" : "i"}`
        : `📥 Incollati ${n} element${n === 1 ? "o" : "i"}`);
      await loadDir(currentPath, { pushHistory: false });
    } catch (err) {
      toast(`Errore incolla: ${err?.message || err}`);
    }
  }

  async function doRename(entryArg = null) {
    const target = entryArg || (selectedEntries().length === 1 ? selectedEntries()[0] : null);
    if (!target) return;
    const newName = await openInputDialog({
      title: "Rinomina",
      label: `Nuovo nome per "${target.name}"`,
      initial: target.name,
      confirmText: "Rinomina",
    });
    if (!newName || newName === target.name) return;
    try {
      const res = await api("/api/fs/rename", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ path: target.path, newName }),
      });
      toast(`✏️ Rinominato in "${res.name}"`);
      await loadDir(currentPath, { pushHistory: false, selectPath: res.newPath });
    } catch (err) {
      toast(`Errore rinomina: ${err?.message || err}`);
    }
  }

  async function doDelete(entriesArg = null) {
    const sel = entriesArg || selectedEntries();
    if (!sel.length) return;
    const label = sel.length === 1
      ? `Eliminare definitivamente "${sel[0].name}"${sel[0].isDir ? " e tutto il suo contenuto" : ""}?`
      : `Eliminare definitivamente ${sel.length} elementi selezionati?`;
    const ok = await openInputDialog({
      title: "Elimina",
      label,
      confirmText: "Elimina",
      danger: true,
      isConfirmOnly: true,
    });
    if (!ok) return;
    try {
      await api("/api/fs/delete", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ paths: sel.map((e) => e.path) }),
      });
      const delSet = new Set(sel.map((e) => e.path));
      clipboard.paths = clipboard.paths.filter((p) => !delSet.has(p));
      selectedPaths.clear();
      toast(`🗑️ Eliminat${sel.length === 1 ? "o" : "i"} ${sel.length} element${sel.length === 1 ? "o" : "i"}`);
      await loadDir(currentPath, { pushHistory: false });
    } catch (err) {
      toast(`Errore eliminazione: ${err?.message || err}`);
    }
  }

  // ---- TOOLBAR BUTTONS ----
  const btnBack = el("button", { class: "os-fm-icon-btn", type: "button", title: "Indietro", onclick: () => goHistory(-1) }, "◀");
  const btnFwd = el("button", { class: "os-fm-icon-btn", type: "button", title: "Avanti", onclick: () => goHistory(1) }, "▶");
  const btnUp = el("button", { class: "os-fm-icon-btn", type: "button", title: "Cartella superiore (Backspace)", onclick: () => { if (parentPath) loadDir(parentPath); } }, "▲");
  const btnRefresh = el("button", { class: "os-fm-icon-btn", type: "button", title: "Aggiorna", onclick: () => loadDir(currentPath, { pushHistory: false }) }, "↻");

  const btnNewDir = el("button", { class: "os-widget-btn", type: "button", title: "Crea nuova cartella", onclick: () => doNewFolder() }, "📁+ Nuova");
  const btnCopy = el("button", { class: "os-widget-btn", type: "button", title: "Copia (Ctrl+C)", onclick: () => doCopy(false) }, "📋 Copia");
  const btnCut = el("button", { class: "os-widget-btn", type: "button", title: "Taglia (Ctrl+X)", onclick: () => doCopy(true) }, "✂️ Taglia");
  const btnPaste = el("button", { class: "os-widget-btn", type: "button", title: "Incolla qui (Ctrl+V)", onclick: () => doPaste() }, "📥 Incolla");
  const btnRename = el("button", { class: "os-widget-btn", type: "button", title: "Rinomina (F2)", onclick: () => doRename() }, "✏️ Rinomina");
  const btnDelete = el("button", { class: "os-widget-btn danger", type: "button", title: "Elimina (Canc)", onclick: () => doDelete() }, "🗑️ Elimina");
  const btnPreview = el("button", {
    class: "os-widget-btn",
    type: "button",
    hidden: true,
    title: "Anteprima file",
    onclick: () => { const s = selectedEntries()[0]; if (s) openPreview(s); },
  }, "👁 Apri");
  const btnPhotoCraft = el("button", {
    class: "os-widget-btn",
    type: "button",
    hidden: true,
    title: "Apri e ritocca in PhotoCraft",
    onclick: () => {
      const s = selectedEntries()[0];
      if (s && onSendToPhotoCraft) {
        onSendToPhotoCraft({ url: new URL(fileUrl(s.path), location.origin).href, name: s.name, type: "image" });
      }
    },
  }, "🎨 PhotoCraft");
  const btnEditor = el("button", {
    class: "os-widget-btn",
    type: "button",
    hidden: true,
    title: "Invia a Video Studio Editor",
    onclick: () => {
      const s = selectedEntries()[0];
      if (s && onSendToEditor) {
        onSendToEditor({ url: new URL(fileUrl(s.path), location.origin).href, name: s.name, type: s.kind });
      }
    },
  }, "🎞️ Editor");

  function updateActionBar() {
    const sel = selectedEntries();
    const one = sel.length === 1 ? sel[0] : null;
    btnBack.disabled = historyIdx <= 0;
    btnFwd.disabled = historyIdx >= historyStack.length - 1;
    btnUp.disabled = !parentPath;
    btnCopy.disabled = sel.length === 0;
    btnCut.disabled = sel.length === 0;
    btnRename.disabled = sel.length !== 1;
    btnDelete.disabled = sel.length === 0;
    btnPaste.disabled = clipboard.paths.length === 0;
    btnPaste.textContent = clipboard.paths.length ? `📥 Incolla (${clipboard.paths.length})` : "📥 Incolla";
    btnPaste.classList.toggle("accent", clipboard.paths.length > 0);

    const canPrev = Boolean(one && !one.isDir && ["image", "video", "audio", "text"].includes(one.kind));
    btnPreview.hidden = !canPrev;
    btnPhotoCraft.hidden = !(one && isPhotoCraftFile(one) && onSendToPhotoCraft);
    btnEditor.hidden = !(one && !one.isDir && ["image", "video", "audio"].includes(one.kind) && onSendToEditor);

    const vis = visibleEntries();
    const totalSelBytes = sel.reduce((acc, e) => acc + (e.size || 0), 0);
    statusLeft.textContent = sel.length
      ? `${vis.length} elementi · ${sel.length} selezionat${sel.length === 1 ? "o" : "i"}${totalSelBytes ? ` (${fmtBytes(totalSelBytes)})` : ""}`
      : `${vis.length} elementi`;
    statusRight.textContent = clipboard.paths.length
      ? `${clipboard.cut ? "✂️ Tagliati" : "📋 Copiati"}: ${clipboard.paths.length} · Ctrl+V per incollare`
      : currentPath;
  }

  function renderSidebar() {
    const places = placesData?.places || [];
    const buildBtn = (p) => el(
      "button",
      {
        class: `os-finder-nav-btn${currentPath === p.path ? " active" : ""}`,
        type: "button",
        title: p.path,
        onclick: () => loadDir(p.path),
      },
      el("span", {}, p.icon),
      el("span", { style: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, p.label)
    );
    sidebarWoxList.replaceChildren(...places.filter((p) => p.group === "wox").map(buildBtn));
    sidebarSysList.replaceChildren(...places.filter((p) => p.group === "system").map(buildBtn));
  }

  function renderBreadcrumbs() {
    const parts = [];
    if (!currentPath) {
      breadcrumbWrap.replaceChildren();
      return;
    }
    const isWin = pathSep === "\\";
    const segments = currentPath.split(/[/\\]+/).filter(Boolean);
    if (!isWin) {
      parts.push({ label: "/", path: "/" });
    }
    let acc = isWin ? "" : "/";
    for (let i = 0; i < segments.length; i += 1) {
      const seg = segments[i];
      if (isWin) {
        acc = i === 0 ? `${seg}\\` : `${acc}${acc.endsWith("\\") ? "" : "\\"}${seg}`;
      } else {
        acc = acc === "/" ? `/${seg}` : `${acc}/${seg}`;
      }
      parts.push({ label: seg, path: acc });
    }

    const editBtn = el("button", {
      class: "os-fm-crumb-edit",
      type: "button",
      title: "Inserisci un percorso manualmente",
      onclick: async () => {
        const next = await openInputDialog({
          title: "Vai al percorso",
          label: "Inserisci il percorso della cartella da aprire",
          initial: currentPath,
          confirmText: "Apri",
        });
        if (next) loadDir(next);
      },
    }, "✎");

    const nodes = [];
    parts.forEach((pt, idx) => {
      if (idx > 0) nodes.push(el("span", { class: "os-fm-crumb-sep" }, "›"));
      nodes.push(
        el("button", {
          class: `os-fm-crumb${idx === parts.length - 1 ? " current" : ""}`,
          type: "button",
          onclick: () => loadDir(pt.path),
        }, pt.label)
      );
    });
    nodes.push(editBtn);
    breadcrumbWrap.replaceChildren(...nodes);
  }

  function showContextMenu(clientX, clientY, entry = null) {
    closeCtxMenu();
    const items = [];
    if (entry) {
      items.push({
        label: entry.isDir ? "📂 Apri cartella" : "👁 Apri / Anteprima",
        run: () => (entry.isDir ? loadDir(entry.path) : openPreview(entry)),
      });
      if (isPhotoCraftFile(entry) && onSendToPhotoCraft) {
        items.push({
          label: "🎨 Apri in PhotoCraft + PxC AI",
          run: () => onSendToPhotoCraft({ url: new URL(fileUrl(entry.path), location.origin).href, name: entry.name, type: "image" }),
        });
      }
      if (!entry.isDir && ["image", "video", "audio"].includes(entry.kind) && onSendToEditor) {
        items.push({
          label: "🎞️ Invia a Video Studio Editor",
          run: () => onSendToEditor({ url: new URL(fileUrl(entry.path), location.origin).href, name: entry.name, type: entry.kind }),
        });
      }
      if (!entry.isDir) {
        items.push({
          label: "⬇️ Scarica file",
          run: () => {
            const a = el("a", { href: fileUrl(entry.path, true), download: entry.name });
            a.click();
          },
        });
      }
      items.push({ sep: true });
      items.push({ label: "📋 Copia (Ctrl+C)", run: () => doCopy(false) });
      items.push({ label: "✂️ Taglia (Ctrl+X)", run: () => doCopy(true) });
      if (clipboard.paths.length) {
        items.push({ label: `📥 Incolla qui (${clipboard.paths.length})`, run: () => doPaste() });
      }
      items.push({ label: "✏️ Rinomina (F2)", run: () => doRename(entry) });
      items.push({ sep: true });
      items.push({ label: "🗑️ Elimina (Canc)", danger: true, run: () => doDelete() });
    } else {
      items.push({ label: "📁+ Nuova cartella", run: () => doNewFolder() });
      if (clipboard.paths.length) {
        items.push({ label: `📥 Incolla qui (${clipboard.paths.length})`, run: () => doPaste() });
      }
      items.push({ label: "↻ Aggiorna", run: () => loadDir(currentPath, { pushHistory: false }) });
    }

    const menu = el(
      "div",
      { class: "os-popover os-fm-ctx" },
      el("div", { class: "os-pop-list" }, ...items.map((it) => {
        if (it.sep) return el("div", { style: { height: "1px", background: "rgba(255,255,255,0.10)", margin: "3px 0" } });
        return el("button", {
          class: `os-pop-item${it.danger ? " danger" : ""}`,
          type: "button",
          onclick: () => { closeCtxMenu(); it.run(); },
        }, it.label);
      }))
    );
    document.body.append(menu);
    const mw = menu.offsetWidth || 210;
    const mh = menu.offsetHeight || 220;
    menu.style.left = `${Math.max(8, Math.min(window.innerWidth - mw - 8, clientX))}px`;
    menu.style.top = `${Math.max(8, Math.min(window.innerHeight - mh - 8, clientY))}px`;
    ctxMenu = menu;
  }

  function renderEntries() {
    const list = visibleEntries();
    const cutSet = new Set(clipboard.cut ? clipboard.paths : []);
    contentEl.classList.toggle("list-mode", viewMode === "list");

    if (!list.length) {
      contentEl.replaceChildren(
        el("div", { class: "os-task-empty" },
          el("div", { class: "os-task-empty-ic" }, "📂"),
          el("div", { style: { fontWeight: "600", color: "var(--os-text)" } }, filterText ? "Nessun file trovato per questo filtro" : "Cartella vuota")
        )
      );
      updateActionBar();
      return;
    }

    const cards = list.map((entry, idx) => {
      const isSel = selectedPaths.has(entry.path);
      const isCut = cutSet.has(entry.path);

      const thumbNode = entry.kind === "image"
        ? el("img", { src: fileUrl(entry.path), alt: entry.name, loading: "lazy", draggable: "false" })
        : el("span", { class: `os-fm-glyph is-${entry.kind}` }, kindGlyph(entry.kind));

      return el(
        "button",
        {
          class: `os-fm-item${isSel ? " selected" : ""}${isCut ? " is-cut" : ""}`,
          type: "button",
          title: `${entry.name}\n${entry.isDir ? "Cartella" : fmtBytes(entry.size)} · ${fmtDate(entry.mtimeMs)}`,
          onclick: (e) => {
            closeCtxMenu();
            if (e.shiftKey && lastClickedIdx >= 0) {
              const lo = Math.min(lastClickedIdx, idx);
              const hi = Math.max(lastClickedIdx, idx);
              if (!(e.ctrlKey || e.metaKey)) selectedPaths.clear();
              for (let i = lo; i <= hi; i += 1) selectedPaths.add(list[i].path);
            } else if (e.ctrlKey || e.metaKey) {
              if (selectedPaths.has(entry.path)) selectedPaths.delete(entry.path);
              else selectedPaths.add(entry.path);
              lastClickedIdx = idx;
            } else {
              selectedPaths.clear();
              selectedPaths.add(entry.path);
              lastClickedIdx = idx;
            }
            renderEntries();
          },
          ondblclick: () => {
            if (entry.isDir) loadDir(entry.path);
            else openPreview(entry);
          },
          oncontextmenu: (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!selectedPaths.has(entry.path)) {
              selectedPaths.clear();
              selectedPaths.add(entry.path);
              lastClickedIdx = idx;
              renderEntries();
            }
            showContextMenu(e.clientX, e.clientY, entry);
          },
        },
        el("div", { class: "os-fm-thumb" }, thumbNode),
        el("span", { class: "os-fm-name" }, entry.name),
        viewMode === "list"
          ? el("span", { class: "os-fm-meta-col" }, entry.isDir ? "Cartella" : fmtBytes(entry.size))
          : null,
        viewMode === "list"
          ? el("span", { class: "os-fm-date-col" }, fmtDate(entry.mtimeMs))
          : null
      );
    });

    contentEl.replaceChildren(...cards);
    updateActionBar();
  }

  async function loadDir(targetPath, { pushHistory = true, selectPath = null } = {}) {
    closeCtxMenu();
    try {
      const qs = new URLSearchParams();
      if (targetPath) qs.set("path", targetPath);
      if (showHidden) qs.set("showHidden", "1");
      const data = await api(`/api/fs/list?${qs.toString()}`);
      currentPath = data.path;
      parentPath = data.parent;
      pathSep = data.sep || "/";
      rawEntries = Array.isArray(data.entries) ? data.entries : [];
      selectedPaths.clear();
      if (selectPath && rawEntries.some((e) => e.path === selectPath)) {
        selectedPaths.add(selectPath);
      }
      lastClickedIdx = -1;
      if (pushHistory && historyStack[historyIdx] !== currentPath) {
        historyStack = historyStack.slice(0, historyIdx + 1);
        historyStack.push(currentPath);
        historyIdx = historyStack.length - 1;
      }
      renderSidebar();
      renderBreadcrumbs();
      renderEntries();
    } catch (err) {
      toast(`Impossibile aprire cartella: ${err?.message || err}`);
    }
  }

  function goHistory(delta) {
    const nextIdx = historyIdx + delta;
    if (nextIdx < 0 || nextIdx >= historyStack.length) return;
    historyIdx = nextIdx;
    loadDir(historyStack[historyIdx], { pushHistory: false });
  }

  const searchInput = el("input", {
    class: "os-finder-search",
    type: "search",
    placeholder: "Filtra...",
    style: { width: "150px" },
    oninput: (e) => { filterText = e.target.value; renderEntries(); },
  });

  const sortSelect = el("select", {
    class: "os-fm-select",
    title: "Ordina per",
    onchange: (e) => { sortMode = e.target.value; renderEntries(); },
  },
    el("option", { value: "name" }, "Nome"),
    el("option", { value: "date" }, "Data"),
    el("option", { value: "size" }, "Dimensione")
  );

  const btnGrid = el("button", {
    class: "active",
    type: "button",
    title: "Vista Griglia",
    onclick: () => {
      viewMode = "grid";
      btnGrid.classList.add("active");
      btnList.classList.remove("active");
      renderEntries();
    },
  }, "⊞");
  const btnList = el("button", {
    type: "button",
    title: "Vista Lista",
    onclick: () => {
      viewMode = "list";
      btnList.classList.add("active");
      btnGrid.classList.remove("active");
      renderEntries();
    },
  }, "☰");

  const btnHidden = el("button", {
    class: "os-fm-icon-btn",
    type: "button",
    title: "Mostra/nascondi file nascosti (.)",
    onclick: (e) => {
      showHidden = !showHidden;
      e.currentTarget.classList.toggle("active", showHidden);
      loadDir(currentPath, { pushHistory: false });
    },
  }, ".*");

  contentEl.addEventListener("click", (e) => {
    if (e.target === contentEl) {
      closeCtxMenu();
      selectedPaths.clear();
      renderEntries();
    }
  });
  contentEl.addEventListener("contextmenu", (e) => {
    if (e.target === contentEl) {
      e.preventDefault();
      showContextMenu(e.clientX, e.clientY, null);
    }
  });

  const root = el(
    "div",
    { class: "os-finder os-fm", tabindex: "0" },
    el(
      "aside",
      { class: "os-finder-sidebar os-fm-sidebar" },
      el("div", {}, el("div", { class: "os-finder-sec-title" }, "Wox & Studio"), sidebarWoxList),
      el("div", {}, el("div", { class: "os-finder-sec-title" }, "Cartelle"), sidebarSysList)
    ),
    el(
      "div",
      { class: "os-finder-main" },
      el(
        "div",
        { class: "os-fm-nav-bar" },
        el("div", { class: "os-fm-nav-btns" }, btnBack, btnFwd, btnUp, btnRefresh),
        breadcrumbWrap,
        el("div", { class: "os-finder-tools" },
          sortSelect,
          btnHidden,
          el("div", { class: "os-finder-seg" }, btnGrid, btnList),
          searchInput
        )
      ),
      el(
        "div",
        { class: "os-fm-act-bar" },
        btnNewDir,
        el("span", { class: "os-fm-act-sep" }),
        btnCopy,
        btnCut,
        btnPaste,
        el("span", { class: "os-fm-act-sep" }),
        btnRename,
        btnDelete,
        btnPreview,
        btnPhotoCraft,
        btnEditor
      ),
      contentEl,
      el("div", { class: "os-finder-status" }, statusLeft, statusRight)
    )
  );

  // Keyboard shortcuts when File Manager window is active
  root.addEventListener("keydown", (e) => {
    if (e.target.closest("input, textarea, select")) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "c") { e.preventDefault(); doCopy(false); }
    else if (mod && e.key.toLowerCase() === "x") { e.preventDefault(); doCopy(true); }
    else if (mod && e.key.toLowerCase() === "v") { e.preventDefault(); doPaste(); }
    else if (mod && e.key.toLowerCase() === "a") {
      e.preventDefault();
      selectedPaths = new Set(visibleEntries().map((x) => x.path));
      renderEntries();
    } else if (e.key === "F2") { e.preventDefault(); doRename(); }
    else if (e.key === "Delete") { e.preventDefault(); doDelete(); }
    else if (e.key === "Backspace") { e.preventDefault(); if (parentPath) loadDir(parentPath); }
    else if (e.key === "Enter") {
      const sel = selectedEntries();
      if (sel.length === 1) {
        e.preventDefault();
        if (sel[0].isDir) loadDir(sel[0].path);
        else openPreview(sel[0]);
      }
    } else if (e.key === "Escape") {
      closeCtxMenu();
      selectedPaths.clear();
      renderEntries();
    }
  });

  const onDocPointerDown = (e) => {
    if (ctxMenu && !ctxMenu.contains(e.target)) closeCtxMenu();
  };
  document.addEventListener("pointerdown", onDocPointerDown);

  // Boot: load places & open Wox OUT (or ComfyUI Output fallback)
  (async () => {
    try {
      placesData = await api("/api/fs/places");
      renderSidebar();
      await loadDir(placesData.defaultDir);
    } catch (err) {
      statusLeft.textContent = "Errore caricamento File Manager";
      toast(`File Manager: ${err?.message || err}`);
    }
  })();

  return {
    node: root,
    dispose() {
      closeCtxMenu();
      document.removeEventListener("pointerdown", onDocPointerDown);
    },
  };
}
