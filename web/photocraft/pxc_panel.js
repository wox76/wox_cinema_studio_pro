// Integrated PxC AI Studio panel for WoxOS PhotoCraft
// Directly linked to the active document being edited in PhotoCraft (no duplicate preview card in the sidebar).

const MODES = [
  { id: "inpaint", label: "🖌️ Fill", hint: "Modifica o aggiungi un elemento. Se hai una selezione attiva sul canvas, cambia SOLO l'area selezionata lasciando il resto 100% invariato." },
  { id: "remove", label: "🧹 Remove", hint: "Rimuovi un oggetto dalla foto. Con una selezione attiva, agisce esclusivamente dentro la selezione." },
  { id: "edit", label: "🪄 Edit", hint: "Modifica la foto da istruzione testuale. Se hai una selezione attiva, la modifica viene applicata SOLO nella zona selezionata." },
  { id: "txt2img", label: "🖼️ Text→Img", hint: "Genera una nuova immagine da zero e aprila subito in PhotoCraft." },
  { id: "outpaint", label: "📐 Expand", hint: "Estende i bordi della foto attiva ricostruendo lo sfondo in modo naturale." },
  { id: "upscale", label: "🔍 Upscale", hint: "Ingrandisce e migliora i dettagli della foto attiva in alta definizione." },
  { id: "remove_bg", label: "✂️ No-BG", hint: "Scontorna automaticamente la foto attiva con BiRefNet (PNG trasparente)." },
];

const T2I_SIZES = [
  { label: "1024 × 1024 (1:1)", w: 1024, h: 1024 },
  { label: "1344 × 768 (16:9)", w: 1344, h: 768 },
  { label: "768 × 1344 (9:16)", w: 768, h: 1344 },
  { label: "1280 × 832 (3:2)", w: 1280, h: 832 },
  { label: "832 × 1280 (2:3)", w: 832, h: 1280 },
];

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "style" && typeof v === "object") Object.assign(node.style, v);
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === "class") node.className = v;
    else if (v === true) node.setAttribute(k, "");
    else node.setAttribute(k, String(v));
  }
  for (const ch of children.flat()) {
    if (ch === null || ch === undefined || ch === false) continue;
    node.append(typeof ch === "string" ? document.createTextNode(ch) : ch);
  }
  return node;
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Impossibile caricare l'immagine."));
    img.src = src;
  });
}

function roundTo(v, mult) {
  return Math.max(mult * 4, Math.round(v / mult) * mult);
}

