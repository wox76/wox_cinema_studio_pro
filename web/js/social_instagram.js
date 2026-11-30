// WoxOS — Social - Instagram Studio
// 1) Genera immagine AI (Qwen Image 2.1 / Krea 2) oppure scegli foto/video da Libreria WoxOS o carica dal PC
// 2) Scrivi la descrizione grezza → AI locale (Qwen3-VL Vision + Testo) la migliora e genera gli hashtag ottimali
// 3) Anteprima live stile Instagram + Pubblicazione su Instagram (Meta Graph API / Accesso Diretto instagrapi / Web)

import { el, api, toast } from "./util.js";

const TONES = [
  { id: "coinvolgente", label: "🔥 Coinvolgente" },
  { id: "professionale", label: "💼 Professionale" },
  { id: "minimal", label: "✨ Minimal" },
  { id: "storytelling", label: "📖 Storytelling" },
  { id: "divertente", label: "😄 Divertente" },
  { id: "promo", label: "🚀 Promo / CTA" },
];

const ASPECTS = [
  { id: "4:5", label: "4:5 Feed (Consigliato)" },
  { id: "1:1", label: "1:1 Quadrato" },
  { id: "9:16", label: "9:16 Reel / Story" },
  { id: "16:9", label: "16:9 Orizzontale" },
];

const LANGUAGES = [
  { id: "italiano", label: "🇮🇹 Italiano" },
  { id: "inglese", label: "🇬🇧 English" },
  { id: "italiano e inglese", label: "🌍 Bilingue IT+EN" },
];

const TAG_COUNTS = [
  { n: 3, label: "3 Hashtag (Essenziali)" },
  { n: 5, label: "5 Hashtag (Consigliato · Max IG)" },
  { n: 8, label: "8 Hashtag" },
  { n: 10, label: "10 Hashtag" },
];

function isVideoUrl(url = "", type = "") {
  if (type === "video") return true;
  return /\.(mp4|mov|webm|m4v|mkv)(\?|$)/i.test(url);
}

