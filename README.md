# Wox Cinema Studio PRO · **WoxOS**

<p align="center">
  <a href="#-english"><strong>🇬🇧 English</strong></a> &nbsp;·&nbsp; <a href="#-italiano"><strong>🇮🇹 Italiano</strong></a>
</p>

[![Platform](https://img.shields.io/badge/Platform-Linux%20%7C%20Windows-111827?style=for-the-badge&logo=linux&logoColor=e8ff5a)](#installation)
[![AI Engine](https://img.shields.io/badge/Engine-ComfyUI%20%2B%20MiniMax%20H3%20Turbo%208--Step-0f172a?style=for-the-badge&logo=nvidia&logoColor=34d399)](#what-is-woxos)
[![Apps](https://img.shields.io/badge/Apps-185%2B%20Creative%20Apps-1e1b4b?style=for-the-badge&logoColor=white)](#macos-style-applications-menu--drag-to-dock)
[![Local](https://img.shields.io/badge/100%25-Local%20%26%20Private-064e3b?style=for-the-badge)](#installation)

![WoxOS Desktop — Cinema Studio Video, Library Widget, GPU Monitor, Live Shell & Centered Dock](docs/media/woxos/01_woxos_desktop.jpg)

---

## 🇬🇧 English

> **The 100% Local AI Desktop Operating System to create, edit, and manage Video, Images, 3D Objects, Audio, and Games — right on your machine, zero cloud and zero subscriptions.**

### What is **WoxOS**?

**Wox Cinema Studio PRO** has evolved into a full **Desktop Creative Operating System** blending **macOS + Linux + ChromeOS + Android** ergonomics, built for local AI production:

- **🎬 AI Video & Cinema** — MiniMax H3 with **Turbo LoRA 8-Step v1.2** + **INT8 Attention** (`~3× faster`), First/Last Frame control, infinite `@ref1, @ref2...` multi-reference tags, phoneme Lip-Sync (`Speak`, `Speak Audio`, `Speak Video Audio`), Orbit 360, and Reshoot.
- **🎨 PhotoCraft + PxC AI Studio (Integrated)** — Native Rust/WebAssembly layer-based photo editor (PSD, masks, curves) paired side-by-side with **PxC AI Studio** inside a single WoxOS window, powered by **Qwen Image 2.1**, **Krea 2 Turbo**, and **BiRefNet** (`Fill`, `Remove`, `Edit`, `Expand`, `Upscale HD`, `No-BG`, `Text→Img`).
- **📸 Social - Instagram AI Studio** — Create images locally (`Qwen Image 2.1 Turbo` / `Krea 2 Turbo`) or pick photos/videos from your WoxOS Library, let **Qwen3-VL Vision** inspect your photo to rewrite captions & generate 5 targeted hashtags, preview live on an Instagram smartphone mockup, and publish via **Automated Chrome CDP**, **Official Meta Graph API v21.0**, or **Direct Login (`instagrapi`)**.
- **🖼️ Pro Images & Retouching** — Cinema Studio Image (Krea 2 Turbo), Qwen-Image-Edit, SeedVR2 2K/4K Upscale, Multiangle 3D Camera, Wonderfull Beauty (including Wi-Fi / 4G mobile mode), Inpaint, ReActor Face Swap, and RGBA Layers.
- **🧊 3D Objects & Game Studio** — TRELLIS 3D, Pixal3D PBR Studio, Hunyuan3D 2.1, ActionForge 3D Rigging, **WOX Engine WebGL2 (Game Studio)**, and PlayCanvas 3D.
- **🎵 Audio & Music** — MiniMax Music 3 (sung tracks with lyrics), Stable Audio 3 SFX, and audio-driven lip-sync.
- **💻 Wox Code & 📁 File Manager** — 100% local AI coding agent and built-in desktop File Manager (`Wox OUT`, `ComfyUI Output`, `Documents`, `Downloads`, `Pictures`, `Videos`) with 1-click send to PhotoCraft & Video Editor.

### Communicating Multi-Window OS (`WoxOSBus`)

Every app launches inside its own **floating window** (draggable, 8-way resizable, iconifiable to the Dock, fullscreen/maximize, `◫ Tile`, and `❐ Cascade`).

All windows communicate in real time via **`WoxOSBus`** (`BroadcastChannel` + `postMessage`):
- **Instant Cross-Window Handoff (`⇄ Send` / `⚡ Quick Flow`):** generate a clip in *Cinema Studio Video* and drop it with 1 click directly onto the *Video Studio Editor* timeline, or send any photo into *Upscale*, *TRELLIS 3D*, or *AI Director*.
- **Real-Time Live Sync:** as soon as any window finishes rendering, the Library Widget, Carousel, and all other open windows refresh automatically.
- **Full Workspace Persistence (`WoxOS → 💾 Salva Layout`):** saves all open windows, their exact positions and sizes, pinned Dock apps, desktop widget layouts, and your wallpaper — automatically restored on next startup.

![WoxOS Multitasking — Cinema Studio Video and Video Studio Editor communicating side by side](docs/media/woxos/02_multitasking_cinema_editor.jpg)

### macOS-Style Applications Menu & Drag-to-Dock

The **`Applications`** launcher brings a macOS Finder experience opening straight on the **`New`** category (listed first so newly added apps are immediately ready), alongside *Video & Cinema, Image & Photo, 3D & Spatial, Audio & Voice, Studios & Editors, Library & System*, real app preview thumbnails, Grid/List views, instant search, and an icon size slider.

- **Drag & Drop to the Start Bar:** grab any app from *Applications* and drop it onto the **centered bottom Dock** to pin it, drag icons to reorder, or right-click to unpin.

![macOS Finder-style Applications Menu with 185+ apps and real thumbnails](docs/media/woxos/03_applications_finder.jpg)

![WoxOS Multitasking Desktop with Applications, Carosello Media & Gallery](docs/media/woxos/04_desktop_apps_carosello.jpg)

### Integrated PhotoCraft + PxC AI Studio

Professional photo editing and local Generative AI unified in **one single WoxOS window** (with background-precompiled WebAssembly for near-instant boot):

- **Full Selection Studio (`✏️ Draw Selection`, `Alt + S`):** **Draw Selection** freehand brush (live cursor + wheel/`[` `]` sizing), **Magic Wand** (tolerance + contiguous), **Freehand Lasso**, **Polygonal Lasso**, **Rectangle**, **Ellipse**, **Eraser**, boolean modes (`New · Add · Subtract`), `±6px` Expand/Contract, `Invert`, `Undo/Redo`, animated marching ants, and **strict inner-only feathering** guaranteeing **0 pixels altered outside your selection**.
- **Seamless Iterative AI Editing:** every `Fill`, `Remove`, or `Edit` automatically promotes the new result as the active document (`v1 → v2 → v3...`) so you can immediately change selection and stack multiple AI edits in sequence — with full **`↩ Undo / ↪ Redo`** (restoring the previous mask for quick retries), **`👁 Before/After`** compare, and 1-click **`💾 Save to Library`**.
- **Direct WoxOS Library Integration:** open any generated image from your WoxOS Library straight from PhotoCraft's home screen (*"Apri la tua Libreria WoxOS."*) or the sidebar drawer, and send any edited image between PhotoCraft, Library, File Manager, Task Manager, and Video Studio Editor.

![PhotoCraft + PxC AI Studio — Native Rust/WebAssembly Photo Editor paired with local Qwen 2.1 & Selection Studio](docs/media/woxos/12_photocraft_pxc_ai.jpg)

### 📸 Social - Instagram AI Studio

Create, enhance, preview, and publish Instagram Feed Posts, Reels, and Stories directly from WoxOS:

- **AI Image Generation + Library & PC Media:** describe the visual you want (generated locally in 8 steps in native `4:5`, `1:1`, `9:16`, or `16:9` aspect ratios), pick any photo/video from your **WoxOS Library**, or upload/drag-drop from disk.
- **Local Vision AI Caption & Hashtags (`Qwen3-VL`):** write a short rough description, pick tone & language (`Italiano`, `English`, `Bilingue IT+EN`), and let local **Qwen3-VL Vision** actually inspect your photo to craft an engaging Instagram caption and up to **5 targeted hashtags** (matching Instagram's current 5-hashtag cap).
- **Live Smartphone Preview & 3 Publishing Modes:** real-time Instagram phone mockup plus publishing via **🌐 Automated Chrome CDP** (reuses your local Chrome profile, fills media + caption/hashtags with guaranteed `media/configure` payload injection, and shares in 1 click), **🏛️ Official Meta Instagram Graph API v21.0** (auto-detects active WoxOS Cloudflare Tunnel), or **🔑 Direct Login (`instagrapi`)**.

![Social - Instagram AI Studio — Local AI Image Generation, Qwen3-VL Vision Captions & Hashtags, Live Preview & Publishing](docs/media/woxos/13_social_instagram.jpg)

### Desktop Customization & Wallpapers from Your Library

**Right-click anywhere on the desktop background** to open **Desktop Options**:
- **4 built-in wallpapers** (*Aurora Nebula, Midnight Ocean, Cyber Lime, Obsidian Studio*);
- **Library Wallpaper Picker:** set any AI image you generated in your Library as your OS wallpaper in 1 click (or upload any local image);
- Instant ON/OFF toggles for all desktop widgets.

![Desktop Options with instant Wallpaper switching directly from your AI Library](docs/media/woxos/05_wallpaper_desktop_options.jpg)

### Built-In Multi-Track Video Studio Editor

Edit generated videos directly inside WoxOS with a full multi-track timeline: transitions, effects, filters, text, captions, audio tracks, and local MP4 export. Media sent from any window lands straight on the timeline.

![Video Studio Editor — Multi-Track Timeline integrated in WoxOS](docs/media/woxos/06_video_studio_editor.jpg)

### Gallery Viewer, Clean Library, Quick Flow & Standalone Carousel App

**Library & History** (with its new multi-row bento gallery Dock icon) opens straight onto **`My generations`** (streamlined layout with zero header clutter) in Gallery grid mode — or directly into the full split-screen Viewer when clicking a thumbnail in the Desktop Library Widget — with compact playback & frame-by-frame controls positioned cleanly **above the video** (`-1 Frame` / `+1 Frame` / `Export Frame`), `Recreate`, `Compare`, `Download`, and **`⚡ Quick Flow`** 1-click handoff to other apps (including **PhotoCraft**, **Social - Instagram**, and **Video Studio Editor**). The standalone **`🎠 Carosello`** app floats anywhere on the desktop to browse your latest outputs.

![Gallery Viewer with Quick Flow handoff and floating Carosello app](docs/media/woxos/07_gallery_viewer_flusso_rapido.jpg)

![Full Library Grid with videos, images, audio waveforms, ActionForge 3D and Video Editor](docs/media/woxos/08_library_grid.jpg)

### Always-Active Desktop Widgets (Draggable, Resizable & Expandable)

WoxOS ships with **4 persistent desktop widgets** framed symmetrically around the desktop (all draggable, 8-way resizable, expandable full-screen with `⤢` or double-click, toggleable from the top bar or Desktop Options, and saved with `💾 Salva Layout`):

1. **Live Library Widget (top-left):** compact grid of your latest creations with **`All · Video · Photo · 3D`** filters, subtle SVG type badges (Video, Image, 3D `.glb`), live auto-refresh on generation complete, and 1-click open in Gallery Viewer.
2. **📋 Task Manager Widget (top-right):** real-time generation queue with `Queued / Running · Completed · Failed` tabs, media filters (`All · Video · Photo · 3D/Audio`), live thumbnails & step progress bars, **`⏹ Cancel` / `⏹ Stop All`**, and 1-click handoff to **Viewer**, **🎨 PhotoCraft**, and **🎞️ Editor** (also toggleable from **`📋 Task`** in the top bar with a live counter badge).
3. **GPU Monitor & Safe Mode Widget (bottom-left):** live Temperature (`°C`), Power (`W`), VRAM progress bar, active model, clickable **`GPU ACTIVE / IDLE`** wake button, thermal **Safe Mode** slider, and **`Free VRAM`**.
4. **`>_ SHELL LIVE` Widget (bottom-right):** real-time colorized ComfyUI terminal right on your desktop with *Auto-scroll*, *Pause*, *Copy*, and *Clear*.

![Desktop Library Widget with Video, Photo, 3D filters and type badges](docs/media/woxos/09_widget_libreria.jpg)

![Live GPU Monitor Widget with Temperature, VRAM, Power and Thermal Safe Mode](docs/media/woxos/10_widget_gpu_safe_mode.jpg)

### Installation

#### Recommended Requirements
- **OS:** Linux (Ubuntu / Arch / Fedora) or Windows 10/11
- **GPU:** NVIDIA RTX with CUDA (**16 GB+ VRAM** recommended for MiniMax H3 Turbo & TRELLIS 3D)
- **Runtime:** [Node.js 22+](https://nodejs.org/), Python 3.11–3.13, Git

#### 1. Clone the repository
```bash
git clone https://github.com/wox76/wox_cinema_studio_pro.git
cd wox_cinema_studio_pro
```

#### 2. One-Click Launch

**On Linux:**
```bash
chmod +x Wox_cinema_studio_pro.sh
./Wox_cinema_studio_pro.sh
```

**On Windows:**
Double-click:
```bat
Wox_cinema_studio_pro.bat
```

The launcher installs Node.js dependencies (`npm install`), auto-detects **ComfyUI**, starts the local AI backend (`ComfyUI + Proxy + Gateway` on `:8000`), and launches **WoxOS** at:

```text
http://127.0.0.1:3000/
```

#### 3. Optimized 1-Click Auto-Installer (Nodes + PhotoCraft/PxC + Models + Auto-Fixes)
Click **`⚙️ Auto Install`** in the top bar (or **WoxOS → ⚙️ Auto Install & Options**):
- installs all required **ComfyUI Custom Nodes** in 1 click (`ComfyUI-WOX-Cinema-Studio`, `ReferenceMultiLatent`, `CrossViewWarp`, `ReActor`, `KJNodes`, `VideoHelperSuite`, `qwenmultiangle`, `LatentSyncWrapper`, etc.);
- automatically installs and optimizes **PhotoCraft WebAssembly v0.23.1** (streaming WASM decompression + `snippets` patch) and **PxC AI Studio workflows & models** (**Qwen Image 2.1**, **Krea 2 Turbo**, **BiRefNet**, `vae_approx`);
- includes automatic **PyTorch / TorchAudio CUDA version alignment** (ensuring `ReActor Face Swap` & audio nodes always load cleanly) and automatic **MiniMax H3 Turbo LoRA `adaln_proj` pruning** for warning-free 8-step video generation;
- uses the **optimized Core pack** including **MiniMax H3 Video + Turbo LoRA 8-Step v1.2/v1.1 + lightweight NVFP4 text encoder**, PhotoCraft AI (Qwen 2.1 + Krea 2 + BiRefNet), Cinema Studio Image, Z-Image Turbo, Upscale SeedVR2, and Face Swap, while keeping specialized heavy packs (Audio, 3D) as 1-click optional downloads.

![Official 1-Click Auto-Installer for ComfyUI Custom Nodes and AI Models](docs/media/woxos/11_auto_installer.jpg)

### Shortcuts & Quick Commands

| Shortcut / Action | Description |
| :--- | :--- |
| **`ALT + Q`** *(or `ALT + SHIFT + Q`)* | Cycle through all open WoxOS windows with visual HUD *(also `CTRL + \`, `ALT + \`, or `CTRL + TAB` in Fullscreen `F11`)* |
| **`ALT + S`** *(inside PhotoCraft)* | Toggle **✏️ Draw Selection (PxC)** full-stage Selection Studio (`[` / `]` or scroll wheel for brush size, `Esc` to confirm) |
| **Click `📋 Task` (top bar)** | Show / hide the **Task Manager Widget** (with live active-generation counter badge) |
| **Right-click Desktop** | Open **Desktop Options** (4 Preset Wallpapers, Library Image Wallpapers, Widget toggles) |
| **Click `WoxOS` (top-left)** | Open System Menu with **`💾 Salva Layout`**, **`↺ Restore Layout`**, **`📁 File Manager`**, and **`🧹 Reset`** |
| **Drag app from `Applications` → Dock** | Pin app to the centered Start Dock (right-click Dock icon to unpin) |
| **Double-click window/widget titlebar** | Maximize / restore window or widget (`⤢`) |
| **`http://127.0.0.1:3000/?classic=1`** | Open classic web UI mode (without desktop windows) |

---

## 🇮🇹 Italiano

> **Il Sistema Operativo AI 100% Locale per creare, montare e gestire Video, Immagini, Oggetti 3D, Audio e Giochi — tutto dal tuo desktop, senza cloud e senza abbonamenti.**

### Cos'è **WoxOS**?

**Wox Cinema Studio PRO** è stato trasformato in un **vero Sistema Operativo Desktop AI** dal design ibrido (**macOS + Linux + ChromeOS + Android**) progettato interamente per la produzione multimediale locale:

- **🎬 Video AI & Cinema** — MiniMax H3 con **Turbo LoRA 8-Step v1.2** + **INT8 Attention** (`~3× più veloce`), First/Last Frame, riferimenti infiniti `@ref1, @ref2...`, Lip-Sync parlato/cantato (`Speak`, `Speak Audio`, `Speak Video Audio`), Orbit 360 e Reshoot.
- **🎨 PhotoCraft + PxC AI Studio (Integrato)** — Editor fotoritocco nativo Rust/WebAssembly a livelli, maschere, curve e PSD affiancato a **PxC AI Studio** dentro una singola finestra WoxOS con **Qwen Image 2.1**, **Krea 2 Turbo** e **BiRefNet** (`Fill`, `Remove`, `Edit`, `Expand`, `Upscale HD`, `No-BG`, `Text→Img`), **Selection Studio** completo (`Draw Selection`, `Bacchetta Magica`, `Lazo`, `Poligono`, `Rettangolo`, `Ellisse`, `Gomma`, `±6px`, `Inverti`, sfumatura interna con **0 pixel alterati fuori selezione**), modifiche iterative con cronologia `↩/↪` e apertura diretta dalla **Libreria WoxOS**.
- **📸 Social - Instagram AI Studio** — Genera immagini AI nei formati Instagram (`4:5`, `1:1`, `9:16`, `16:9`) o scegli foto/video dalla Libreria WoxOS, migliora la descrizione e genera **5 hashtag mirati** con **Qwen3-VL Vision** (che analizza davvero la foto), visualizza l'anteprima smartphone live e pubblica su Instagram tramite **🌐 Chrome Automatico (CDP)**, **🏛️ Meta Graph API Ufficiale** o **🔑 Accesso Diretto (`instagrapi`)**.
- **🖼️ Immagini & Ritocco Pro** — Cinema Studio Image (Krea 2 Turbo), Qwen-Image-Edit, Upscale SeedVR2 2K/4K, Multiangle 3D Camera, Wonderfull Beauty (anche da smartphone Wi-Fi / 4G), Inpaint, ReActor Face Swap e Layer RGBA.
- **🧊 Oggetti 3D & Game Studio** — TRELLIS 3D, Pixal3D PBR Studio, Hunyuan3D 2.1, ActionForge 3D Rigging, **WOX Engine WebGL2 (Game Studio)** e PlayCanvas 3D.
- **🎵 Audio & Musica** — MiniMax Music 3 (brani cantati con testo), Stable Audio 3, e sincronizzazione labiale audio/video.
- **💻 Wox Code & 📁 File Manager** — Agente di programmazione AI 100% locale e **File Manager** desktop integrato (`Wox OUT`, `ComfyUI Output`, `Documenti`, `Download`, `Immagini`, `Video`) con invio rapido a PhotoCraft e Video Editor.

### Funzionalità Principali del Sistema Operativo

- **Finestre Comunicanti (`WoxOSBus`):** ogni app si apre nella propria finestra indipendente (spostabile, ridimensionabile sugli 8 lati, riducibile a icona nel Dock, tutto schermo, `◫ Tile` e `❐ Cascade`). Invia video/immagini con 1 clic da una finestra all'altra (es. da Cinema Studio, File Manager, Task Manager o Libreria direttamente in **PhotoCraft** o **Video Studio Editor**) con aggiornamento live automatico.
- **Menu Applicazioni stile macOS Finder & Drag-to-Dock:** si apre subito sulla categoria **`New`** (prima in elenco) con 185+ app divise per categoria, anteprime reali, ricerca live, vista griglia/lista e **trascinamento diretto nel Dock Start in basso**.
- **Libreria Pulita, Nuova Icona Bento & Carosello:** la Libreria (con la nuova icona galleria multi-riga nel Dock) parte direttamente da **`Le mie creazioni`**, con controlli video posizionati in alto prima del player, Viewer con `⚡ Flusso Rapido` e app standalone **`🎠 Carosello`**.
- **Salvataggio Completo del Layout (`WoxOS → 💾 Salva Layout`):** salva finestre aperte, posizioni, dimensioni, app nel Dock, tutti i 4 widget e wallpaper, ripristinando tutto automaticamente al prossimo avvio.
- **Opzioni Desktop (Tasto destro sullo sfondo):** 4 wallpaper integrati, scelta diretta di qualsiasi **immagine dalla tua Libreria** come sfondo desktop, upload dal PC e toggle rapidi di tutti i widget.
- **4 Widget Desktop Sempre Attivi (Trascinabili, Ridimensionabili & Ingrandibili con `⤢`):**
  - **Libreria Live** (`Tutti · Video · Foto · 3D` con icone SVG per tipo di file);
  - **📋 Task Manager** (coda live `In coda / In corso · Completati · Falliti`, barre di avanzamento, `⏹ Annulla / Ferma tutti`, invio diretto a `👁 Apri`, `🎨 PhotoCraft`, `🎞️ Editor`, attivabile anche da `📋 Task` nella barra in alto);
  - **GPU Monitor & Safe Mode** (temperatura, Watt, barra VRAM, `Attiva GPU`, `Libera VRAM`);
  - **`>_ SHELL LIVE`** con log ComfyUI colorati in diretta.

### Installazione Rapida (Linux & Windows)

1. **Clona il repository:**
   ```bash
   git clone https://github.com/wox76/wox_cinema_studio_pro.git
   cd wox_cinema_studio_pro
   ```
2. **Avvia con il launcher automatico:**
   - **Linux:** `chmod +x Wox_cinema_studio_pro.sh && ./Wox_cinema_studio_pro.sh`
   - **Windows:** doppio clic su `Wox_cinema_studio_pro.bat`
3. **Apri `http://127.0.0.1:3000/`** e clicca **`⚙️ Auto Install`** nella barra in alto per installare con 1 clic tutti i Custom Nodes ComfyUI, **PhotoCraft WebAssembly + PxC AI Studio** (con modelli **Qwen Image 2.1 + Krea 2 Turbo + BiRefNet**), il pacchetto Core **MiniMax H3 Turbo LoRA 8-Step** (con pulizia automatica dei layer `adaln_proj` incompatibili) e l'allineamento automatico **PyTorch/TorchAudio CUDA** per `ReActor Face Swap`.

---

## License & Credits · Crediti e Software Esterni

**Wox Cinema Studio PRO / WoxOS** integrates and orchestrates outstanding open-source / external creative software, workflows, and open-weight AI models. Full credit and gratitude go to their respective authors and communities:

### External Creative Editors & Engines / Software Esterni Integrati

| Software / Project | Category / Categoria | Role in WoxOS / Utilizzo in WoxOS |
| :--- | :--- | :--- |
| **[PhotoCraft](https://github.com/storytold/photocraft)** *(by storytold)* | Image Manipulation / Manipolazione Immagini | Native Rust/WebAssembly professional layer-based photo editor (PSD, masks, curves, adjustments) embedded inside WoxOS |
| **[PxC](https://github.com/phil-haderer/pxc)** *(by phil-haderer)* | Generative Image Editing | ComfyUI Generative Fill, Remove, Edit, Expand & Selection workflow architecture integrated alongside PhotoCraft |
| **[Puter Video Studio](https://vs.puter.com/)** *([Puter](https://github.com/HeyPuter/puter))* | Video Editing / Montaggio Video | Multi-track timeline video editor (trim, split, transitions, effects, filters, text, captions, audio & MP4 export) adapted for local WoxOS usage |
| **[PlayCanvas Engine](https://github.com/playcanvas/engine)** | 3D Scene & WebGL Editor | Interactive 3D web engine & viewer integrated into WoxOS 3D / Game Studio |
| **[ComfyUI](https://github.com/comfyanonymous/ComfyUI)** | Local AI Inference Engine | Core local node-based backend powering all video, image, 3D, vision, and audio workflows |
| **[instagrapi](https://github.com/subzeroid/instagrapi)** | Social Publishing | Optional local Python engine for direct Instagram posting in *Social - Instagram* |

### AI Models & Custom Nodes / Modelli AI e Custom Nodes
MiniMax H3, LightX2V MiniMax-H3 Turbo, Qwen Image 2.1, Qwen3-VL, Krea 2, BiRefNet, Qwen-Image-Edit, TRELLIS 3D, Hunyuan3D 2.1, SeedVR2, ReActor Face Swap, MiniMax Music 3, Stable Audio, VideoHelperSuite, KJNodes, LatentSyncWrapper.

*All integrated external editors, custom nodes, and open-weight model checkpoints remain subject to their respective original authors' licenses.*