export function initIntegratedPxcPanel() {
  const drawer = document.getElementById("wox_pxc_drawer");
  const stage = document.getElementById("photocraft_stage");
  const toggleBtn = document.getElementById("wox_pxc_toggle_btn");
  const toggleDot = document.getElementById("wox_pxc_toggle_dot");
  const toggleLbl = document.getElementById("wox_pxc_toggle_lbl");
  if (!drawer || !toggleBtn || !stage) return;

  // State
  let aiStatus = null;
  let mode = "inpaint";
  let modelChoice = "qwen_turbo"; // qwen_turbo | qwen_hq | krea2
  let sourceImg = null;
  let sourceName = "";
  let sourceRgbaCache = null; // { img, w, h, data } cached for fast Magic Wand
  let maskCanvas = document.createElement("canvas"); // full-res mask (alpha > 0 = selected)
  let maskHasPaint = false;
  let maskOverlayOpen = false;
  let tool = "draw"; // draw | wand | lasso | poly | rect | ellipse | eraser
  let selOp = "add"; // add | new | sub
  let brushSize = 48;
  let wandTolerance = 24;
  let wandContiguous = true;
  let featherPxSetting = 4;
  let drawing = false;
  let activeEraseStroke = false;
  let rectStart = null;
  let lassoPts = [];
  let polyPts = [];
  let lastPt = null;
  let hoverPt = null;
  let cachedEdgePts = [];
  let antPhase = 0;
  let antTimer = null;
  let maskUndoStack = [];
  let maskRedoStack = [];
  let lastUsedMaskDataUrl = null;
  let editHistory = []; // [{ dataUrl, name, maskDataUrl }]
  let editHistoryIdx = -1;
  let beforeResultDataUrl = null;
  let t2iSizeIdx = 0;
  let upscaleChoice = "1.5";
  let expandPad = { top: 0, right: 256, bottom: 0, left: 256 };
  let activeJobId = null;
  let resultDataUrl = null;
  let resultName = "photocraft_ai.png";
  let showingBefore = false;
  let autoSend = true;

  // ---- FLOATING DRAW SELECTION & LIBRARY DOCK ON PHOTOCRAFT STAGE ----
  const stageDrawDock = el("div", { id: "pxc_draw_sel_dock" });
  stage.append(stageDrawDock);

  // ---- WOX OS LIBRARY IMAGE PICKER MODAL (directly over PhotoCraft stage) ----
  let libraryModalOpen = false;
  let libraryItems = [];
  let libraryQuery = "";
  const libCountBadge = el("span", { class: "pxc-lib-count" }, "0 immagini");
  const libSearchInput = el("input", {
    class: "pxc-lib-search",
    type: "search",
    placeholder: "Cerca per nome o app...",
    oninput: (e) => {
      libraryQuery = String(e.target.value || "").trim().toLowerCase();
      renderLibraryGrid();
    },
  });
  const libGrid = el("div", { class: "pxc-lib-grid" });
  const libModal = el(
    "div",
    { id: "pxc_library_modal", class: "pxc-lib-modal", style: { display: "none" } },
    el(
      "div",
      { class: "pxc-lib-head" },
      el("span", { class: "pxc-lib-title" }, "📚 Libreria WoxOS"),
      libCountBadge,
      libSearchInput,
      el("button", { class: "pxc-btn", type: "button", title: "Ricarica libreria", onclick: () => void loadLibraryImages() }, "↻ Aggiorna"),
      el("button", { class: "pxc-btn", type: "button", title: "Chiudi (Esc)", onclick: () => setLibraryModalOpen(false) }, "✕ Chiudi")
    ),
    libGrid
  );
  stage.append(libModal);

  function formatLibDate(iso) {
    if (!iso) return "";
    try {
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return "";
      return d.toLocaleString("it-IT", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
    } catch { return ""; }
  }

  function guessMimeFromName(name) {
    const lower = String(name || "").toLowerCase();
    if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
    if (lower.endsWith(".webp")) return "image/webp";
    if (lower.endsWith(".gif")) return "image/gif";
    if (lower.endsWith(".bmp")) return "image/bmp";
    return "image/png";
  }

  function renderLibraryGrid() {
    const q = libraryQuery;
    const filtered = q
      ? libraryItems.filter((it) => it.name.toLowerCase().includes(q) || it.app.toLowerCase().includes(q))
      : libraryItems;
    libCountBadge.textContent = `${filtered.length} ${filtered.length === 1 ? "immagine" : "immagini"}`;

    if (!filtered.length) {
      libGrid.replaceChildren(
        el("div", { class: "pxc-lib-empty" },
          libraryItems.length
            ? `Nessuna immagine trovata per "${libraryQuery}".`
            : "Nessuna immagine ancora nella Libreria WoxOS. Genera o salva un'immagine in WoxOS oppure apri un file dal PC."
        )
      );
      return;
    }

    libGrid.replaceChildren(
      ...filtered.map((item) => {
        const card = el(
          "button",
          {
            class: "pxc-lib-card",
            type: "button",
            title: `Apri ${item.name} in PhotoCraft`,
            onclick: async () => {
              card.disabled = true;
              const nameEl = card.querySelector(".pxc-lib-name");
              if (nameEl) nameEl.textContent = "Apertura in PhotoCraft...";
              try {
                if (typeof window.__woxPhotoCraftImport === "function") {
                  await window.__woxPhotoCraftImport({
                    url: item.url,
                    name: item.name,
                    mime: guessMimeFromName(item.name),
                  });
                } else {
                  await setSourceFromUrl(item.url, item.name);
                }
                setLibraryModalOpen(false);
              } catch (err) {
                showError(`Errore apertura immagine: ${err?.message || err}`);
                card.disabled = false;
                if (nameEl) nameEl.textContent = item.name;
              }
            },
          },
          el(
            "div",
            { class: "pxc-lib-thumb-wrap" },
            el("img", { class: "pxc-lib-thumb", src: item.url, alt: item.name, loading: "lazy" }),
            item.app ? el("span", { class: "pxc-lib-app-tag" }, item.app) : null
          ),
          el(
            "div",
            { class: "pxc-lib-meta" },
            el("span", { class: "pxc-lib-name" }, item.name),
            item.date ? el("span", { class: "pxc-lib-date" }, item.date) : null
          )
        );
        return card;
      })
    );
  }

  async function loadLibraryImages() {
    libGrid.replaceChildren(el("div", { class: "pxc-lib-empty" }, "Caricamento immagini dalla Libreria WoxOS..."));
    try {
      const resp = await fetch("/api/history?limit=200");
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      const entries = Array.isArray(data) ? data : (data?.entries || data?.items || data?.runs || []);
      const seen = new Set();
      const collected = [];
      for (const entry of entries) {
        const app = String(entry?.app || "wox");
        const date = formatLibDate(entry?.created || entry?.finished || entry?.started);
        const outputs = Array.isArray(entry?.outputs) ? entry.outputs : [];
        for (const out of outputs) {
          if (!out?.url) continue;
          const isImg = out.type === "image" || /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(String(out.name || out.file || ""));
          if (!isImg || seen.has(out.url)) continue;
          seen.add(out.url);
          collected.push({
            url: out.url,
            name: String(out.name || out.file || "immagine.png"),
            app,
            date,
          });
        }
      }
      libraryItems = collected;
      renderLibraryGrid();
    } catch (err) {
      libGrid.replaceChildren(el("div", { class: "pxc-lib-empty" }, `Impossibile caricare la Libreria WoxOS: ${err?.message || err}`));
    }
  }

  function setLibraryModalOpen(open) {
    libraryModalOpen = open;
    libModal.style.display = open ? "flex" : "none";
    if (open) {
      if (maskOverlayOpen) setStageMaskOpen(false);
      void loadLibraryImages();
      setTimeout(() => { try { libSearchInput.focus(); } catch {} }, 40);
    }
    updateStageDrawDock(maskHasPaint ? getMaskBounds() : null);
  }

  // ---- STAGE FULL-SIZE PRECISION MASK OVERLAY (Selection Studio for PxC) ----
  const stageMaskModal = el("div", { id: "pxc_stage_mask_modal", class: "pxc-stage-mask-modal", style: { display: "none" } });
  const stageImgCanvas = el("canvas", { id: "pxc_stage_src_canvas" });
  const stagePaintCanvas = el("canvas", { id: "pxc_stage_paint_canvas" });
  const stageToolbar = el("div", { class: "pxc-stage-mask-bar" });
  const stageSubbar = el("div", { class: "pxc-stage-subbar" });
  const stageHeader = el("div", { class: "pxc-stage-mask-header" }, stageToolbar, stageSubbar);
  const stageHintLeft = el("span", {}, "✏️ Draw Selection · Shift=Aggiungi · Alt o Tasto destro=Sottrai · Rotella o [ ]=Punta · Ctrl+Z=Annulla");
  const stageHintBar = el("div", { class: "pxc-stage-hint" }, stageHintLeft, el("span", {}, "Esc per confermare"));
  const stageCanvasWrap = el("div", { class: "pxc-stage-canvas-wrap" }, stageImgCanvas, stagePaintCanvas);
  stageMaskModal.append(stageHeader, el("div", { class: "pxc-stage-canvas-area" }, stageCanvasWrap), stageHintBar);
  stage.append(stageMaskModal);

  // ---- SIDEBAR DRAWER DOM (Clean, focused, NO mini-image box) ----
  const headDot = el("span", { class: "pxc-dot" });
  const headStatus = el("span", {}, "ComfyUI...");
  const collapseBtn = el("button", { class: "pxc-icon-btn", type: "button", title: "Nascondi pannello PxC AI" }, "✕");

  const modeBar = el("div", { class: "pxc-modes" });
  const modelSelect = el("select", { class: "pxc-select" });
  const hintBox = el("div", { class: "pxc-hint" });

  // Compact 1-line active PhotoCraft document bar + Undo/Redo history
  const docDot = el("span", { class: "pxc-dot" });
  const docText = el("span", { class: "pxc-doc-text" }, "Apri una foto in PhotoCraft o dalla Libreria");
  const docVerBadge = el("span", { class: "pxc-doc-version", style: { display: "none" } }, "v1");
  const docUndoBtn = el("button", {
    class: "pxc-icon-btn",
    type: "button",
    title: "Annulla ultima modifica PxC (ripristina immagine e selezione precedente)",
    style: { display: "none" },
    onclick: () => void stepEditHistory(-1),
  }, "↩");
  const docRedoBtn = el("button", {
    class: "pxc-icon-btn",
    type: "button",
    title: "Ripristina modifica PxC successiva",
    style: { display: "none" },
    onclick: () => void stepEditHistory(1),
  }, "↪");
  const docLibBtn = el("button", {
    class: "pxc-btn",
    type: "button",
    style: { padding: "5px 9px", fontSize: "12px", flexShrink: "0" },
    title: "Carica un'immagine dalla Libreria WoxOS direttamente in PhotoCraft",
    onclick: () => setLibraryModalOpen(true),
  }, "📚 Libreria");
  const docSyncBtn = el("button", {
    class: "pxc-icon-btn",
    type: "button",
    title: "Aggiorna dagli appunti dopo modifiche manuali in PhotoCraft (Ctrl+Shift+C)",
    onclick: () => void syncFromClipboard(),
  }, "↻");
  const docBar = el("div", { class: "pxc-doc-bar" }, docDot, docText, docVerBadge, docUndoBtn, docRedoBtn, docLibBtn, docSyncBtn);

  // Compact optional selection mask row (for Fill / Remove / Edit)
  const maskActionRow = el("div", { class: "pxc-mask-action-row" });

  const extraControls = el("div", {});

  const promptInput = el("textarea", {
    class: "pxc-textarea",
    placeholder: "Descrivi la modifica da applicare... (Ctrl+Invio per avviare)",
  });
  const autoSendCheckbox = el("input", { type: "checkbox", checked: true });
  autoSendCheckbox.addEventListener("change", () => { autoSend = autoSendCheckbox.checked; });

  const genBtn = el("button", { class: "pxc-btn primary", type: "button" }, "✨ Genera con PxC AI");
  const cancelBtn = el("button", { class: "pxc-btn danger", type: "button", style: { display: "none", width: "100%" } }, "⏹ Annulla generazione");

  const progBox = el("div", { class: "pxc-prog-box", style: { display: "none" } });
  const progLabel = el("div", { class: "pxc-row between" });
  const progPhaseEl = el("span", {}, "Avvio...");
  const progPctEl = el("span", { style: { color: "#a5b4fc", fontWeight: "700" } }, "0%");
  progLabel.append(progPhaseEl, progPctEl);
  const progFill = el("div", { class: "pxc-prog-fill" });
  progBox.append(progLabel, el("div", { class: "pxc-prog-track" }, progFill));

  const errBox = el("div", { class: "pxc-err", style: { display: "none" } });
  const toastBox = el("div", { class: "pxc-toast" });

  const resultBox = el("div", { class: "pxc-result-box", style: { display: "none" } });
  const resultImgEl = el("img", { class: "pxc-result-img", alt: "Risultato PxC AI" });
  const resultCompareBtn = el("button", { class: "pxc-btn", type: "button" }, "👁 Prima/Dopo");
  const resultUndoBtn = el("button", { class: "pxc-btn", type: "button", title: "Torna all'immagine precedente e ripristina la selezione per riprovare" }, "↩ Annulla");
  const resultSaveLibBtn = el("button", { class: "pxc-btn active", type: "button", title: "Salva il risultato nella Libreria WoxOS" }, "💾 Salva in Libreria");
  const resultSendBtn = el("button", { class: "pxc-btn", type: "button" }, "➕ Invia a PhotoCraft");
  const resultDlLink = el("a", { class: "pxc-btn", download: "photocraft_ai.png", style: { textDecoration: "none" } }, "⬇️ PNG");
  resultBox.append(
    el("div", { class: "pxc-row between" },
      el("span", { class: "pxc-label", style: { color: "#86efac" } }, "✔ Modifica applicata (pronta per il prossimo passo)"),
      resultCompareBtn
    ),
    resultImgEl,
    el("div", { class: "pxc-src-actions" }, resultSaveLibBtn, resultUndoBtn, resultSendBtn, resultDlLink)
  );

  const body = el(
    "div",
    { class: "pxc-body" },
    modeBar,
    el("div", { class: "pxc-row" }, el("span", { class: "pxc-label", style: { flexShrink: "0" } }, "Modello:"), modelSelect),
    docBar,
    maskActionRow,
    extraControls,
    hintBox,
    el("div", { style: { display: "flex", flexDirection: "column", gap: "6px" } },
      el("div", { class: "pxc-row between" },
        el("span", { class: "pxc-label" }, "Prompt"),
        el("label", { class: "pxc-check" }, autoSendCheckbox, "Invia subito a PhotoCraft")
      ),
      promptInput
    ),
    genBtn,
    cancelBtn,
    progBox,
    errBox,
    toastBox,
    resultBox
  );

  drawer.replaceChildren(
    el("div", { class: "pxc-head" },
      el("div", { class: "pxc-brand" }, el("span", { class: "pxc-brand-badge" }, "P × C"), "AI Studio"),
      el("div", { class: "pxc-head-right" }, headDot, headStatus, collapseBtn)
    ),
    body
  );

  function setDrawerOpen(open) {
    drawer.classList.toggle("collapsed", !open);
    toggleBtn.style.display = open ? "none" : "inline-flex";
    requestAnimationFrame(() => {
      window.dispatchEvent(new Event("resize"));
      setTimeout(() => window.dispatchEvent(new Event("resize")), 120);
    });
  }

  collapseBtn.addEventListener("click", () => setDrawerOpen(false));
  toggleBtn.addEventListener("click", () => setDrawerOpen(true));
  setDrawerOpen(window.innerWidth >= 820);

  function showError(msg) {
    if (!msg) {
      errBox.style.display = "none";
      errBox.textContent = "";
    } else {
      errBox.style.display = "block";
      errBox.textContent = msg;
    }
  }

  let toastTimer = null;
  function showToast(msg) {
    if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; }
    if (!msg) {
      toastBox.style.display = "none";
      toastBox.textContent = "";
      return;
    }
    toastBox.textContent = msg;
    toastBox.style.display = "block";
    toastTimer = setTimeout(() => {
      toastBox.style.display = "none";
      toastTimer = null;
    }, 3600);
  }

  function updateDocBar() {
    if (mode === "txt2img") {
      docBar.style.display = "none";
      return;
    }
    docBar.style.display = "flex";
    if (sourceImg) {
      docDot.className = "pxc-dot online";
      docText.textContent = `${sourceName} (${sourceImg.naturalWidth}×${sourceImg.naturalHeight})`;
    } else {
      docDot.className = "pxc-dot";
      docText.textContent = "Apri una foto o dalla Libreria";
    }
    const hasHist = editHistory.length > 1;
    docVerBadge.style.display = hasHist ? "inline-block" : "none";
    if (hasHist) docVerBadge.textContent = `v${editHistoryIdx + 1}/${editHistory.length}`;
    docUndoBtn.style.display = hasHist ? "inline-flex" : "none";
    docRedoBtn.style.display = hasHist ? "inline-flex" : "none";
    docUndoBtn.disabled = editHistoryIdx <= 0;
    docRedoBtn.disabled = editHistoryIdx >= editHistory.length - 1;
    resultUndoBtn.disabled = editHistoryIdx <= 0;
  }

  // ---- PRECISION STAGE MASK OVERLAY (DRAW SELECTION) ----
  function rebuildEdgeCache() {
    cachedEdgePts = [];
    if (!sourceImg || !maskOverlayOpen || !maskHasPaint) return;
    const dw = stagePaintCanvas.width;
    const dh = stagePaintCanvas.height;
    if (dw < 2 || dh < 2) return;
    const tmp = document.createElement("canvas");
    tmp.width = dw;
    tmp.height = dh;
    const tctx = tmp.getContext("2d");
    tctx.drawImage(maskCanvas, 0, 0, dw, dh);
    const d = tctx.getImageData(0, 0, dw, dh).data;
    const isSel = (x, y) => x >= 0 && y >= 0 && x < dw && y < dh && d[(y * dw + x) * 4 + 3] > 20;
    for (let y = 0; y < dh; y++) {
      for (let x = 0; x < dw; x++) {
        if (!isSel(x, y)) continue;
        if (!isSel(x - 1, y) || !isSel(x + 1, y) || !isSel(x, y - 1) || !isSel(x, y + 1)) {
          cachedEdgePts.push(x, y);
        }
      }
    }
  }

  function updateStageDrawDock(bbox = null) {
    if (maskOverlayOpen || libraryModalOpen) {
      stageDrawDock.style.display = "none";
      return;
    }
    stageDrawDock.style.display = "flex";
    stageDrawDock.classList.toggle("is-home", !sourceImg);
    stageDrawDock.classList.toggle("has-selection", Boolean(bbox));
    const items = [];
    if (!sourceImg) {
      const iconWrap = el("span", { style: { display: "inline-flex", lineHeight: "0" } });
      iconWrap.innerHTML = `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="M21 15l-4.5-4.5L11 16l-2.5-2.5L3 19"/></svg>`;
      items.push(
        el("button", {
          class: "pxc-dock-home-card",
          type: "button",
          title: "Carica un'immagine dalla Libreria WoxOS direttamente in PhotoCraft",
          onclick: () => setLibraryModalOpen(true),
        }, iconWrap, el("span", {}, "Apri la tua Libreria WoxOS."))
      );
    } else if (bbox) {
      items.push(
        el("button", {
          class: "pxc-dock-btn",
          type: "button",
          title: "Carica un'altra immagine dalla Libreria WoxOS",
          onclick: () => setLibraryModalOpen(true),
        }, "📚 Libreria"),
        el("span", { class: "pxc-dock-badge" }, `🎯 Selezione PxC · ${bbox.w}×${bbox.h} px`),
        el("button", {
          class: "pxc-dock-btn primary",
          type: "button",
          title: "Modifica la selezione con Draw Selection (Alt+S)",
          onclick: () => openDrawSelection(),
        }, "✏️ Draw Selection"),
        el("button", {
          class: "pxc-dock-btn",
          type: "button",
          title: "Cancella selezione PxC",
          onclick: () => clearMask(),
        }, "🗑️")
      );
    } else {
      items.push(
        el("button", {
          class: "pxc-dock-btn",
          type: "button",
          title: "Carica un'immagine dalla Libreria WoxOS",
          onclick: () => setLibraryModalOpen(true),
        }, "📚 Libreria"),
        el("button", {
          class: "pxc-dock-btn primary",
          type: "button",
          title: "Disegna una selezione sulla foto che verrà usata automaticamente da PxC AI (Alt+S)",
          onclick: () => openDrawSelection(),
        }, "✏️ Draw Selection")
      );
    }
    stageDrawDock.replaceChildren(...items);
  }

  function imageToDataUrl(img) {
    const c = document.createElement("canvas");
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    c.getContext("2d").drawImage(img, 0, 0);
    return c.toDataURL("image/png");
  }

  function getSourceRgba() {
    if (!sourceImg) return null;
    if (sourceRgbaCache && sourceRgbaCache.img === sourceImg) return sourceRgbaCache;
    const w = sourceImg.naturalWidth;
    const h = sourceImg.naturalHeight;
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d");
    ctx.drawImage(sourceImg, 0, 0);
    sourceRgbaCache = { img: sourceImg, w, h, data: ctx.getImageData(0, 0, w, h).data };
    return sourceRgbaCache;
  }

  function pushMaskUndo() {
    if (!sourceImg || !maskCanvas.width || !maskCanvas.height) return;
    try {
      const snap = maskCanvas.getContext("2d").getImageData(0, 0, maskCanvas.width, maskCanvas.height);
      maskUndoStack.push(snap);
      if (maskUndoStack.length > 15) maskUndoStack.shift();
      maskRedoStack = [];
    } catch { /* ignore */ }
  }

  function syncMaskHasPaint() {
    const data = maskCanvas.getContext("2d").getImageData(0, 0, maskCanvas.width, maskCanvas.height).data;
    let any = false;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] > 20) { any = true; break; }
    }
    maskHasPaint = any;
  }

  function undoMask() {
    if (!maskUndoStack.length || !sourceImg) return;
    const mctx = maskCanvas.getContext("2d");
    maskRedoStack.push(mctx.getImageData(0, 0, maskCanvas.width, maskCanvas.height));
    const prev = maskUndoStack.pop();
    mctx.putImageData(prev, 0, 0);
    polyPts = [];
    syncMaskHasPaint();
    rebuildEdgeCache();
    renderStageToolbar();
    renderStageOverlay();
    renderMaskActionRow();
  }

  function redoMask() {
    if (!maskRedoStack.length || !sourceImg) return;
    const mctx = maskCanvas.getContext("2d");
    maskUndoStack.push(mctx.getImageData(0, 0, maskCanvas.width, maskCanvas.height));
    const next = maskRedoStack.pop();
    mctx.putImageData(next, 0, 0);
    polyPts = [];
    syncMaskHasPaint();
    rebuildEdgeCache();
    renderStageToolbar();
    renderStageOverlay();
    renderMaskActionRow();
  }

  async function applyMaskFromDataUrl(dataUrl) {
    if (!dataUrl || !sourceImg) return;
    try {
      const img = await loadImage(dataUrl);
      pushMaskUndo();
      const mctx = maskCanvas.getContext("2d");
      mctx.clearRect(0, 0, maskCanvas.width, maskCanvas.height);
      mctx.drawImage(img, 0, 0, maskCanvas.width, maskCanvas.height);
      syncMaskHasPaint();
      rebuildEdgeCache();
      renderStageToolbar();
      renderStageOverlay();
      renderMaskActionRow();
    } catch { /* ignore */ }
  }

  function morphMask(deltaPx) {
    if (!sourceImg || !maskHasPaint) return;
    pushMaskUndo();
    const w = maskCanvas.width;
    const h = maskCanvas.height;
    const absR = Math.max(2, Math.abs(deltaPx));
    const tmp = document.createElement("canvas");
    tmp.width = w;
    tmp.height = h;
    const tctx = tmp.getContext("2d");
    tctx.filter = `blur(${absR}px)`;
    tctx.drawImage(maskCanvas, 0, 0);
    tctx.filter = "none";
    const imgData = tctx.getImageData(0, 0, w, h);
    const d = imgData.data;
    const thresh = deltaPx > 0 ? 22 : 232;
    let any = false;
    for (let i = 0; i < d.length; i += 4) {
      const v = d[i + 3] >= thresh ? 255 : 0;
      d[i] = 255; d[i + 1] = 255; d[i + 2] = 255; d[i + 3] = v;
      if (v > 0) any = true;
    }
    maskCanvas.getContext("2d").putImageData(imgData, 0, 0);
    maskHasPaint = any;
    rebuildEdgeCache();
    renderStageToolbar();
    renderStageOverlay();
    renderMaskActionRow();
  }

  function applyMagicWand(mx, my, effectiveOp) {
    const src = getSourceRgba();
    if (!src) return;
    const { w, h, data } = src;
    const sx = Math.max(0, Math.min(w - 1, Math.round(mx)));
    const sy = Math.max(0, Math.min(h - 1, Math.round(my)));
    const seedIdx = (sy * w + sx) * 4;
    const sr = data[seedIdx], sg = data[seedIdx + 1], sb = data[seedIdx + 2];
    const maxDist = (wandTolerance / 100) * 441.67;
    const maxDistSq = maxDist * maxDist;

    pushMaskUndo();
    const mctx = maskCanvas.getContext("2d");
    if (effectiveOp === "new") mctx.clearRect(0, 0, w, h);
    const maskImg = mctx.getImageData(0, 0, w, h);
    const md = maskImg.data;
    const writeAlpha = effectiveOp === "sub" ? 0 : 255;

    if (wandContiguous) {
      const visited = new Uint8Array(w * h);
      const queue = new Int32Array(w * h);
      let head = 0, tail = 0;
      const start = sy * w + sx;
      visited[start] = 1;
      queue[tail++] = start;
      while (head < tail) {
        const idx = queue[head++];
        const p = idx * 4;
        md[p] = 255; md[p + 1] = 255; md[p + 2] = 255; md[p + 3] = writeAlpha;
        const x = idx % w;
        const y = (idx - x) / w;
        const check = (nx, ny) => {
          const nIdx = ny * w + nx;
          if (visited[nIdx]) return;
          const np = nIdx * 4;
          const dr = data[np] - sr;
          const dg = data[np + 1] - sg;
          const db = data[np + 2] - sb;
          if (dr * dr + dg * dg + db * db <= maxDistSq) {
            visited[nIdx] = 1;
            queue[tail++] = nIdx;
          }
        };
        if (x > 0) check(x - 1, y);
        if (x + 1 < w) check(x + 1, y);
        if (y > 0) check(x, y - 1);
        if (y + 1 < h) check(x, y + 1);
      }
    } else {
      for (let i = 0; i < data.length; i += 4) {
        const dr = data[i] - sr;
        const dg = data[i + 1] - sg;
        const db = data[i + 2] - sb;
        if (dr * dr + dg * dg + db * db <= maxDistSq) {
          md[i] = 255; md[i + 1] = 255; md[i + 2] = 255; md[i + 3] = writeAlpha;
        }
      }
    }
    mctx.putImageData(maskImg, 0, 0);
    syncMaskHasPaint();
    rebuildEdgeCache();
    renderStageToolbar();
    renderStageOverlay();
    renderMaskActionRow();
  }

  function resolveEffectiveOp(ev) {
    if (tool === "eraser") return "sub";
    if (ev?.button === 2 || ev?.altKey) return "sub";
    if (ev?.shiftKey) return "add";
    return selOp;
  }

  function commitPolygon(effectiveOp = selOp) {
    if (polyPts.length < 3 || !sourceImg) {
      polyPts = [];
      renderStageOverlay();
      return;
    }
    pushMaskUndo();
    const mctx = maskCanvas.getContext("2d");
    if (effectiveOp === "new") mctx.clearRect(0, 0, maskCanvas.width, maskCanvas.height);
    mctx.save();
    mctx.globalCompositeOperation = effectiveOp === "sub" ? "destination-out" : "source-over";
    mctx.fillStyle = "rgba(255,255,255,1)";
    mctx.beginPath();
    mctx.moveTo(polyPts[0].mx, polyPts[0].my);
    for (let i = 1; i < polyPts.length; i++) mctx.lineTo(polyPts[i].mx, polyPts[i].my);
    mctx.closePath();
    mctx.fill();
    mctx.restore();
    polyPts = [];
    syncMaskHasPaint();
    rebuildEdgeCache();
    renderStageToolbar();
    renderStageOverlay();
    renderMaskActionRow();
  }

  function openDrawSelection() {
    if (!sourceImg) {
      showError("Apri prima un'immagine in PhotoCraft (File → Open, trascinala o usa 📚 Libreria).");
      return;
    }
    if (mode !== "inpaint" && mode !== "remove" && mode !== "edit") {
      mode = "inpaint";
      renderAllControls();
    }
    if (!["draw", "wand", "lasso", "poly", "rect", "ellipse", "eraser"].includes(tool)) tool = "draw";
    setStageMaskOpen(true);
  }

  function invertMask() {
    if (!sourceImg) return;
    pushMaskUndo();
    const w = maskCanvas.width;
    const h = maskCanvas.height;
    const mctx = maskCanvas.getContext("2d");
    const imgData = mctx.getImageData(0, 0, w, h);
    const d = imgData.data;
    let any = false;
    for (let i = 0; i < d.length; i += 4) {
      const inv = d[i + 3] > 20 ? 0 : 255;
      d[i] = 255; d[i + 1] = 255; d[i + 2] = 255; d[i + 3] = inv;
      if (inv > 0) any = true;
    }
    mctx.putImageData(imgData, 0, 0);
    maskHasPaint = any;
    rebuildEdgeCache();
    renderStageToolbar();
    renderStageOverlay();
    renderMaskActionRow();
  }

  function renderStageToolbar() {
    const selectTool = (nextTool) => {
      if (tool === "poly" && polyPts.length >= 3) commitPolygon(selOp);
      polyPts = [];
      tool = nextTool;
      renderStageToolbar();
      renderStageOverlay();
    };

    // Row 1: Selection Tools + Primary Confirm
    const toolRow = [
      el("button", { class: `pxc-btn${tool === "draw" ? " active" : ""}`, type: "button", title: "Disegna selezione a mano libera", onclick: () => selectTool("draw") }, "✏️ Draw Selection"),
      el("button", { class: `pxc-btn${tool === "wand" ? " active" : ""}`, type: "button", title: "Bacchetta Magica (seleziona aree di colore simile con 1 clic)", onclick: () => selectTool("wand") }, "🪄 Bacchetta"),
      el("button", { class: `pxc-btn${tool === "lasso" ? " active" : ""}`, type: "button", title: "Lazo a mano libera (trascina e rilascia per chiudere)", onclick: () => selectTool("lasso") }, "➰ Lazo"),
      el("button", { class: `pxc-btn${tool === "poly" ? " active" : ""}`, type: "button", title: "Lazo Poligonale (clicca i vertici, doppio clic o Invio per chiudere)", onclick: () => selectTool("poly") }, "📐 Poligono"),
      el("button", { class: `pxc-btn${tool === "rect" ? " active" : ""}`, type: "button", title: "Selezione Rettangolare", onclick: () => selectTool("rect") }, "⬜ Rettangolo"),
      el("button", { class: `pxc-btn${tool === "ellipse" ? " active" : ""}`, type: "button", title: "Selezione Ellittica", onclick: () => selectTool("ellipse") }, "⭕ Ellisse"),
      el("button", { class: `pxc-btn${tool === "eraser" ? " active" : ""}`, type: "button", title: "Cancella parte della selezione", onclick: () => selectTool("eraser") }, "🧽 Gomma"),
      el("button", {
        class: "pxc-btn confirm-sel",
        type: "button",
        style: { marginLeft: "auto" },
        onclick: () => {
          if (tool === "poly" && polyPts.length >= 3) commitPolygon(selOp);
          setStageMaskOpen(false);
        },
      }, "✔ Usa in PxC"),
    ];
    stageToolbar.replaceChildren(...toolRow);

    // Row 2: Boolean Mode + Contextual Tool Params + Feather + Refine Actions
    const subItems = [
      el("button", { class: `pxc-btn${selOp === "new" ? " active" : ""}`, type: "button", title: "Sostituisci selezione precedente", onclick: () => { selOp = "new"; renderStageToolbar(); } }, "🆕 Nuova"),
      el("button", { class: `pxc-btn${selOp === "add" ? " active" : ""}`, type: "button", title: "Aggiungi alla selezione esistente (Shift)", onclick: () => { selOp = "add"; renderStageToolbar(); } }, "➕ Aggiungi"),
      el("button", { class: `pxc-btn${selOp === "sub" ? " active" : ""}`, type: "button", title: "Sottrai dalla selezione esistente (Alt / Tasto destro)", onclick: () => { selOp = "sub"; renderStageToolbar(); } }, "➖ Sottrai"),
      el("span", { class: "pxc-stage-sep" }),
    ];

    if (tool === "draw" || tool === "eraser") {
      const sizeLabel = el("span", { class: "pxc-stage-brush-size" }, `${brushSize}px`);
      subItems.push(
        el("span", { class: "pxc-label", style: { fontSize: "11.5px" } }, "Punta:"),
        el("input", {
          type: "range",
          min: "8",
          max: "180",
          value: String(brushSize),
          title: "Dimensione punta (o rotella / [ ])",
          oninput: (e) => {
            brushSize = Number(e.target.value);
            sizeLabel.textContent = `${brushSize}px`;
            renderStageOverlay();
          },
        }),
        sizeLabel
      );
    } else if (tool === "wand") {
      const tolLabel = el("span", { class: "pxc-stage-brush-size" }, `${wandTolerance}`);
      const contChk = el("input", {
        type: "checkbox",
        checked: wandContiguous,
        onchange: (e) => { wandContiguous = e.target.checked; },
      });
      subItems.push(
        el("span", { class: "pxc-label", style: { fontSize: "11.5px" } }, "Tolleranza:"),
        el("input", {
          type: "range",
          min: "5",
          max: "95",
          value: String(wandTolerance),
          title: "Tolleranza colore Bacchetta Magica",
          oninput: (e) => {
            wandTolerance = Number(e.target.value);
            tolLabel.textContent = `${wandTolerance}`;
          },
        }),
        tolLabel,
        el("label", { class: "pxc-stage-check", title: "Seleziona solo pixel collegati" }, contChk, "Contiguo")
      );
    }

    const featherLabel = el("span", { class: "pxc-stage-brush-size" }, `${featherPxSetting}px`);
    subItems.push(
      el("span", { class: "pxc-stage-sep" }),
      el("span", { class: "pxc-label", style: { fontSize: "11.5px" } }, "Bordo:"),
      el("input", {
        type: "range",
        min: "0",
        max: "16",
        value: String(featherPxSetting),
        title: "Sfumatura interna del bordo (0 = taglio netto, mai fuori dalla selezione)",
        oninput: (e) => {
          featherPxSetting = Number(e.target.value);
          featherLabel.textContent = `${featherPxSetting}px`;
        },
      }),
      featherLabel,
      el("span", { class: "pxc-stage-sep" }),
      el("button", { class: "pxc-btn", type: "button", title: "Annulla passo selezione (Ctrl+Z)", disabled: maskUndoStack.length === 0, onclick: () => undoMask() }, "↩"),
      el("button", { class: "pxc-btn", type: "button", title: "Ripristina passo selezione (Ctrl+Y)", disabled: maskRedoStack.length === 0, onclick: () => redoMask() }, "↪"),
      el("button", { class: "pxc-btn", type: "button", title: "Espandi selezione di 6px", disabled: !maskHasPaint, onclick: () => morphMask(6) }, "+6px"),
      el("button", { class: "pxc-btn", type: "button", title: "Riduci selezione di 6px", disabled: !maskHasPaint, onclick: () => morphMask(-6) }, "-6px"),
      el("button", { class: "pxc-btn", type: "button", title: "Inverti selezione", onclick: () => invertMask() }, "⇄ Inverti"),
      ...(lastUsedMaskDataUrl
        ? [el("button", { class: "pxc-btn", type: "button", title: "Ripristina l'ultima selezione usata con PxC", onclick: () => void applyMaskFromDataUrl(lastUsedMaskDataUrl) }, "↺ Ultima")]
        : []),
      el("button", { class: "pxc-btn", type: "button", title: "Pulisci selezione", disabled: !maskHasPaint && polyPts.length === 0, onclick: () => clearMask() }, "🗑️ Pulisci")
    );
    stageSubbar.replaceChildren(...subItems);

    if (tool === "wand") {
      stageHintLeft.textContent = "🪄 Clicca su un'area per selezionare colori simili · Shift=Aggiungi · Alt=Sottrai · Ctrl+Z=Annulla";
    } else if (tool === "poly") {
      stageHintLeft.textContent = "📐 Clicca i vertici del poligono · Doppio clic, Invio o clic sul primo punto per chiudere · Backspace=annulla vertice";
    } else {
      stageHintLeft.textContent = "✏️ Trascina per selezionare · Shift=Aggiungi · Alt o Tasto destro=Sottrai · Rotella o [ ]=Punta · Ctrl+Z=Annulla";
    }
  }

  function renderStageOverlay(previewShape = null) {
    if (!sourceImg || !maskOverlayOpen) return;
    const ctx = stagePaintCanvas.getContext("2d");
    const dw = stagePaintCanvas.width;
    const dh = stagePaintCanvas.height;
    ctx.clearRect(0, 0, dw, dh);

    // Translucent selection tint
    ctx.save();
    ctx.drawImage(maskCanvas, 0, 0, dw, dh);
    ctx.globalCompositeOperation = "source-in";
    ctx.fillStyle = "rgba(255, 56, 86, 0.36)";
    ctx.fillRect(0, 0, dw, dh);
    ctx.restore();

    // Animated marching-ants border around the drawn selection
    if (cachedEdgePts.length > 0) {
      ctx.save();
      for (let i = 0; i < cachedEdgePts.length; i += 2) {
        const x = cachedEdgePts[i];
        const y = cachedEdgePts[i + 1];
        const light = (((x + y + antPhase) >> 2) & 1) === 0;
        ctx.fillStyle = light ? "#ffffff" : "#0f172a";
        ctx.fillRect(x, y, 1.5, 1.5);
      }
      ctx.restore();
    }

    if (previewShape) {
      ctx.save();
      ctx.strokeStyle = "#ffffff";
      ctx.fillStyle = activeEraseStroke ? "rgba(251, 191, 36, 0.22)" : "rgba(255, 56, 86, 0.25)";
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      if (previewShape.kind === "rect") {
        ctx.fillRect(previewShape.x, previewShape.y, previewShape.w, previewShape.h);
        ctx.strokeRect(previewShape.x, previewShape.y, previewShape.w, previewShape.h);
      } else if (previewShape.kind === "ellipse") {
        ctx.beginPath();
        ctx.ellipse(
          previewShape.x + previewShape.w / 2,
          previewShape.y + previewShape.h / 2,
          Math.abs(previewShape.w) / 2,
          Math.abs(previewShape.h) / 2,
          0, 0, Math.PI * 2
        );
        ctx.fill();
        ctx.stroke();
      } else if (previewShape.kind === "lasso" && previewShape.pts.length > 1) {
        ctx.beginPath();
        ctx.moveTo(previewShape.pts[0].ox, previewShape.pts[0].oy);
        for (let i = 1; i < previewShape.pts.length; i++) ctx.lineTo(previewShape.pts[i].ox, previewShape.pts[i].oy);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    // Live Polygonal Lasso vertices & rubber-band segment
    if (tool === "poly" && polyPts.length > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(polyPts[0].ox, polyPts[0].oy);
      for (let i = 1; i < polyPts.length; i++) ctx.lineTo(polyPts[i].ox, polyPts[i].oy);
      if (hoverPt) ctx.lineTo(hoverPt.ox, hoverPt.oy);
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      for (let i = 0; i < polyPts.length; i++) {
        ctx.beginPath();
        ctx.arc(polyPts[i].ox, polyPts[i].oy, i === 0 ? 5.5 : 3.5, 0, Math.PI * 2);
        ctx.fillStyle = i === 0 ? "#4ade80" : "#ffffff";
        ctx.fill();
        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.restore();
    }

    // Live circular brush cursor preview for Draw Selection / Eraser
    if (hoverPt && (tool === "draw" || tool === "eraser")) {
      const r = Math.max(3, brushSize / 2);
      ctx.save();
      ctx.beginPath();
      ctx.arc(hoverPt.ox, hoverPt.oy, r, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(0, 0, 0, 0.85)";
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(hoverPt.ox, hoverPt.oy, r, 0, Math.PI * 2);
      ctx.strokeStyle = (tool === "eraser" || selOp === "sub") ? "#fbbf24" : "#ffffff";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }
  }

  function setStageMaskOpen(open) {
    if (open && !sourceImg) {
      showError("Apri prima un'immagine in PhotoCraft (File → Open, trascinala o usa 📚 Libreria).");
      return;
    }
    maskOverlayOpen = open;
    stageMaskModal.style.display = open ? "flex" : "none";
    if (antTimer) { clearInterval(antTimer); antTimer = null; }
    if (open && sourceImg) {
      const areaW = Math.max(320, stage.clientWidth - 48);
      const areaH = Math.max(240, stage.clientHeight - 165);
      const sc = Math.min(1, areaW / sourceImg.naturalWidth, areaH / sourceImg.naturalHeight);
      const dw = Math.max(1, Math.round(sourceImg.naturalWidth * sc));
      const dh = Math.max(1, Math.round(sourceImg.naturalHeight * sc));
      stageImgCanvas.width = dw;
      stageImgCanvas.height = dh;
      stagePaintCanvas.width = dw;
      stagePaintCanvas.height = dh;
      const ictx = stageImgCanvas.getContext("2d");
      ictx.clearRect(0, 0, dw, dh);
      ictx.drawImage(sourceImg, 0, 0, dw, dh);
      rebuildEdgeCache();
      renderStageToolbar();
      renderStageOverlay();
      antTimer = setInterval(() => {
        if (!maskOverlayOpen || cachedEdgePts.length === 0) return;
        antPhase = (antPhase + 1) & 15;
        if (!drawing) renderStageOverlay();
      }, 180);
    } else {
      polyPts = [];
      hoverPt = null;
    }
    renderMaskActionRow();
  }

  function mapStageCoords(ev) {
    const rect = stagePaintCanvas.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (ev.clientX - rect.left) / Math.max(1, rect.width)));
    const ny = Math.max(0, Math.min(1, (ev.clientY - rect.top) / Math.max(1, rect.height)));
    return {
      mx: nx * maskCanvas.width,
      my: ny * maskCanvas.height,
      ox: nx * stagePaintCanvas.width,
      oy: ny * stagePaintCanvas.height,
    };
  }

  function paintStroke(p0, p1, forceErase = false) {
    const mctx = maskCanvas.getContext("2d");
    const scale = maskCanvas.width / Math.max(1, stagePaintCanvas.getBoundingClientRect().width);
    const radius = Math.max(4, brushSize * scale);
    mctx.save();
    mctx.lineCap = "round";
    mctx.lineJoin = "round";
    mctx.lineWidth = radius;
    if (tool === "eraser" || forceErase) {
      mctx.globalCompositeOperation = "destination-out";
      mctx.strokeStyle = "rgba(0,0,0,1)";
    } else {
      mctx.globalCompositeOperation = "source-over";
      mctx.strokeStyle = "rgba(255,255,255,1)";
      maskHasPaint = true;
    }
    mctx.beginPath();
    mctx.moveTo(p0.mx, p0.my);
    mctx.lineTo(p1.mx, p1.my);
    mctx.stroke();
    mctx.restore();
    renderStageOverlay();
  }

  stagePaintCanvas.addEventListener("contextmenu", (ev) => {
    if (maskOverlayOpen) ev.preventDefault();
  });

  stagePaintCanvas.addEventListener("wheel", (ev) => {
    if (!maskOverlayOpen || (tool !== "draw" && tool !== "eraser")) return;
    ev.preventDefault();
    const delta = ev.deltaY < 0 ? 6 : -6;
    brushSize = Math.max(8, Math.min(180, brushSize + delta));
    renderStageToolbar();
    renderStageOverlay();
  }, { passive: false });

  stagePaintCanvas.addEventListener("pointerleave", () => {
    hoverPt = null;
    if (maskOverlayOpen && !drawing) renderStageOverlay();
  });

  stagePaintCanvas.addEventListener("dblclick", (ev) => {
    if (!sourceImg || !maskOverlayOpen || tool !== "poly") return;
    ev.preventDefault();
    if (polyPts.length >= 3) commitPolygon(resolveEffectiveOp(ev));
  });

  stagePaintCanvas.addEventListener("pointerdown", (ev) => {
    if (!sourceImg || !maskOverlayOpen) return;
    ev.preventDefault();
    const pt = mapStageCoords(ev);
    hoverPt = pt;
    const effOp = resolveEffectiveOp(ev);

    if (tool === "wand") {
      applyMagicWand(pt.mx, pt.my, effOp);
      return;
    }
    if (tool === "poly") {
      if (polyPts.length >= 3) {
        const dx = pt.ox - polyPts[0].ox;
        const dy = pt.oy - polyPts[0].oy;
        if (dx * dx + dy * dy <= 144) {
          commitPolygon(effOp);
          return;
        }
      }
      polyPts.push(pt);
      renderStageToolbar();
      renderStageOverlay();
      return;
    }

    stagePaintCanvas.setPointerCapture(ev.pointerId);
    drawing = true;
    activeEraseStroke = effOp === "sub";
    lastPt = pt;
    pushMaskUndo();
    if (effOp === "new" && (tool === "draw")) {
      maskCanvas.getContext("2d").clearRect(0, 0, maskCanvas.width, maskCanvas.height);
    }
    if (tool === "rect" || tool === "ellipse") {
      rectStart = { ...pt, effOp };
    } else if (tool === "lasso") {
      lassoPts = [pt];
      rectStart = { effOp };
    } else {
      paintStroke(pt, { ...pt, mx: pt.mx + 0.1, my: pt.my + 0.1 }, activeEraseStroke);
    }
  });

  stagePaintCanvas.addEventListener("pointermove", (ev) => {
    if (!sourceImg || !maskOverlayOpen) return;
    const pt = mapStageCoords(ev);
    hoverPt = pt;
    if (!drawing) {
      if (tool === "draw" || tool === "eraser" || (tool === "poly" && polyPts.length > 0)) {
        renderStageOverlay();
      }
      return;
    }
    if ((tool === "rect" || tool === "ellipse") && rectStart) {
      renderStageOverlay({
        kind: tool,
        x: Math.min(rectStart.ox, pt.ox),
        y: Math.min(rectStart.oy, pt.oy),
        w: Math.abs(pt.ox - rectStart.ox),
        h: Math.abs(pt.oy - rectStart.oy),
      });
    } else if (tool === "lasso") {
      lassoPts.push(pt);
      renderStageOverlay({ kind: "lasso", pts: lassoPts });
    } else if (lastPt) {
      paintStroke(lastPt, pt, activeEraseStroke);
      lastPt = pt;
    }
  });

  function finishStroke(ev) {
    if (!drawing) return;
    drawing = false;
    const pt = mapStageCoords(ev);
    const mctx = maskCanvas.getContext("2d");
    const effOp = rectStart?.effOp || (activeEraseStroke ? "sub" : "add");
    if (tool === "rect" && rectStart) {
      if (effOp === "new") mctx.clearRect(0, 0, maskCanvas.width, maskCanvas.height);
      mctx.save();
      mctx.globalCompositeOperation = effOp === "sub" ? "destination-out" : "source-over";
      mctx.fillStyle = "rgba(255,255,255,1)";
      mctx.fillRect(
        Math.min(rectStart.mx, pt.mx),
        Math.min(rectStart.my, pt.my),
        Math.abs(pt.mx - rectStart.mx),
        Math.abs(pt.my - rectStart.my)
      );
      mctx.restore();
      rectStart = null;
    } else if (tool === "ellipse" && rectStart) {
      if (effOp === "new") mctx.clearRect(0, 0, maskCanvas.width, maskCanvas.height);
      mctx.save();
      mctx.globalCompositeOperation = effOp === "sub" ? "destination-out" : "source-over";
      mctx.fillStyle = "rgba(255,255,255,1)";
      const rx = Math.abs(pt.mx - rectStart.mx) / 2;
      const ry = Math.abs(pt.my - rectStart.my) / 2;
      const cx = (rectStart.mx + pt.mx) / 2;
      const cy = (rectStart.my + pt.my) / 2;
      mctx.beginPath();
      mctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
      mctx.fill();
      mctx.restore();
      rectStart = null;
    } else if (tool === "lasso" && lassoPts.length >= 3) {
      if (effOp === "new") mctx.clearRect(0, 0, maskCanvas.width, maskCanvas.height);
      mctx.save();
      mctx.globalCompositeOperation = effOp === "sub" ? "destination-out" : "source-over";
      mctx.fillStyle = "rgba(255,255,255,1)";
      mctx.beginPath();
      mctx.moveTo(lassoPts[0].mx, lassoPts[0].my);
      for (let i = 1; i < lassoPts.length; i++) mctx.lineTo(lassoPts[i].mx, lassoPts[i].my);
      mctx.closePath();
      mctx.fill();
      mctx.restore();
      lassoPts = [];
      rectStart = null;
    }
    activeEraseStroke = false;
    lassoPts = [];
    rectStart = null;
    lastPt = null;
    syncMaskHasPaint();
    rebuildEdgeCache();
    renderStageToolbar();
    renderStageOverlay();
    renderMaskActionRow();
  }

  stagePaintCanvas.addEventListener("pointerup", finishStroke);
  stagePaintCanvas.addEventListener("pointercancel", finishStroke);

  function clearMask() {
    if (maskHasPaint) pushMaskUndo();
    maskCanvas.getContext("2d").clearRect(0, 0, maskCanvas.width, maskCanvas.height);
    maskHasPaint = false;
    polyPts = [];
    cachedEdgePts = [];
    renderStageToolbar();
    renderStageOverlay();
    renderMaskActionRow();
  }

  function renderMaskActionRow() {
    const bbox = maskHasPaint ? getMaskBounds() : null;
    if (!bbox) maskHasPaint = false;
    updateStageDrawDock(bbox);

    const show = mode === "inpaint" || mode === "remove" || mode === "edit";
    maskActionRow.style.display = show ? "flex" : "none";
    if (!show) return;
    const rowItems = [
      el("button", {
        class: `pxc-btn${maskOverlayOpen || bbox ? " active" : ""}`,
        type: "button",
        style: { flex: "1" },
        onclick: () => setStageMaskOpen(!maskOverlayOpen),
      }, maskOverlayOpen
        ? "✔ Conferma selezione"
        : bbox
          ? `🎯 Selezione PxC attiva (${bbox.w}×${bbox.h} px)`
          : "✏️ Draw Selection (PxC)"),
    ];
    if (bbox) {
      rowItems.push(
        el("button", { class: "pxc-btn", type: "button", title: "Rimuovi selezione (torna a tutta la foto)", onclick: () => clearMask() }, "🗑️")
      );
    } else if (lastUsedMaskDataUrl && sourceImg) {
      rowItems.push(
        el("button", { class: "pxc-btn", type: "button", title: "Ripristina l'ultima selezione usata", onclick: () => void applyMaskFromDataUrl(lastUsedMaskDataUrl) }, "↺")
      );
    }
    maskActionRow.replaceChildren(...rowItems);
    renderModelOptions();
  }

  async function stepEditHistory(delta) {
    const targetIdx = editHistoryIdx + delta;
    if (targetIdx < 0 || targetIdx >= editHistory.length) return;
    const prevEntry = editHistory[editHistoryIdx];
    const target = editHistory[targetIdx];
    try {
      const img = await loadImage(target.dataUrl);
      editHistoryIdx = targetIdx;
      sourceImg = img;
      sourceName = target.name;
      sourceRgbaCache = null;
      maskCanvas.width = img.naturalWidth;
      maskCanvas.height = img.naturalHeight;
      maskCanvas.getContext("2d").clearRect(0, 0, maskCanvas.width, maskCanvas.height);
      maskHasPaint = false;
      maskUndoStack = [];
      maskRedoStack = [];
      cachedEdgePts = [];

      // When undoing a PxC step, restore the exact selection used on that step so the user can tweak prompt & retry!
      if (delta < 0 && prevEntry?.maskDataUrl) {
        await applyMaskFromDataUrl(prevEntry.maskDataUrl);
      }

      if (maskOverlayOpen) setStageMaskOpen(true);
      updateDocBar();
      renderMaskActionRow();
      showToast(delta < 0 ? `↩ Ripristinata versione v${editHistoryIdx + 1}/${editHistory.length}` : `↪ Ripristinata versione v${editHistoryIdx + 1}/${editHistory.length}`);

      if (autoSend && typeof window.__woxPhotoCraftImport === "function") {
        void window.__woxPhotoCraftImport({ url: target.dataUrl, name: target.name, mime: "image/png", skipPxcSync: true });
      }
    } catch (err) {
      showError(String(err?.message || err));
    }
  }

  async function setSourceFromUrl(url, name = "immagine.png", opts = {}) {
    try {
      const img = await loadImage(url);
      // Do not overwrite the full active document when user presses Ctrl+C on a small selection inside PhotoCraft
      if (
        opts?.fromClipboard &&
        sourceImg &&
        (img.naturalWidth < sourceImg.naturalWidth || img.naturalHeight < sourceImg.naturalHeight)
      ) {
        return;
      }
      const sameDims =
        Boolean(sourceImg) &&
        sourceImg.naturalWidth === img.naturalWidth &&
        sourceImg.naturalHeight === img.naturalHeight;
      sourceImg = img;
      sourceName = name || "immagine.png";
      sourceRgbaCache = null;

      // Record in editHistory
      const snapDataUrl = opts?.dataUrl || imageToDataUrl(img);
      if (opts?.fromPxcResult) {
        if (editHistoryIdx < editHistory.length - 1) {
          editHistory = editHistory.slice(0, editHistoryIdx + 1);
        }
        editHistory.push({
          dataUrl: snapDataUrl,
          name: sourceName,
          maskDataUrl: opts.usedMaskDataUrl || null,
        });
        if (editHistory.length > 20) editHistory.shift();
        editHistoryIdx = editHistory.length - 1;
      } else if (opts?.fromClipboard && editHistory.length > 0) {
        if (editHistoryIdx < editHistory.length - 1) {
          editHistory = editHistory.slice(0, editHistoryIdx + 1);
        }
        editHistory.push({ dataUrl: snapDataUrl, name: sourceName, maskDataUrl: null });
        if (editHistory.length > 20) editHistory.shift();
        editHistoryIdx = editHistory.length - 1;
      } else {
        editHistory = [{ dataUrl: snapDataUrl, name: sourceName, maskDataUrl: null }];
        editHistoryIdx = 0;
        lastUsedMaskDataUrl = null;
      }

      if (!opts?.fromClipboard || !sameDims) {
        maskCanvas.width = img.naturalWidth;
        maskCanvas.height = img.naturalHeight;
        maskHasPaint = false;
        maskUndoStack = [];
        maskRedoStack = [];
        cachedEdgePts = [];
        polyPts = [];
        maskCanvas.getContext("2d").clearRect(0, 0, maskCanvas.width, maskCanvas.height);
        if (maskOverlayOpen) setStageMaskOpen(false);
      }
      updateDocBar();
      renderMaskActionRow();
      showError("");
    } catch (err) {
      showError(String(err?.message || err));
    }
  }

  window.__woxPxcSetSource = (url, name, opts) => {
    void setSourceFromUrl(url, name, opts);
  };
  if (window.__woxPendingPxcSource?.url) {
    const pending = window.__woxPendingPxcSource;
    window.__woxPendingPxcSource = null;
    void setSourceFromUrl(pending.url, pending.name, pending);
  }

  async function syncFromClipboard() {
    showError("");
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imgType = item.types.find((t) => t.startsWith("image/"));
        if (imgType) {
          const blob = await item.getType(imgType);
          await setSourceFromUrl(URL.createObjectURL(blob), "canvas_photocraft.png");
          return;
        }
      }
      showError("Per aggiornare dopo modifiche ai livelli in PhotoCraft: premi Ctrl+Shift+C (Copy Merged) in PhotoCraft e poi clicca ↻.");
    } catch {
      showError("Premi Ctrl+Shift+C (Copy Merged) in PhotoCraft: l'immagine attiva si sincronizza automaticamente.");
    }
  }

  // ---- MASK GEOMETRY & COMPOSITING ----
  function getMaskBounds() {
    if (!maskHasPaint) return null;
    const w = maskCanvas.width;
    const h = maskCanvas.height;
    const data = maskCanvas.getContext("2d").getImageData(0, 0, w, h).data;
    let minX = w, minY = h, maxX = -1, maxY = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (data[(y * w + x) * 4 + 3] > 20) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < minX) return null;
    return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
  }

  function computeCropBox(bbox, imgW, imgH, contextFrac = 0.45) {
    const pad = Math.round(Math.max(bbox.w, bbox.h) * contextFrac + 48);
    let x0 = Math.max(0, bbox.x - pad);
    let y0 = Math.max(0, bbox.y - pad);
    let x1 = Math.min(imgW, bbox.x + bbox.w + pad);
    let y1 = Math.min(imgH, bbox.y + bbox.h + pad);
    const minSide = Math.min(Math.min(imgW, imgH), 384);
    if (x1 - x0 < minSide) {
      const cx = (x0 + x1) / 2;
      x0 = Math.max(0, Math.round(cx - minSide / 2));
      x1 = Math.min(imgW, x0 + minSide);
    }
    if (y1 - y0 < minSide) {
      const cy = (y0 + y1) / 2;
      y0 = Math.max(0, Math.round(cy - minSide / 2));
      y1 = Math.min(imgH, y0 + minSide);
    }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  function buildQwenOutlinedCrop(cropBox, { outlineHalfWidth = 4 } = {}) {
    const maxDim = 1024;
    const sc = Math.min(1, maxDim / Math.max(cropBox.w, cropBox.h));
    const tw = roundTo(cropBox.w * sc, 32);
    const th = roundTo(cropBox.h * sc, 32);

    const out = document.createElement("canvas");
    out.width = tw;
    out.height = th;
    const ctx = out.getContext("2d");
    ctx.drawImage(sourceImg, cropBox.x, cropBox.y, cropBox.w, cropBox.h, 0, 0, tw, th);

    const mc = document.createElement("canvas");
    mc.width = tw;
    mc.height = th;
    const mctx = mc.getContext("2d");
    mctx.drawImage(maskCanvas, cropBox.x, cropBox.y, cropBox.w, cropBox.h, 0, 0, tw, th);
    const md = mctx.getImageData(0, 0, tw, th).data;
    const imgData = ctx.getImageData(0, 0, tw, th);
    const od = imgData.data;

    // Build a crisp pure-red (255,0,0) ring straddling the selection boundary (matching official PxC mark_outline)
    const bin = new Uint8Array(tw * th);
    for (let i = 0; i < tw * th; i++) bin[i] = md[i * 4 + 3] > 20 ? 1 : 0;

    const r = Math.max(2, Math.min(6, outlineHalfWidth));
    for (let y = 0; y < th; y++) {
      const y0 = Math.max(0, y - r);
      const y1 = Math.min(th - 1, y + r);
      for (let x = 0; x < tw; x++) {
        const cur = bin[y * tw + x];
        let isEdge = false;
        const x0 = Math.max(0, x - r);
        const x1 = Math.min(tw - 1, x + r);
        for (let yy = y0; yy <= y1 && !isEdge; yy += 2) {
          const row = yy * tw;
          for (let xx = x0; xx <= x1; xx += 2) {
            if (bin[row + xx] !== cur) { isEdge = true; break; }
          }
        }
        if (isEdge) {
          const idx = (y * tw + x) * 4;
          od[idx] = 255;
          od[idx + 1] = 0;
          od[idx + 2] = 0;
          od[idx + 3] = 255;
        }
      }
    }
    ctx.putImageData(imgData, 0, 0);
    return { imageDataUrl: out.toDataURL("image/png"), width: tw, height: th };
  }

  function buildKreaInpaintCrop(cropBox, { isRemove = false } = {}) {
    const maxDim = 1024;
    const sc = Math.min(1, maxDim / Math.max(cropBox.w, cropBox.h));
    const tw = roundTo(cropBox.w * sc, 16);
    const th = roundTo(cropBox.h * sc, 16);

    const imgC = document.createElement("canvas");
    imgC.width = tw;
    imgC.height = th;
    const ictx = imgC.getContext("2d");
    ictx.drawImage(sourceImg, cropBox.x, cropBox.y, cropBox.w, cropBox.h, 0, 0, tw, th);

    const maskC = document.createElement("canvas");
    maskC.width = tw;
    maskC.height = th;
    const mctx = maskC.getContext("2d");
    mctx.fillStyle = "#000000";
    mctx.fillRect(0, 0, tw, th);
    mctx.filter = "blur(6px)";
    mctx.drawImage(maskCanvas, cropBox.x, cropBox.y, cropBox.w, cropBox.h, 0, 0, tw, th);
    mctx.filter = "none";

    // For Remove with Krea 2 DifferentialDiffusion, neutralize pixels inside the mask with a heavily blurred
    // surrounding average so the original object's silhouette doesn't ghost back through soft mask edges.
    if (isRemove) {
      const blurBg = document.createElement("canvas");
      blurBg.width = tw;
      blurBg.height = th;
      const bctx = blurBg.getContext("2d");
      bctx.filter = "blur(24px)";
      bctx.drawImage(imgC, 0, 0);
      bctx.filter = "none";

      const patch = document.createElement("canvas");
      patch.width = tw;
      patch.height = th;
      const pctx = patch.getContext("2d");
      pctx.drawImage(blurBg, 0, 0);
      pctx.globalCompositeOperation = "destination-in";
      pctx.drawImage(maskCanvas, cropBox.x, cropBox.y, cropBox.w, cropBox.h, 0, 0, tw, th);
      ictx.drawImage(patch, 0, 0);
    }

    return {
      imageDataUrl: imgC.toDataURL("image/png"),
      maskDataUrl: maskC.toDataURL("image/png"),
      width: tw,
      height: th,
    };
  }

  async function compositeCroppedResult(outputUrl, cropBox, bbox) {
    const genImg = await loadImage(outputUrl);
    const fullW = sourceImg.naturalWidth;
    const fullH = sourceImg.naturalHeight;

    const finalC = document.createElement("canvas");
    finalC.width = fullW;
    finalC.height = fullH;
    const fctx = finalC.getContext("2d");
    fctx.drawImage(sourceImg, 0, 0);

    const patch = document.createElement("canvas");
    patch.width = cropBox.w;
    patch.height = cropBox.h;
    const pctx = patch.getContext("2d");
    pctx.drawImage(genImg, 0, 0, cropBox.w, cropBox.h);

    // Strict inner-only feathering:
    // 0% alpha strictly outside the user's selection (100% original pixels preserved bit-for-bit),
    // with a smooth interior ramp from boundary -> core so edges blend seamlessly with zero outward bleed.
    const rawMask = document.createElement("canvas");
    rawMask.width = cropBox.w;
    rawMask.height = cropBox.h;
    const rctx = rawMask.getContext("2d");
    rctx.drawImage(maskCanvas, cropBox.x, cropBox.y, cropBox.w, cropBox.h, 0, 0, cropBox.w, cropBox.h);
    const rawData = rctx.getImageData(0, 0, cropBox.w, cropBox.h).data;

    const featherPx = Math.max(0, Math.min(16, Math.round(featherPxSetting)));
    const alphaMask = document.createElement("canvas");
    alphaMask.width = cropBox.w;
    alphaMask.height = cropBox.h;
    const actx = alphaMask.getContext("2d");

    if (featherPx === 0) {
      // Hard pixel-exact boundary: 0 outside, 255 inside
      const exactImg = actx.createImageData(cropBox.w, cropBox.h);
      const ed = exactImg.data;
      for (let i = 0; i < ed.length; i += 4) {
        if (rawData[i + 3] > 20) {
          ed[i] = 255; ed[i + 1] = 255; ed[i + 2] = 255; ed[i + 3] = 255;
        }
      }
      actx.putImageData(exactImg, 0, 0);
    } else {
      const clampedFeather = Math.max(1, Math.min(featherPx, Math.max(1, Math.floor(Math.min(bbox.w, bbox.h) * 0.25))));
      actx.filter = `blur(${clampedFeather}px)`;
      actx.drawImage(rawMask, 0, 0);
      actx.filter = "none";

      const blurImg = actx.getImageData(0, 0, cropBox.w, cropBox.h);
      const bd = blurImg.data;
      let maxInsideBlur = 128;
      for (let i = 3; i < rawData.length; i += 4) {
        if (rawData[i] > 20 && bd[i] > maxInsideBlur) maxInsideBlur = bd[i];
      }
      const denom = Math.max(16, maxInsideBlur - 127);
      for (let i = 0; i < bd.length; i += 4) {
        if (rawData[i + 3] <= 20) {
          // Strictly outside selection -> NEVER alter pixel
          bd[i] = 0; bd[i + 1] = 0; bd[i + 2] = 0; bd[i + 3] = 0;
        } else {
          const inner = Math.max(0, Math.min(1, (bd[i + 3] - 127) / denom));
          const a = Math.round(inner * 255);
          bd[i] = 255; bd[i + 1] = 255; bd[i + 2] = 255; bd[i + 3] = a;
        }
      }
      actx.putImageData(blurImg, 0, 0);
    }

    pctx.globalCompositeOperation = "destination-in";
    pctx.drawImage(alphaMask, 0, 0);

    fctx.drawImage(patch, cropBox.x, cropBox.y);
    return finalC.toDataURL("image/png");
  }

  function buildExpandedInput() {
    const w = sourceImg.naturalWidth;
    const h = sourceImg.naturalHeight;
    const t = Math.max(0, expandPad.top);
    const r = Math.max(0, expandPad.right);
    const b = Math.max(0, expandPad.bottom);
    const l = Math.max(0, expandPad.left);
    const fullW = w + l + r;
    const fullH = h + t + b;
    const maxDim = 1280;
    const sc = Math.min(1, maxDim / Math.max(fullW, fullH));
    const tw = roundTo(fullW * sc, 32);
    const th = roundTo(fullH * sc, 32);

    const c = document.createElement("canvas");
    c.width = tw;
    c.height = th;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, tw, th);
    ctx.drawImage(sourceImg, (l / fullW) * tw, (t / fullH) * th, (w / fullW) * tw, (h / fullH) * th);
    return { imageDataUrl: c.toDataURL("image/png"), width: tw, height: th };
  }

  function buildScaledSource(maxDim = 1280) {
    const w = sourceImg.naturalWidth;
    const h = sourceImg.naturalHeight;
    const sc = Math.min(1, maxDim / Math.max(w, h));
    const tw = roundTo(w * sc, 32);
    const th = roundTo(h * sc, 32);
    const c = document.createElement("canvas");
    c.width = tw;
    c.height = th;
    c.getContext("2d").drawImage(sourceImg, 0, 0, tw, th);
    return { imageDataUrl: c.toDataURL("image/png"), width: tw, height: th };
  }

  // ---- UI RENDERERS ----
  function renderModeBar() {
    modeBar.replaceChildren(
      ...MODES.map((m) => el("button", {
        class: `pxc-mode-btn${mode === m.id ? " active" : ""}`,
        type: "button",
        onclick: () => {
          mode = m.id;
          if (mode !== "inpaint" && mode !== "remove" && mode !== "edit" && maskOverlayOpen) setStageMaskOpen(false);
          renderAllControls();
        },
      }, m.label))
    );
  }

  function renderModelOptions() {
    const opts = [];
    const qwenOk = aiStatus ? aiStatus.qwenReady : true;
    const kreaOk = aiStatus ? aiStatus.krea2Ready : true;
    if (qwenOk) {
      opts.push({ id: "qwen_turbo", label: "Qwen Image 2.1 · Turbo (8 step)" });
      opts.push({ id: "qwen_hq", label: "Qwen Image 2.1 · Alta Qualità (25 step)" });
    }
    if (kreaOk && (["txt2img", "inpaint"].includes(mode) || ((mode === "remove" || mode === "edit") && !qwenOk))) {
      opts.push({ id: "krea2", label: "Krea 2 Turbo (8 step)" });
    }
    if (!opts.length) opts.push({ id: "qwen_turbo", label: "Nessun modello pronto" });
    if (!opts.some((o) => o.id === modelChoice)) modelChoice = opts[0].id;
    modelSelect.replaceChildren(...opts.map((o) => el("option", { value: o.id, selected: o.id === modelChoice }, o.label)));
    modelSelect.disabled = mode === "remove_bg";
  }

  modelSelect.addEventListener("change", () => { modelChoice = modelSelect.value; });

  function renderExtraControls() {
    extraControls.replaceChildren();
    if (mode === "txt2img") {
      const sel = el("select", {
        class: "pxc-select",
        onchange: (e) => { t2iSizeIdx = Number(e.target.value); },
      }, ...T2I_SIZES.map((s, i) => el("option", { value: String(i), selected: i === t2iSizeIdx }, s.label)));
      extraControls.append(el("div", { class: "pxc-row" }, el("span", { class: "pxc-label", style: { flexShrink: "0" } }, "Formato:"), sel));
    } else if (mode === "outpaint") {
      const mk = (key, lbl) => el("label", {}, lbl, el("input", {
        class: "pxc-input",
        type: "number",
        min: "0",
        max: "1024",
        step: "32",
        value: String(expandPad[key]),
        oninput: (e) => { expandPad[key] = Math.max(0, Number(e.target.value) || 0); },
      }));
      extraControls.append(el("div", { class: "pxc-expand-grid" }, mk("top", "Su px"), mk("right", "Destra px"), mk("bottom", "Giù px"), mk("left", "Sinistra px")));
    } else if (mode === "upscale") {
      const pills = [
        { id: "1.5", label: "1.5× HD" },
        { id: "2.0", label: "2.0× Ultra HD" },
        { id: "refine", label: "1× Refine Dettagli" },
      ];
      extraControls.append(
        el("div", { class: "pxc-src-actions" },
          ...pills.map((p) => el("button", {
            class: `pxc-btn${upscaleChoice === p.id ? " active" : ""}`,
            type: "button",
            onclick: () => { upscaleChoice = p.id; renderExtraControls(); },
          }, p.label))
        )
      );
    }
  }

  function renderAllControls() {
    renderModeBar();
    renderModelOptions();
    const cur = MODES.find((m) => m.id === mode);
    hintBox.textContent = cur ? cur.hint : "";
    updateDocBar();
    renderMaskActionRow();
    promptInput.parentElement.style.display = mode === "remove_bg" ? "none" : "flex";
    if (mode === "inpaint") promptInput.placeholder = "Cosa vuoi inserire o modificare? (es. \"Metti un cappello da cowboy sulla testa\")";
    else if (mode === "remove") promptInput.placeholder = "Opzionale: cosa rimuovere (se hai selezionato la zona, puoi anche lasciare vuoto!)";
    else if (mode === "edit") promptInput.placeholder = "Descrivi la modifica sulla foto (es. \"luce calda cinematografica al tramonto\")";
    else if (mode === "outpaint") promptInput.placeholder = "Opzionale: descrivi cosa continuare nei bordi estesi...";
    else if (mode === "upscale") promptInput.placeholder = "Opzionale: istruzione per il miglioramento dettagli...";
    else promptInput.placeholder = "Descrivi l'immagine da generare...";

    genBtn.textContent = mode === "remove_bg" ? "✂️ Rimuovi Sfondo (BiRefNet)" : "✨ Genera con PxC AI";
    renderExtraControls();
  }

  // ---- RESULT ACTIONS ----
  resultCompareBtn.addEventListener("click", () => {
    if (!resultDataUrl || !beforeResultDataUrl) return;
    showingBefore = !showingBefore;
    if (showingBefore) {
      resultImgEl.src = beforeResultDataUrl;
      resultCompareBtn.textContent = "👁 Prima (clicca per Dopo)";
    } else {
      resultImgEl.src = resultDataUrl;
      resultCompareBtn.textContent = "👁 Prima/Dopo";
    }
  });

  resultUndoBtn.addEventListener("click", () => {
    void stepEditHistory(-1);
  });

  resultSaveLibBtn.addEventListener("click", async () => {
    if (!resultDataUrl) return;
    resultSaveLibBtn.disabled = true;
    const oldTxt = resultSaveLibBtn.textContent;
    resultSaveLibBtn.textContent = "💾 Salvataggio...";
    try {
      const resp = await fetch(resultDataUrl);
      const blob = await resp.blob();
      const fd = new FormData();
      fd.append("file", new File([blob], resultName, { type: "image/png" }), resultName);
      const up = await fetch("/api/history/upload", { method: "POST", body: fd });
      if (!up.ok) throw new Error(`HTTP ${up.status}`);
      showToast(`✔ Salvato nella Libreria WoxOS: ${resultName}`);
    } catch (err) {
      showError(`Errore salvataggio in Libreria: ${err?.message || err}`);
    } finally {
      resultSaveLibBtn.disabled = false;
      resultSaveLibBtn.textContent = oldTxt;
    }
  });

  resultSendBtn.addEventListener("click", async () => {
    if (!resultDataUrl) return;
    if (typeof window.__woxPhotoCraftImport === "function") {
      await window.__woxPhotoCraftImport({ url: resultDataUrl, name: resultName, mime: "image/png", skipPxcSync: true });
    }
  });

  // ---- EXECUTION ----
  async function runGeneration() {
    if (activeJobId) return;
    showError("");
    if (maskOverlayOpen) setStageMaskOpen(false);

    const model = modelChoice === "krea2" ? "krea2" : "qwen";
    const turbo = modelChoice !== "qwen_hq";
    const prompt = promptInput.value.trim();

    let payload = { mode, model, turbo, prompt };
    let cropMeta = null;

    if (mode === "txt2img") {
      if (!prompt) { showError("Scrivi un prompt per generare l'immagine."); return; }
      const sz = T2I_SIZES[t2iSizeIdx] || T2I_SIZES[0];
      payload.width = sz.w;
      payload.height = sz.h;
    } else {
      if (!sourceImg) {
        showError("Apri prima la foto che vuoi editare in PhotoCraft (File → Open o trascinala sul canvas).");
        return;
      }

      if (mode === "inpaint" || mode === "remove" || mode === "edit") {
        const bbox = getMaskBounds();
        if (bbox) {
          // ALWAYS restrict modification strictly to the active selection when a selection exists!
          const isRemove = mode === "remove";
          const cropBox = computeCropBox(bbox, sourceImg.naturalWidth, sourceImg.naturalHeight, isRemove ? 0.65 : 0.45);
          cropMeta = { cropBox, bbox };
          payload.mode = isRemove ? "remove" : "inpaint";
          if (model === "qwen") {
            const built = buildQwenOutlinedCrop(cropBox, { outlineHalfWidth: isRemove ? 4 : 3 });
            payload.imageDataUrl = built.imageDataUrl;
            payload.width = built.width;
            payload.height = built.height;
          } else {
            const built = buildKreaInpaintCrop(cropBox, { isRemove });
            payload.imageDataUrl = built.imageDataUrl;
            payload.maskDataUrl = built.maskDataUrl;
            payload.width = built.width;
            payload.height = built.height;
          }
        } else if (model === "qwen") {
          if (!prompt) {
            showError("Scrivi cosa modificare oppure usa il tool \"✏️ Draw Selection\".");
            return;
          }
          const src = buildScaledSource(1280);
          payload.mode = "edit";
          payload.imageDataUrl = src.imageDataUrl;
          payload.width = src.width;
          payload.height = src.height;
          if (mode === "remove") {
            payload.prompt = `<image1> Erase ${prompt} completely and paint the empty scenery behind it, continuing the surroundings naturally. Keep everything else unchanged.`;
          } else if (mode === "inpaint") {
            payload.prompt = `<image1> ${prompt}. Keep everything else, people, lighting, and background unchanged.`;
          } else {
            payload.prompt = prompt;
          }
        } else {
          showError("Krea 2 Turbo Fill/Remove richiede una selezione: usa il tool \"✏️ Draw Selection\" oppure seleziona Qwen Image 2.1.");
          return;
        }
      } else if (mode === "outpaint") {
        if (expandPad.top + expandPad.right + expandPad.bottom + expandPad.left <= 0) {
          showError("Imposta almeno un margine > 0 px da espandere.");
          return;
        }
        const exp = buildExpandedInput();
        payload.imageDataUrl = exp.imageDataUrl;
        payload.width = exp.width;
        payload.height = exp.height;
      } else if (mode === "upscale") {
        const src = buildScaledSource(1280);
        payload.imageDataUrl = src.imageDataUrl;
        payload.width = sourceImg.naturalWidth;
        payload.height = sourceImg.naturalHeight;
        if (upscaleChoice === "refine") payload.mode = "refine";
        else payload.scale = Number(upscaleChoice) || 1.5;
      } else {
        const src = buildScaledSource(mode === "remove_bg" ? 2048 : 1280);
        payload.imageDataUrl = src.imageDataUrl;
        payload.width = src.width;
        payload.height = src.height;
      }
    }

    genBtn.disabled = true;
    cancelBtn.style.display = "inline-flex";
    progBox.style.display = "flex";
    progFill.style.width = "5%";
    progPhaseEl.textContent = "Invio a ComfyUI...";
    progPctEl.textContent = "5%";
    headDot.className = "pxc-dot busy";
    toggleDot.className = "pxc-dot busy";

    try {
      const resp = await fetch("/api/photocraft/ai/run", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const job = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(job.error || `HTTP ${resp.status}`);
      activeJobId = job.id;

      while (activeJobId) {
        await new Promise((r) => setTimeout(r, 650));
        const jr = await fetch(`/api/photocraft/ai/jobs/${encodeURIComponent(activeJobId)}`);
        if (!jr.ok) throw new Error(`Errore lettura stato job (HTTP ${jr.status})`);
        const st = await jr.json();
        const pct = Math.max(5, Math.min(100, Math.round((st.progress || 0) * 100)));
        progFill.style.width = `${pct}%`;
        progPctEl.textContent = `${pct}%`;
        progPhaseEl.textContent = st.phase || "Elaborazione...";

        if (st.status === "done" && st.outputUrl) {
          const usedMaskDataUrl = cropMeta ? maskCanvas.toDataURL("image/png") : null;
          beforeResultDataUrl = sourceImg && mode !== "txt2img" ? imageToDataUrl(sourceImg) : null;

          let finalDataUrl = st.outputUrl;
          if (cropMeta) {
            progPhaseEl.textContent = "Fusione maschera interna...";
            finalDataUrl = await compositeCroppedResult(st.outputUrl, cropMeta.cropBox, cropMeta.bbox);
          } else {
            const img = await loadImage(st.outputUrl);
            const c = document.createElement("canvas");
            c.width = img.naturalWidth;
            c.height = img.naturalHeight;
            c.getContext("2d").drawImage(img, 0, 0);
            finalDataUrl = c.toDataURL("image/png");
          }

          if (usedMaskDataUrl) lastUsedMaskDataUrl = usedMaskDataUrl;

          resultDataUrl = finalDataUrl;
          resultName = `pxc_${mode}_${Date.now()}.png`;
          showingBefore = false;
          resultImgEl.src = resultDataUrl;
          resultDlLink.href = resultDataUrl;
          resultDlLink.download = resultName;
          resultCompareBtn.style.display = beforeResultDataUrl ? "inline-flex" : "none";
          resultCompareBtn.textContent = "👁 Prima/Dopo";
          resultBox.style.display = "flex";

          // CRITICAL: Automatically promote the newly generated image as the active sourceImg + history step!
          // That way the user can immediately draw a new selection and keep editing on top of the latest Fill/Edit!
          await setSourceFromUrl(resultDataUrl, resultName, {
            fromPxcResult: true,
            dataUrl: resultDataUrl,
            usedMaskDataUrl,
          });
          if (mode === "txt2img") {
            mode = "inpaint";
            renderAllControls();
          }
          showToast("✔ Modifica applicata! Ora puoi selezionare una nuova zona e continuare.");

          if (autoSend && typeof window.__woxPhotoCraftImport === "function") {
            void window.__woxPhotoCraftImport({ url: resultDataUrl, name: resultName, mime: "image/png", skipPxcSync: true });
          }
          break;
        } else if (st.status === "error") {
          throw new Error(st.error || "Errore durante la generazione.");
        } else if (st.status === "cancelled") {
          showError("Generazione annullata.");
          break;
        }
      }
    } catch (err) {
      showError(String(err?.message || err));
    } finally {
      activeJobId = null;
      genBtn.disabled = false;
      cancelBtn.style.display = "none";
      progBox.style.display = "none";
      void refreshAiStatus();
    }
  }

  genBtn.addEventListener("click", () => void runGeneration());
  cancelBtn.addEventListener("click", async () => {
    if (!activeJobId) return;
    const id = activeJobId;
    activeJobId = null;
    await fetch(`/api/photocraft/ai/cancel/${encodeURIComponent(id)}`, { method: "POST" }).catch(() => {});
  });

  promptInput.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      void runGeneration();
    }
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && libraryModalOpen) {
      e.preventDefault();
      setLibraryModalOpen(false);
      return;
    }
    if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === "s") {
      if (sourceImg) {
        e.preventDefault();
        if (maskOverlayOpen) setStageMaskOpen(false);
        else openDrawSelection();
      }
      return;
    }
    if (!maskOverlayOpen) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) redoMask();
      else undoMask();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
      e.preventDefault();
      redoMask();
      return;
    }
    if (e.key === "Enter" && tool === "poly" && polyPts.length >= 3) {
      e.preventDefault();
      commitPolygon(selOp);
      return;
    }
    if (e.key === "Backspace" && tool === "poly" && polyPts.length > 0) {
      e.preventDefault();
      polyPts.pop();
      renderStageOverlay();
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      if (tool === "poly" && polyPts.length > 0) {
        polyPts = [];
        renderStageOverlay();
      } else {
        setStageMaskOpen(false);
      }
    } else if (e.key === "[" || e.key === "-") {
      e.preventDefault();
      brushSize = Math.max(8, brushSize - 8);
      renderStageToolbar();
      renderStageOverlay();
    } else if (e.key === "]" || e.key === "+" || e.key === "=") {
      e.preventDefault();
      brushSize = Math.min(180, brushSize + 8);
      renderStageToolbar();
      renderStageOverlay();
    }
  });

  async function refreshAiStatus() {
    try {
      const r = await fetch("/api/photocraft/ai/status");
      if (!r.ok) return;
      aiStatus = await r.json();
      const online = Boolean(aiStatus.comfyOnline);
      headDot.className = `pxc-dot${online ? " online" : ""}`;
      toggleDot.className = `pxc-dot${online ? " online" : ""}`;
      headStatus.textContent = online
        ? (aiStatus.qwenReady ? "ComfyUI · Qwen 2.1" : aiStatus.krea2Ready ? "ComfyUI · Krea 2" : "ComfyUI Online")
        : "ComfyUI Offline";
      toggleLbl.textContent = "✨ PxC AI";
      renderModelOptions();
    } catch {
      headDot.className = "pxc-dot";
      headStatus.textContent = "Offline";
    }
  }

  renderAllControls();
  void refreshAiStatus();
  setInterval(refreshAiStatus, 15000);
}