function fmtDate(iso) {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleString("it-IT", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

export function socialInstagramView() {
  const state = {
    sourceTab: "generate", // "generate" | "library" | "upload"
    media: null, // { url, mediaType: "image"|"video", name, source, aspect? }
    imagePrompt: "",
    aspect: "4:5",
    imageModel: "qwen",
    generatingImage: false,

    rawDescription: "",
    tone: "coinvolgente",
    language: "italiano",
    hashtagCount: 5,
    enhancing: false,

    caption: "",
    hashtags: [],
    aiEngineLabel: "",

    postType: "feed", // "feed" | "reel" | "story"
    publishing: false,
    verificationCode: "",
    need2fa: false,

    libraryFilter: "all", // "all" | "image" | "video"
    libraryItems: [],
    libraryLoading: false,

    status: null,
  };

  let disposed = false;

  const root = el("div", { class: "ig-studio" });

  // ---- HEADER ----
  const statusPill = el("span", { class: "ig-status-pill" }, "Connessione...");
  const configBtn = el(
    "button",
    { class: "ig-btn ig-btn-ghost", type: "button", onclick: () => openConfigModal() },
    "⚙️ Configura Account"
  );
  const header = el(
    "header",
    { class: "ig-header" },
    el(
      "div",
      { class: "ig-brand" },
      el("div", { class: "ig-brand-icon" }, "📸"),
      el(
        "div",
        {},
        el("h1", { class: "ig-title" }, "Social - Instagram"),
        el("p", { class: "ig-subtitle" }, "Genera o scegli foto/video · Migliora caption e hashtag con AI Vision · Pubblica su Instagram")
      )
    ),
    el("div", { class: "ig-header-actions" }, statusPill, configBtn)
  );

  // ---- LEFT WORKSPACE ----
  const leftCol = el("div", { class: "ig-col-left" });

  // === STEP 1: MEDIA ===
  const tabBtns = {};
  const sourcePanels = {};
  const mediaSelectedChip = el("span", { class: "ig-step-badge" }, "Nessun media");

  const tabsRow = el("div", { class: "ig-tabs" });
  for (const [id, label] of [
    ["generate", "✨ Genera Immagine AI"],
    ["library", "📚 Libreria WoxOS"],
    ["upload", "📁 Carica dal PC"],
  ]) {
    const b = el(
      "button",
      {
        class: `ig-tab ${state.sourceTab === id ? "active" : ""}`,
        type: "button",
        onclick: () => setSourceTab(id),
      },
      label
    );
    tabBtns[id] = b;
    tabsRow.append(b);
  }

  // Tab 1: Generate AI Image
  const imgPromptArea = el("textarea", {
    class: "ig-textarea",
    rows: 3,
    placeholder: "Descrivi l'immagine che vuoi creare (es. 'Cappuccino cremoso su un tavolo di marmo al sole del mattino a Milano, luce dorata, fotografia editoriale')...",
    oninput: (e) => {
      state.imagePrompt = e.target.value;
    },
  });

  const aspectRow = el("div", { class: "ig-chip-row" });
  const aspectButtons = new Map();
  for (const a of ASPECTS) {
    const btn = el(
      "button",
      {
        class: `ig-chip ${state.aspect === a.id ? "active" : ""}`,
        type: "button",
        onclick: () => {
          state.aspect = a.id;
          for (const [k, b] of aspectButtons) b.classList.toggle("active", k === a.id);
          if (a.id === "9:16" && state.media?.mediaType !== "video") {
            setPostType("story");
          }
          renderPreview();
        },
      },
      a.label
    );
    aspectButtons.set(a.id, btn);
    aspectRow.append(btn);
  }

  const modelSelect = el(
    "select",
    {
      class: "ig-select",
      onchange: (e) => {
        state.imageModel = e.target.value;
      },
    },
    el("option", { value: "qwen" }, "Qwen Image 2.1 Turbo (8 step · Fotorealistico)"),
    el("option", { value: "krea2" }, "Krea 2 Turbo (8 step · Creativo)")
  );

  const genBtn = el(
    "button",
    { class: "ig-btn ig-btn-primary", type: "button", onclick: () => handleGenerateImage() },
    "✨ Genera Immagine AI"
  );
  const saveLibBtn = el(
    "button",
    { class: "ig-btn ig-btn-ghost", type: "button", hidden: true, onclick: () => handleSaveToLibrary() },
    "💾 Salva in Libreria"
  );
  const genMeta = el("span", { class: "ig-hint" }, "");

  sourcePanels.generate = el(
    "div",
    { class: "ig-source-panel" },
    imgPromptArea,
    el("div", { class: "ig-field-row" }, el("label", { class: "ig-label" }, "Formato"), aspectRow),
    el(
      "div",
      { class: "ig-gen-bar" },
      modelSelect,
      genBtn,
      saveLibBtn
    ),
    genMeta
  );

  // Tab 2: Library Picker
  const libGrid = el("div", { class: "ig-lib-grid" });
  const libFilterBtns = new Map();
  const libToolbar = el("div", { class: "ig-lib-toolbar" });
  for (const [fid, flabel] of [
    ["all", "Tutti"],
    ["image", "🖼️ Foto"],
    ["video", "🎬 Video"],
  ]) {
    const b = el(
      "button",
      {
        class: `ig-chip ${state.libraryFilter === fid ? "active" : ""}`,
        type: "button",
        onclick: () => {
          state.libraryFilter = fid;
          for (const [k, btn] of libFilterBtns) btn.classList.toggle("active", k === fid);
          renderLibraryGrid();
        },
      },
      flabel
    );
    libFilterBtns.set(fid, b);
    libToolbar.append(b);
  }
  libToolbar.append(
    el(
      "button",
      { class: "ig-chip ig-chip-right", type: "button", onclick: () => loadLibraryItems(true) },
      "🔄 Aggiorna"
    )
  );
  sourcePanels.library = el("div", { class: "ig-source-panel", hidden: true }, libToolbar, libGrid);

  // Tab 3: Upload from PC
  const fileInput = el("input", {
    type: "file",
    accept: "image/*,video/mp4,video/quicktime,video/webm",
    hidden: true,
    onchange: (e) => {
      const f = e.target.files?.[0];
      if (f) handleUploadFile(f);
      e.target.value = "";
    },
  });
  const dropZone = el(
    "div",
    {
      class: "ig-dropzone",
      onclick: () => fileInput.click(),
      ondragover: (e) => {
        e.preventDefault();
        dropZone.classList.add("drag");
      },
      ondragleave: () => dropZone.classList.remove("drag"),
      ondrop: (e) => {
        e.preventDefault();
        dropZone.classList.remove("drag");
        const f = e.dataTransfer?.files?.[0];
        if (f) handleUploadFile(f);
      },
    },
    el("div", { class: "ig-drop-ico" }, "📤"),
    el("div", { class: "ig-drop-title" }, "Trascina qui una Foto o un Video oppure clicca per scegliere"),
    el("div", { class: "ig-drop-sub" }, "Supporta PNG, JPG, WebP, MP4, MOV, WebM (conversione JPEG automatica per Instagram)"),
    fileInput
  );
  sourcePanels.upload = el("div", { class: "ig-source-panel", hidden: true }, dropZone);

  const step1Card = el(
    "section",
    { class: "ig-card" },
    el(
      "div",
      { class: "ig-card-head" },
      el("div", { class: "ig-step-title" }, el("span", { class: "ig-step-num" }, "1"), "Foto o Video per il Post"),
      mediaSelectedChip
    ),
    tabsRow,
    sourcePanels.generate,
    sourcePanels.library,
    sourcePanels.upload
  );

  // === STEP 2: CAPTION & HASHTAGS AI ===
  const visionBadge = el("span", { class: "ig-vision-badge" }, "✨ AI Testo pronta");
  const rawDescArea = el("textarea", {
    class: "ig-textarea",
    rows: 3,
    placeholder: "Scrivi una descrizione semplice (es. 'Nuovo tramonto in città, finalmente weekend con gli amici!'). L'AI la migliorerà in stile Instagram e aggiungerà gli hashtag giusti...",
    oninput: (e) => {
      state.rawDescription = e.target.value;
    },
  });

  const toneRow = el("div", { class: "ig-chip-row" });
  const toneBtns = new Map();
  for (const tone of TONES) {
    const b = el(
      "button",
      {
        class: `ig-chip ${state.tone === tone.id ? "active" : ""}`,
        type: "button",
        onclick: () => {
          state.tone = tone.id;
          for (const [k, btn] of toneBtns) btn.classList.toggle("active", k === tone.id);
        },
      },
      tone.label
    );
    toneBtns.set(tone.id, b);
    toneRow.append(b);
  }

  const langSelect = el(
    "select",
    {
      class: "ig-select ig-select-sm",
      onchange: (e) => {
        state.language = e.target.value;
      },
    },
    ...LANGUAGES.map((l) => el("option", { value: l.id }, l.label))
  );

  const tagCountSelect = el(
    "select",
    {
      class: "ig-select ig-select-sm",
      onchange: (e) => {
        state.hashtagCount = Number(e.target.value) || 5;
      },
    },
    ...TAG_COUNTS.map((item) => el("option", { value: String(item.n), selected: item.n === state.hashtagCount }, item.label))
  );

  const enhanceBtn = el(
    "button",
    { class: "ig-btn ig-btn-ai", type: "button", onclick: () => handleEnhanceCaption() },
    "✨ Migliora Descrizione & Genera Tag (AI)"
  );
  const enhanceMeta = el("span", { class: "ig-hint" }, "");

  const finalCaptionArea = el("textarea", {
    class: "ig-textarea ig-textarea-final",
    rows: 4,
    placeholder: "La descrizione migliorata dall'AI comparirà qui (puoi sempre modificarla liberamente)...",
    oninput: (e) => {
      state.caption = e.target.value;
      renderPreview();
    },
  });

  const tagsWrap = el("div", { class: "ig-tags-wrap" });
  const addTagInput = el("input", {
    class: "ig-input ig-tag-input",
    type: "text",
    placeholder: "+ Aggiungi hashtag (Invio)",
    onkeydown: (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        addManualTag(addTagInput.value);
        addTagInput.value = "";
      }
    },
  });
  const tagsCountLabel = el("span", { class: "ig-hint" }, "0 / 5 hashtag (limite IG)");

  const step2Card = el(
    "section",
    { class: "ig-card" },
    el(
      "div",
      { class: "ig-card-head" },
      el("div", { class: "ig-step-title" }, el("span", { class: "ig-step-num" }, "2"), "Descrizione & Hashtag AI"),
      visionBadge
    ),
    rawDescArea,
    el("div", { class: "ig-field-row" }, el("label", { class: "ig-label" }, "Tono"), toneRow),
    el("div", { class: "ig-enhance-bar" }, langSelect, tagCountSelect, enhanceBtn),
    enhanceMeta,
    el("label", { class: "ig-label ig-mt" }, "Caption finale del Post"),
    finalCaptionArea,
    el(
      "div",
      { class: "ig-tags-head" },
      el("label", { class: "ig-label" }, "Hashtag generati"),
      el(
        "div",
        { class: "ig-tags-actions" },
        tagsCountLabel,
        el(
          "button",
          {
            class: "ig-mini-btn",
            type: "button",
            onclick: () => copyText(state.hashtags.join(" "), "Hashtag copiati!"),
          },
          "📋 Copia Tag"
        ),
        el(
          "button",
          {
            class: "ig-mini-btn",
            type: "button",
            onclick: () => {
              state.hashtags = [];
              renderTags();
              renderPreview();
            },
          },
          "🗑️ Pulisci"
        )
      )
    ),
    tagsWrap,
    el(
      "div",
      { class: "ig-tag-add-row" },
      addTagInput,
      el(
        "button",
        {
          class: "ig-btn ig-btn-ghost ig-btn-sm",
          type: "button",
          onclick: () => {
            addManualTag(addTagInput.value);
            addTagInput.value = "";
          },
        },
        "Aggiungi"
      )
    )
  );

  // === STEP 3: PUBLISH ===
  const postTypeBtns = new Map();
  const postTypeRow = el("div", { class: "ig-chip-row" });
  for (const [pid, plabel] of [
    ["feed", "🖼️ Post Feed"],
    ["reel", "🎬 Reel"],
    ["story", "📱 Story"],
  ]) {
    const b = el(
      "button",
      {
        class: `ig-chip ${state.postType === pid ? "active" : ""}`,
        type: "button",
        onclick: () => setPostType(pid),
      },
      plabel
    );
    postTypeBtns.set(pid, b);
    postTypeRow.append(b);
  }

  const twoFaRow = el("div", { class: "ig-2fa-box", hidden: true });
  const twoFaInput = el("input", {
    class: "ig-input",
    type: "text",
    placeholder: "Inserisci codice verifica 2FA / email (6 cifre)",
    oninput: (e) => {
      state.verificationCode = e.target.value.trim();
    },
  });
  twoFaRow.append(
    el("div", { class: "ig-2fa-label" }, "🔐 Instagram ha richiesto un codice di verifica (2FA / email / SMS):"),
    twoFaInput
  );

  const methodInfoEl = el("div", { class: "ig-method-info" }, "");
  const publishBtn = el(
    "button",
    { class: "ig-btn ig-btn-instagram", type: "button", onclick: () => handlePublish() },
    "🚀 Pubblica su Instagram"
  );
  const copyAllBtn = el(
    "button",
    {
      class: "ig-btn ig-btn-ghost",
      type: "button",
      onclick: () => copyText(buildFullCaption(), "Descrizione + Hashtag copiati negli appunti!"),
    },
    "📋 Copia Tutto"
  );
  const downloadBtn = el(
    "button",
    {
      class: "ig-btn ig-btn-ghost",
      type: "button",
      onclick: () => downloadCurrentMedia(),
    },
    "⬇️ Scarica Media"
  );
  const openIgWebBtn = el(
    "a",
    {
      class: "ig-btn ig-btn-ghost",
      href: "https://www.instagram.com/",
      target: "_blank",
      rel: "noopener noreferrer",
      onclick: () => {
        const full = buildFullCaption();
        if (full) void copyText(full, "Testo + Tag copiati! Incolla su Instagram (Ctrl+V).");
      },
    },
    "🌐 Apri Instagram"
  );

  const publishResultEl = el("div", { class: "ig-pub-result", hidden: true });

  const step3Card = el(
    "section",
    { class: "ig-card ig-card-publish" },
    el(
      "div",
      { class: "ig-card-head" },
      el("div", { class: "ig-step-title" }, el("span", { class: "ig-step-num" }, "3"), "Pubblica su Instagram"),
      el(
        "button",
        { class: "ig-mini-btn", type: "button", onclick: () => openConfigModal() },
        "⚙️ Impostazioni Account"
      )
    ),
    el("div", { class: "ig-field-row" }, el("label", { class: "ig-label" }, "Tipo"), postTypeRow),
    methodInfoEl,
    twoFaRow,
    el("div", { class: "ig-publish-actions" }, publishBtn, copyAllBtn, downloadBtn, openIgWebBtn),
    publishResultEl
  );

  leftCol.append(step1Card, step2Card, step3Card);

  // ---- RIGHT PREVIEW & HISTORY COLUMN ----
  const rightCol = el("div", { class: "ig-col-right" });
  const phoneHandleEl = el("span", { class: "ig-phone-handle" }, "@wox.studio");
  const phoneBadgeEl = el("span", { class: "ig-phone-badge" }, "FEED");
  const phoneMediaBox = el("div", { class: "ig-phone-media" });
  const phoneCaptionEl = el("div", { class: "ig-phone-caption" });
  const phoneCounterEl = el("div", { class: "ig-phone-counter" }, "0 / 2200 caratteri · 0 / 30 hashtag");

  const phoneCard = el(
    "div",
    { class: "ig-phone" },
    el(
      "div",
      { class: "ig-phone-top" },
      el(
        "div",
        { class: "ig-phone-user" },
        el("div", { class: "ig-phone-avatar" }, "IG"),
        el("div", {}, phoneHandleEl, el("div", { class: "ig-phone-sub" }, "WoxOS Creator Studio"))
      ),
      phoneBadgeEl
    ),
    phoneMediaBox,
    el(
      "div",
      { class: "ig-phone-bar" },
      el("div", { class: "ig-phone-icons" }, el("span", {}, "♡"), el("span", {}, "💬"), el("span", {}, "✈️")),
      el("span", {}, "🔖")
    ),
    phoneCaptionEl,
    phoneCounterEl
  );

  const historyListEl = el("div", { class: "ig-history-list" });
  const historyCard = el(
    "section",
    { class: "ig-card ig-history-card" },
    el("div", { class: "ig-card-head" }, el("div", { class: "ig-step-title" }, "🕘 Pubblicazioni recenti")),
    historyListEl
  );

  rightCol.append(phoneCard, historyCard);

  const layout = el("div", { class: "ig-layout" }, leftCol, rightCol);
  root.append(header, layout);

  // ---- HELPERS & RENDERERS ----
  function setSourceTab(tab) {
    state.sourceTab = tab;
    for (const [k, btn] of Object.entries(tabBtns)) btn.classList.toggle("active", k === tab);
    for (const [k, panel] of Object.entries(sourcePanels)) panel.hidden = k !== tab;
    if (tab === "library" && !state.libraryItems.length && !state.libraryLoading) {
      loadLibraryItems();
    }
  }

  function setPostType(pt) {
    state.postType = pt;
    for (const [k, btn] of postTypeBtns) btn.classList.toggle("active", k === pt);
    renderPreview();
  }

  function setActiveMedia(media) {
    state.media = media;
    if (!media) {
      mediaSelectedChip.textContent = "Nessun media";
      saveLibBtn.hidden = true;
    } else {
      const icon = media.mediaType === "video" ? "🎬" : "🖼️";
      mediaSelectedChip.textContent = `${icon} ${media.name || (media.mediaType === "video" ? "Video selezionato" : "Foto selezionata")}`;
      saveLibBtn.hidden = media.source === "library";
      if (media.mediaType === "video" && state.postType === "feed") {
        setPostType("reel");
      }
    }
    updateVisionBadge();
    renderPreview();
  }

  function updateVisionBadge() {
    if (!state.status?.comfyOnline) {
      visionBadge.textContent = "⚡ Fallback rapido";
      visionBadge.className = "ig-vision-badge warn";
    } else if (state.status?.textGenReady && state.media?.mediaType === "image") {
      visionBadge.textContent = "👁️ Qwen3-VL Vision attiva (vede la foto)";
      visionBadge.className = "ig-vision-badge ok";
    } else if (state.status?.textGenReady) {
      visionBadge.textContent = "🧠 Qwen3-VL AI locale pronto";
      visionBadge.className = "ig-vision-badge ok";
    } else {
      visionBadge.textContent = "⚡ Motore caption locale";
      visionBadge.className = "ig-vision-badge";
    }
  }

  function buildFullCaption() {
    return [state.caption.trim(), state.hashtags.join(" ")].filter(Boolean).join("\n\n").slice(0, 2200);
  }

  function addManualTag(raw) {
    const parts = String(raw || "")
      .split(/[\s,]+/)
      .map((s) => s.replace(/^#+/, "").replace(/[^a-zA-Z0-9À-ÿ_]/g, "").toLowerCase())
      .filter((s) => s.length >= 2);
    if (!parts.length) return;
    const set = new Set(state.hashtags.map((t) => t.toLowerCase()));
    for (const p of parts) {
      const tag = `#${p}`;
      if (!set.has(tag) && state.hashtags.length < 30) {
        set.add(tag);
        state.hashtags.push(tag);
      }
    }
    renderTags();
    renderPreview();
  }

  function renderTags() {
    tagsWrap.replaceChildren();
    if (!state.hashtags.length) {
      tagsWrap.append(el("span", { class: "ig-tags-empty" }, "Nessun hashtag ancora — clicca 'Migliora Descrizione & Genera Tag' oppure aggiungili qui sotto."));
    } else {
      for (const tag of state.hashtags) {
        const pill = el(
          "span",
          { class: "ig-tag-chip" },
          tag,
          el(
            "button",
            {
              class: "ig-tag-rm",
              type: "button",
              title: "Rimuovi hashtag",
              onclick: () => {
                state.hashtags = state.hashtags.filter((x) => x !== tag);
                renderTags();
                renderPreview();
              },
            },
            "×"
          )
        );
        tagsWrap.append(pill);
      }
    }
    tagsCountLabel.textContent = state.hashtags.length > 5
      ? `⚠️ ${state.hashtags.length} hashtag (sopra 5 Instagram può rimuovere la descrizione!)`
      : `${state.hashtags.length} / 5 hashtag (limite IG)`;
    tagsCountLabel.style.color = state.hashtags.length > 5 ? "#fcd34d" : "";
  }

  function renderPreview() {
    const handle = state.status?.accountHandle || state.status?.directUsername || "wox.studio";
    phoneHandleEl.textContent = `@${handle.replace(/^@+/, "")}`;
    phoneBadgeEl.textContent = state.postType === "reel" ? "REEL" : state.postType === "story" ? "STORY" : "FEED";

    // Ratio styling on preview container
    phoneMediaBox.dataset.ratio = state.postType === "story" || state.postType === "reel" ? "9:16" : state.aspect || "4:5";
    phoneMediaBox.replaceChildren();

    if (!state.media) {
      phoneMediaBox.append(
        el(
          "div",
          { class: "ig-phone-empty" },
          el("div", { class: "ig-phone-empty-ico" }, "📸"),
          el("div", {}, "Genera una foto AI o scegli un media dalla Libreria WoxOS")
        )
      );
    } else if (state.media.mediaType === "video") {
      phoneMediaBox.append(
        el("video", {
          src: state.media.url,
          controls: true,
          playsinline: true,
          loop: true,
          muted: false,
          class: "ig-phone-video",
        })
      );
    } else {
      phoneMediaBox.append(
        el("img", {
          src: state.media.url,
          alt: "Anteprima post Instagram",
          class: "ig-phone-img",
        })
      );
    }

    const cap = state.caption.trim();
    const tags = state.hashtags.join(" ");
    phoneCaptionEl.replaceChildren();
    phoneCaptionEl.append(el("strong", { class: "ig-phone-cap-user" }, `${handle.replace(/^@+/, "")} `));
    if (cap) {
      phoneCaptionEl.append(el("span", { class: "ig-phone-cap-text" }, cap));
    } else {
      phoneCaptionEl.append(el("span", { class: "ig-phone-cap-placeholder" }, "La tua descrizione migliorata dall'AI apparirà qui..."));
    }
    if (tags) {
      phoneCaptionEl.append(el("div", { class: "ig-phone-cap-tags" }, tags));
    }

    const totalLen = buildFullCaption().length;
    phoneCounterEl.textContent = state.hashtags.length > 5
      ? `${totalLen} / 2200 caratteri · ⚠️ ${state.hashtags.length} tag (max 5 consigliati su IG)`
      : `${totalLen} / 2200 caratteri · ${state.hashtags.length} / 5 hashtag`;
    phoneCounterEl.classList.toggle("over", totalLen > 2200 || state.hashtags.length > 5);
  }

  function renderStatus() {
    const st = state.status;
    if (!st) return;

    const method = st.method || "graph";
    if (method === "graph" && st.graphConfigured) {
      statusPill.textContent = `● Meta Graph API · @${st.accountHandle || st.graphIgUserId}`;
      statusPill.className = "ig-status-pill ok";
      const pubRoute = st.publicBaseUrl
        ? `URL pubblico: ${st.publicBaseUrl}`
        : st.tunnelPublicUrl
          ? `Tunnel WoxOS attivo (${st.tunnelPublicUrl})`
          : st.useTempHost
            ? "Host temporaneo automatico (1h)"
            : "⚠️ Serve URL pubblico o Tunnel";
      methodInfoEl.textContent = `Modalità attiva: Meta Instagram Graph API ufficiale · ${pubRoute}`;
      publishBtn.textContent = "🚀 Pubblica su Instagram";
    } else if (method === "direct" && st.directConfigured && st.instagrapiInstalled) {
      statusPill.textContent = `● Accesso Diretto · @${st.directUsername}`;
      statusPill.className = "ig-status-pill ok";
      methodInfoEl.textContent = `Modalità attiva: Pubblicazione diretta via instagrapi (@${st.directUsername})`;
      publishBtn.textContent = "🚀 Pubblica su Instagram";
    } else if (method === "web") {
      statusPill.textContent = "● Browser Web Automatico (Chrome)";
      statusPill.className = "ig-status-pill ok";
      methodInfoEl.textContent = st.webAutoShare !== false
        ? "Modalità attiva: Chrome Automatico — carica foto/video, inserisce descrizione AI + hashtag e pubblica su Instagram in 1 clic."
        : "Modalità attiva: Chrome Automatico (con controllo finale) — prepara tutto su Instagram e si ferma prima di 'Condividi'.";
      publishBtn.textContent = "🚀 Pubblica su Instagram";
    } else {
      statusPill.textContent = "● Account non configurato";
      statusPill.className = "ig-status-pill warn";
      methodInfoEl.innerHTML = "";
      methodInfoEl.append(
        "Configura il tuo account Instagram (Meta Graph API, Accesso Diretto o Web) cliccando ",
        el(
          "button",
          { class: "ig-link-btn", type: "button", onclick: () => openConfigModal() },
          "Configura Account"
        ),
        "."
      );
      publishBtn.textContent = "🚀 Pubblica su Instagram";
    }

    updateVisionBadge();
    renderPreview();
    renderHistory();
  }

  function renderHistory() {
    const list = state.status?.history || [];
    historyListEl.replaceChildren();
    if (!list.length) {
      historyListEl.append(el("div", { class: "ig-history-empty" }, "Nessun post pubblicato da questa sessione. I post pubblicati compariranno qui con link diretto."));
      return;
    }
    for (const rec of list.slice(0, 12)) {
      const thumb = rec.mediaType === "video"
        ? el("video", { src: rec.mediaUrl, class: "ig-hist-thumb", muted: true, playsinline: true })
        : el("img", { src: rec.mediaUrl, class: "ig-hist-thumb", alt: "" });
      const row = el(
        "div",
        { class: "ig-hist-row" },
        thumb,
        el(
          "div",
          { class: "ig-hist-body" },
          el(
            "div",
            { class: "ig-hist-meta" },
            el("span", { class: "ig-hist-type" }, `${(rec.postType || "feed").toUpperCase()} · ${rec.method === "direct" ? "Diretto" : "Graph API"}`),
            el("span", { class: "ig-hist-date" }, fmtDate(rec.publishedAt))
          ),
          el("div", { class: "ig-hist-cap" }, rec.caption || "(senza caption)"),
          rec.permalink
            ? el("a", { class: "ig-hist-link", href: rec.permalink, target: "_blank", rel: "noopener" }, "Apri su Instagram ↗")
            : null
        )
      );
      historyListEl.append(row);
    }
  }

  async function loadStatus() {
    try {
      const st = await api("/api/social/instagram/status");
      if (disposed) return;
      state.status = st;
      renderStatus();
    } catch (err) {
      statusPill.textContent = "⚠️ Server non raggiungibile";
      statusPill.className = "ig-status-pill warn";
    }
  }

  async function loadLibraryItems(force = false) {
    if (state.libraryLoading && !force) return;
    state.libraryLoading = true;
    libGrid.replaceChildren(el("div", { class: "ig-lib-msg" }, "Caricamento Libreria WoxOS..."));
    try {
      const data = await api("/api/history?limit=150");
      const runs = Array.isArray(data) ? data : (data?.entries || data?.items || []);
      const items = [];
      for (const r of runs) {
        if (r.status !== "succeeded" || !Array.isArray(r.outputs)) continue;
        for (const out of r.outputs) {
          const url = out.url || (out.file ? `/api/history/${r.id}/files/${encodeURIComponent(out.file)}` : "");
          if (!url) continue;
          const type = out.type === "video" || isVideoUrl(url, out.type) ? "video" : out.type === "image" || /\.(png|jpe?g|webp|gif)$/i.test(url) ? "image" : null;
          if (!type) continue;
          items.push({
            id: `${r.id}:${out.file || url}`,
            url,
            mediaType: type,
            name: out.name || out.file || r.app || "media",
            app: r.app || "",
            prompt: r.values?.prompt || r.prompt || "",
            createdAt: r.created_at || r.createdAt || "",
          });
        }
      }
      state.libraryItems = items;
      renderLibraryGrid();
    } catch (err) {
      libGrid.replaceChildren(el("div", { class: "ig-lib-msg" }, `Errore caricamento libreria: ${err.message}`));
    } finally {
      state.libraryLoading = false;
    }
  }

  function renderLibraryGrid() {
    libGrid.replaceChildren();
    const list = state.libraryItems.filter((it) => state.libraryFilter === "all" || it.mediaType === state.libraryFilter);
    if (!list.length) {
      libGrid.append(el("div", { class: "ig-lib-msg" }, "Nessuna foto o video trovato nella Libreria WoxOS."));
      return;
    }
    for (const it of list) {
      const selected = state.media?.url === it.url;
      const card = el(
        "button",
        {
          class: `ig-lib-card ${selected ? "selected" : ""}`,
          type: "button",
          title: `${it.name}${it.prompt ? ` — ${it.prompt}` : ""}`,
          onclick: () => {
            setActiveMedia({ url: it.url, mediaType: it.mediaType, name: it.name, source: "library" });
            if (it.prompt && !state.imagePrompt) state.imagePrompt = it.prompt;
            renderLibraryGrid();
            toast(`Media selezionato: ${it.name}`);
          },
        },
        it.mediaType === "video"
          ? el("video", { src: it.url, muted: true, playsinline: true, preload: "metadata", class: "ig-lib-thumb" })
          : el("img", { src: it.url, loading: "lazy", alt: it.name, class: "ig-lib-thumb" }),
        el("span", { class: "ig-lib-badge" }, it.mediaType === "video" ? "🎬 Video" : "🖼️ Foto")
      );
      libGrid.append(card);
    }
  }

  async function handleGenerateImage() {
    const prompt = state.imagePrompt.trim();
    if (!prompt) {
      toast("Descrivi prima l'immagine che vuoi generare!", { error: true });
      imgPromptArea.focus();
      return;
    }
    if (state.generatingImage) return;
    state.generatingImage = true;
    genBtn.disabled = true;
    genBtn.textContent = "⏳ Generazione immagine in corso...";
    genMeta.textContent = "ComfyUI locale al lavoro (8 step Turbo)...";
    const t0 = Date.now();
    try {
      const res = await api("/api/social/instagram/generate-image", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prompt, aspect: state.aspect, model: state.imageModel }),
      });
      const sec = ((Date.now() - t0) / 1000).toFixed(1);
      genMeta.textContent = `✔ Generata con ${res.modelUsed} (${res.width}×${res.height}) in ${sec}s`;
      setActiveMedia({
        url: res.url,
        mediaType: "image",
        name: res.fileName,
        source: "generated",
        aspect: state.aspect,
      });
      toast("Immagine generata e pronta per Instagram!");
    } catch (err) {
      genMeta.textContent = `⚠️ ${err.message}`;
      toast(err.message || "Errore generazione immagine", { error: true });
    } finally {
      state.generatingImage = false;
      genBtn.disabled = false;
      genBtn.textContent = "✨ Genera Immagine AI";
    }
  }

  async function handleUploadFile(file) {
    const fd = new FormData();
    fd.append("file", file, file.name);
    toast(`Caricamento ${file.name}...`);
    try {
      const res = await api("/api/social/instagram/upload", { method: "POST", body: fd });
      setActiveMedia({
        url: res.url,
        mediaType: res.mediaType,
        name: res.originalName || res.fileName,
        source: "upload",
      });
      toast(`Media caricato: ${res.originalName || file.name}`);
    } catch (err) {
      toast(err.message || "Errore upload file", { error: true });
    }
  }

  async function handleSaveToLibrary() {
    if (!state.media?.url) return;
    try {
      const r = await fetch(state.media.url);
      if (!r.ok) throw new Error("Impossibile leggere il media");
      const blob = await r.blob();
      const fd = new FormData();
      fd.append("file", blob, state.media.name || "instagram_media.png");
      await api("/api/history/upload", { method: "POST", body: fd });
      toast("💾 Salvato nella Libreria WoxOS!");
      saveLibBtn.hidden = true;
    } catch (err) {
      toast(err.message || "Errore salvataggio in Libreria", { error: true });
    }
  }

  async function handleEnhanceCaption() {
    if (!state.rawDescription.trim() && !state.imagePrompt.trim() && !state.media) {
      toast("Scrivi una descrizione o seleziona/genera una foto prima di usare l'AI!", { error: true });
      rawDescArea.focus();
      return;
    }
    if (state.enhancing) return;
    state.enhancing = true;
    enhanceBtn.disabled = true;
    enhanceBtn.textContent = "⏳ L'AI sta scrivendo caption & hashtag...";
    enhanceMeta.textContent = state.media?.mediaType === "image"
      ? "Qwen3-VL Vision sta osservando la foto e migliorando la tua descrizione..."
      : "Qwen3-VL AI sta migliorando la descrizione e generando i tag...";
    const t0 = Date.now();
    try {
      const res = await api("/api/social/instagram/enhance-caption", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          description: state.rawDescription.trim(),
          imagePrompt: state.imagePrompt.trim(),
          mediaUrl: state.media?.url || undefined,
          mediaType: state.media?.mediaType || "image",
          tone: state.tone,
          language: state.language,
          hashtagCount: state.hashtagCount,
        }),
      });
      const sec = ((Date.now() - t0) / 1000).toFixed(1);
      state.caption = res.caption || "";
      state.hashtags = Array.isArray(res.hashtags) ? res.hashtags : [];
      finalCaptionArea.value = state.caption;
      renderTags();
      renderPreview();
      enhanceMeta.textContent = `✔ Migliorata con ${res.engine || "AI locale"} in ${sec}s (${state.hashtags.length} tag)`;
      toast("✨ Descrizione migliorata e hashtag generati!");
    } catch (err) {
      enhanceMeta.textContent = `⚠️ ${err.message}`;
      toast(err.message || "Errore miglioramento AI", { error: true });
    } finally {
      state.enhancing = false;
      enhanceBtn.disabled = false;
      enhanceBtn.textContent = "✨ Migliora Descrizione & Genera Tag (AI)";
    }
  }

  function showPublishMessage(kind, nodes) {
    publishResultEl.hidden = false;
    publishResultEl.className = `ig-pub-result ${kind}`;
    publishResultEl.replaceChildren(...(Array.isArray(nodes) ? nodes : [nodes]));
    publishResultEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  async function handlePublish() {
    if (!state.media?.url) {
      const msg = "⚠️ Seleziona dalla Libreria, carica dal PC oppure genera prima una foto/video nel Passo 1!";
      showPublishMessage("err", msg);
      toast(msg, { error: true });
      return;
    }
    const method = state.status?.method || "graph";
    if (method === "graph" && !state.status?.graphConfigured) {
      toast("Configura prima Access Token e IG User ID nelle impostazioni!", { error: true });
      openConfigModal();
      return;
    }
    if (method === "direct" && (!state.status?.directConfigured || !state.status?.instagrapiInstalled)) {
      toast("Configura username/password e installa instagrapi nelle impostazioni!", { error: true });
      openConfigModal();
      return;
    }

    if (state.publishing) return;
    state.publishing = true;
    publishBtn.disabled = true;
    publishBtn.textContent = method === "web"
      ? "⏳ Automazione Chrome Instagram in corso..."
      : "⏳ Pubblicazione su Instagram in corso...";

    let webPollTimer = null;
    if (method === "web") {
      showPublishMessage("ok", "🌐 Avvio Chrome con sessione Instagram... (se è la prima volta, accedi nella finestra Chrome che si apre)");
      webPollTimer = setInterval(async () => {
        try {
          const prog = await api("/api/social/instagram/web-status");
          if (prog?.running && prog.step) {
            showPublishMessage(prog.waitingLogin ? "warn" : "ok", prog.step);
          }
        } catch { /* ignore */ }
      }, 900);
    } else {
      publishResultEl.hidden = true;
    }

    try {
      const res = await api("/api/social/instagram/publish", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mediaUrl: state.media.url,
          mediaType: state.media.mediaType,
          postType: state.postType,
          caption: state.caption,
          hashtags: state.hashtags,
          method,
          verificationCode: state.verificationCode || undefined,
        }),
      });
      if (webPollTimer) { clearInterval(webPollTimer); webPollTimer = null; }
      state.need2fa = false;
      state.verificationCode = "";
      twoFaInput.value = "";
      twoFaRow.hidden = true;

      showPublishMessage("ok", [
        el("span", {}, res.note || "🎉 Pubblicato con successo su Instagram!"),
        res.record?.permalink
          ? el("a", { href: res.record.permalink, target: "_blank", rel: "noopener", class: "ig-pub-link" }, "Apri Instagram ↗")
          : null,
      ].filter(Boolean));
      toast(res.note || "🎉 Post pubblicato su Instagram!");
      await loadStatus();
    } catch (err) {
      if (webPollTimer) { clearInterval(webPollTimer); webPollTimer = null; }
      const msg = String(err.message || err);
      if (/2FA|verifica|challenge|code/i.test(msg)) {
        state.need2fa = true;
        twoFaRow.hidden = false;
        twoFaInput.focus();
      }
      showPublishMessage("err", `⚠️ ${msg}`);
      toast(msg, { error: true });
    } finally {
      if (webPollTimer) clearInterval(webPollTimer);
      state.publishing = false;
      publishBtn.disabled = false;
      renderStatus();
    }
  }

  async function copyText(text, successMsg) {
    if (!text) {
      toast("Niente da copiare!", { error: true });
      return false;
    }
    try {
      await navigator.clipboard.writeText(text);
      toast(successMsg || "Copiato!");
      return true;
    } catch {
      try {
        const ta = el("textarea", { style: { position: "fixed", opacity: "0" } }, text);
        document.body.append(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
        toast(successMsg || "Copiato!");
        return true;
      } catch {
        return false;
      }
    }
  }

  async function downloadCurrentMedia() {
    if (!state.media?.url) {
      toast("Nessun media selezionato!", { error: true });
      return;
    }
    const baseName = state.media.name || (state.media.mediaType === "video" ? "instagram_reel.mp4" : "instagram_post.png");
    try {
      const r = await fetch(state.media.url);
      if (!r.ok) throw new Error("download failed");
      const blob = await r.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = el("a", { href: objUrl, download: baseName });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(objUrl), 15000);
    } catch {
      const a = el("a", { href: state.media.url, download: baseName });
      document.body.append(a);
      a.click();
      a.remove();
    }
  }

  // ---- ACCOUNT CONFIG MODAL ----
  function openConfigModal() {
    const st = state.status || {};
    let selMethod = st.method || "graph";

    const backdrop = el("div", {
      class: "ig-modal-backdrop",
      onclick: (e) => {
        if (e.target === backdrop) backdrop.remove();
      },
    });

    const handleIn = el("input", { class: "ig-input", type: "text", placeholder: "es. wox.studio", value: st.accountHandle || "" });
    // Graph fields
    const igUserIdIn = el("input", { class: "ig-input", type: "text", placeholder: "es. 17841400000000000", value: st.graphIgUserId || "" });
    const tokenIn = el("input", { class: "ig-input", type: "password", placeholder: st.graphConfigured ? "•••••••• (già salvato, lascia così o sostituisci)" : "EAAxxxxxxx...", value: st.graphConfigured ? "••••••••" : "" });
    const pubUrlIn = el("input", { class: "ig-input", type: "text", placeholder: st.tunnelPublicUrl || "https://tuo-tunnel.trycloudflare.com", value: st.publicBaseUrl || "" });
    const tempHostChk = el("input", { type: "checkbox", checked: st.useTempHost !== false });

    // Direct fields
    const userIn = el("input", { class: "ig-input", type: "text", placeholder: "username Instagram (senza @)", value: st.directUsername || "" });
    const passIn = el("input", { class: "ig-input", type: "password", placeholder: st.directConfigured ? "•••••••• (già salvata)" : "Password Instagram", value: st.directConfigured ? "••••••••" : "" });
    const installLogEl = el("pre", { class: "ig-install-log", hidden: true });
    const installBtn = el(
      "button",
      {
        class: "ig-btn ig-btn-ai ig-btn-sm",
        type: "button",
        onclick: async () => {
          installBtn.disabled = true;
          installBtn.textContent = "⏳ Installazione instagrapi in corso...";
          installLogEl.hidden = false;
          installLogEl.textContent = "pip install instagrapi...";
          try {
            const r = await api("/api/social/instagram/install-direct", { method: "POST" });
            if (r.status) state.status = r.status;
            installLogEl.textContent = r.log || "Installazione completata!";
            installBtn.textContent = "✔ instagrapi installato!";
            toast("✔ Motore diretto instagrapi installato!");
            renderStatus();
          } catch (err) {
            installLogEl.textContent = String(err.message || err);
            installBtn.disabled = false;
            installBtn.textContent = "📦 Riprova installazione instagrapi";
          }
        },
      },
      st.instagrapiInstalled ? "✔ instagrapi già installato" : "📦 Installa motore diretto (instagrapi)"
    );
    if (st.instagrapiInstalled) installBtn.disabled = true;

    const methodPanels = {
      graph: el(
        "div",
        { class: "ig-cfg-panel" },
        el("p", { class: "ig-cfg-note" }, "API ufficiale di Meta per account Instagram Business o Creator collegati a una Pagina Facebook. Sicura e senza blocchi 2FA."),
        el("label", { class: "ig-label" }, "IG User ID (Business/Creator)"),
        igUserIdIn,
        el("label", { class: "ig-label" }, "Access Token (Meta Graph API)"),
        tokenIn,
        el("label", { class: "ig-label" }, "Public Base URL (opzionale — usa automaticamente il Tunnel WoxOS se attivo)"),
        pubUrlIn,
        st.tunnelPublicUrl
          ? el("div", { class: "ig-cfg-ok" }, `✔ Tunnel WoxOS rilevato automaticamente: ${st.tunnelPublicUrl}`)
          : null,
        el(
          "label",
          { class: "ig-check-row" },
          tempHostChk,
          el("span", {}, "Usa host temporaneo automatico (1 ora) se nessun Tunnel/URL pubblico è attivo")
        ),
        el(
          "details",
          { class: "ig-cfg-help" },
          el("summary", {}, "📖 Come ottenere IG User ID e Access Token (4 passi)"),
          el(
            "ol",
            {},
            el("li", {}, "Converti il profilo Instagram in Account Professionale (Creator o Business) e collegalo a una Pagina Facebook."),
            el("li", {}, "Apri developers.facebook.com → crea una App di tipo Business → aggiungi Instagram Graph API."),
            el("li", {}, "Nel Graph API Explorer genera un Token con permessi: instagram_basic, instagram_content_publish, pages_show_list."),
            el("li", {}, "Chiama GET /me/accounts e poi GET /{page-id}?fields=instagram_business_account per leggere l'IG User ID.")
          )
        )
      ),
      direct: el(
        "div",
        { class: "ig-cfg-panel" },
        el("p", { class: "ig-cfg-note" }, "Pubblica direttamente su qualsiasi account Instagram (anche personale) usando instagrapi in locale. Credenziali salvate solo sul tuo PC in out/social_instagram/config.json."),
        el("div", { class: "ig-install-row" }, installBtn),
        installLogEl,
        el("label", { class: "ig-label" }, "Username Instagram"),
        userIn,
        el("label", { class: "ig-label" }, "Password Instagram"),
        passIn
      ),
      web: (() => {
        const webAutoShareChk = el("input", { type: "checkbox", checked: st.webAutoShare !== false });
        // Store reference on backdrop so Save reads it cleanly
        backdrop._webAutoShareChk = webAutoShareChk;
        const loginChromeBtn = el(
          "button",
          {
            class: "ig-btn ig-btn-ai ig-btn-sm",
            type: "button",
            onclick: async () => {
              loginChromeBtn.disabled = true;
              loginChromeBtn.textContent = "⏳ Apertura Chrome...";
              try {
                const r = await api("/api/social/instagram/web-login", { method: "POST" });
                toast(r.message || "Finestra Chrome aperta! Effettua l'accesso a Instagram.");
              } catch (err) {
                toast(err.message || "Errore apertura Chrome", { error: true });
              } finally {
                loginChromeBtn.disabled = false;
                loginChromeBtn.textContent = "🔑 Apri Chrome per Accedere a Instagram (solo 1ª volta)";
              }
            },
          },
          "🔑 Apri Chrome per Accedere a Instagram (solo 1ª volta)"
        );
        return el(
          "div",
          { class: "ig-cfg-panel" },
          el("p", { class: "ig-cfg-note" }, "Automazione reale su Instagram Web tramite Chrome dedicato: quando clicchi 'Pubblica su Instagram', WoxOS clicca '+ Crea', carica automaticamente foto/video, clicca Avanti, scrive descrizione AI + tutti gli hashtag e pubblica!"),
          st.chromeAvailable !== false
            ? el("div", { class: "ig-cfg-ok" }, st.webProfileExists
              ? "✔ Profilo Chrome WoxOS già pronto (sessione Instagram salvata sul tuo PC)"
              : "✔ Google Chrome rilevato — al primo invio (o cliccando qui sotto) accedi una sola volta al tuo profilo Instagram.")
            : el("div", { class: "ig-pub-result err" }, "⚠️ Google Chrome / Chromium non rilevato sul PC."),
          el("div", { class: "ig-install-row" }, loginChromeBtn),
          el(
            "label",
            { class: "ig-check-row" },
            webAutoShareChk,
            el("span", {}, "Clicca automaticamente 'Condividi' (se deselezionato, carica tutto e ti lascia controllare prima di pubblicare)")
          )
        );
      })(),
    };

    const mBtns = new Map();
    const mTabs = el("div", { class: "ig-tabs" });
    function selectMethod(m) {
      selMethod = m;
      for (const [k, b] of mBtns) b.classList.toggle("active", k === m);
      for (const [k, p] of Object.entries(methodPanels)) p.hidden = k !== m;
    }
    for (const [mid, mlabel] of [
      ["graph", "🏛️ Meta Graph API (Ufficiale)"],
      ["direct", "🔑 Accesso Diretto"],
      ["web", "🌐 Chrome Automatico"],
    ]) {
      const b = el("button", { class: "ig-tab", type: "button", onclick: () => selectMethod(mid) }, mlabel);
      mBtns.set(mid, b);
      mTabs.append(b);
    }
    selectMethod(selMethod);

    const saveBtn = el(
      "button",
      {
        class: "ig-btn ig-btn-instagram",
        type: "button",
        onclick: async () => {
          saveBtn.disabled = true;
          saveBtn.textContent = "Salvataggio...";
          try {
            const next = await api("/api/social/instagram/config", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                method: selMethod,
                accountHandle: handleIn.value.trim(),
                igUserId: igUserIdIn.value.trim(),
                accessToken: tokenIn.value.trim(),
                publicBaseUrl: pubUrlIn.value.trim(),
                useTempHost: tempHostChk.checked,
                username: userIn.value.trim(),
                password: passIn.value,
                webAutoShare: backdrop._webAutoShareChk ? backdrop._webAutoShareChk.checked : true,
              }),
            });
            state.status = next;
            renderStatus();
            toast("✔ Impostazioni Instagram salvate!");
            backdrop.remove();
          } catch (err) {
            toast(err.message || "Errore salvataggio configurazione", { error: true });
            saveBtn.disabled = false;
            saveBtn.textContent = "💾 Salva Configurazione";
          }
        },
      },
      "💾 Salva Configurazione"
    );

    const modal = el(
      "div",
      { class: "ig-modal" },
      el(
        "div",
        { class: "ig-modal-head" },
        el("h2", {}, "⚙️ Configurazione Account Instagram"),
        el("button", { class: "ig-modal-close", type: "button", onclick: () => backdrop.remove() }, "✕")
      ),
      el("label", { class: "ig-label" }, "Nome profilo @handle (per l'anteprima live)"),
      handleIn,
      el("div", { class: "ig-mt" }, mTabs),
      methodPanels.graph,
      methodPanels.direct,
      methodPanels.web,
      el(
        "div",
        { class: "ig-modal-foot" },
        el("button", { class: "ig-btn ig-btn-ghost", type: "button", onclick: () => backdrop.remove() }, "Annulla"),
        saveBtn
      )
    );

    backdrop.append(modal);
    document.body.append(backdrop);
  }

  // Receive media injected from other WoxOS apps (Library, File Manager, Cinema Studio, Hub)
  function onInjectMedia(item) {
    if (!item) return;
    const url = item.url || item.full || item.src;
    if (!url) return;
    const mediaType = isVideoUrl(url, item.type) ? "video" : "image";
    setActiveMedia({
      url,
      mediaType,
      name: item.name || item.file || (mediaType === "video" ? "Video WoxOS" : "Foto WoxOS"),
      source: "library",
    });
    toast(`📸 Media caricato in Social - Instagram!`);
  }

  // Init
  renderTags();
  renderPreview();
  loadStatus();

  return {
    node: root,
    active: "social-instagram",
    app: { id: "social-instagram", name: "Social - Instagram" },
    onInjectMedia,
    dispose() {
      disposed = true;
    },
  };
}
