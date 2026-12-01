(function () {
  "use strict";

  const ROM_TYPES = Object.freeze({
    nes: { core: "fceumm", consoleName: "Nintendo NES" },
    sfc: { core: "snes9x", consoleName: "Super Nintendo" },
    smc: { core: "snes9x", consoleName: "Super Nintendo" },
    gba: { core: "mgba", consoleName: "Game Boy Advance" },
    gb: { core: "gambatte", consoleName: "Game Boy" },
    gbc: { core: "gambatte", consoleName: "Game Boy Color" }
  });

  const ADULT_HOLD_MS = 3000;
  const MAX_COVER_BYTES = 5 * 1024 * 1024;
  const EJS_DATA_PATH = "https://cdn.emulatorjs.org/stable/data/";
  const GAMEPAD_DEADZONE = 0.25;
  const GAMEPAD_INITIAL_REPEAT_MS = 360;
  const GAMEPAD_REPEAT_MS = 170;
  const GAMEPAD_DIRECTION_DEBOUNCE_MS = 100;
  const GAMEPAD_EXIT_HOLD_MS = 1000;
  const backgroundRegions = [
    document.querySelector(".site-header"),
    document.querySelector(".main-shell"),
    document.querySelector(".site-footer")
  ];
  const elements = {
    grid: document.querySelector("#games-grid"),
    emptyState: document.querySelector("#empty-state"),
    gameCount: document.querySelector("#game-count"),
    adultLock: document.querySelector("#adult-lock"),
    adultDialog: document.querySelector("#adult-dialog"),
    closeAdult: document.querySelector("#close-adult"),
    form: document.querySelector("#game-form"),
    formTitle: document.querySelector("#form-title"),
    editingId: document.querySelector("#editing-game-id"),
    romFile: document.querySelector("#rom-file"),
    title: document.querySelector("#game-title"),
    color: document.querySelector("#game-color"),
    cover: document.querySelector("#cover-file"),
    removeCoverRow: document.querySelector("#remove-cover-row"),
    removeCover: document.querySelector("#remove-cover"),
    compatibilityNotice: document.querySelector("#compatibility-notice"),
    saveGame: document.querySelector("#save-game"),
    manageList: document.querySelector("#manage-list"),
    manageEmpty: document.querySelector("#manage-empty"),
    manageCount: document.querySelector("#manage-count"),
    playView: document.querySelector("#play-view"),
    gameFrame: document.querySelector("#game-frame"),
    gameLoading: document.querySelector("#game-loading"),
    nowPlayingTitle: document.querySelector("#now-playing-title"),
    saveState: document.querySelector("#save-state"),
    loadState: document.querySelector("#load-state"),
    exitGame: document.querySelector("#exit-game"),
    toolbar: document.querySelector("#game-toolbar"),
    toolbarToggle: document.querySelector("#toolbar-toggle"),
    toolbarActions: document.querySelector("#toolbar-actions"),
    toast: document.querySelector("#toast"),
    urgentStatus: document.querySelector("#urgent-status")
  };

  let games = [];
  let objectUrls = [];
  let romObjectUrl = null;
  let currentGame = null;
  let gameReady = false;
  let holdTimer = null;
  let holdFrame = null;
  let holdStartedAt = 0;
  let holdCompleted = false;
  let leavingGame = false;
  let toastTimer = null;
  let loadingTimer = null;
  let selectedGameIndex = 0;
  let homeGamepadFrame = null;
  let homeGamepadDirection = "";
  let homeGamepadDirectionStartedAt = 0;
  let homeGamepadLastMoveAt = 0;
  let homeGamepadActionPressed = false;
  let gamepadExitHoldStartedAt = 0;
  let gamepadReadFailed = false;
  let gameLaunchId = 0;

  function createId() {
    return globalThis.crypto?.randomUUID?.() ||
      `juego-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }

  function detectRom(file) {
    const extension = file.name.split(".").pop()?.toLowerCase();
    if (!extension || !ROM_TYPES[extension]) {
      throw new Error("Formato no compatible. Elige una ROM .nes, .sfc, .smc, .gba, .gb o .gbc.");
    }
    return {
      extension,
      ...ROM_TYPES[extension]
    };
  }

  function pluralizeGames(total) {
    return `${total} ${total === 1 ? "juego" : "juegos"}`;
  }

  function notify(message, isError = false) {
    window.clearTimeout(toastTimer);
    elements.toast.textContent = message;
    elements.toast.classList.toggle("is-error", isError);
    elements.toast.hidden = false;
    toastTimer = window.setTimeout(() => {
      elements.toast.hidden = true;
    }, isError ? 6000 : 3500);
  }

  function announceError(message) {
    elements.urgentStatus.textContent = "";
    window.requestAnimationFrame(() => {
      elements.urgentStatus.textContent = message;
    });
  }

  function trackObjectUrl(blob) {
    const url = URL.createObjectURL(blob);
    objectUrls.push(url);
    return url;
  }

  function revokeCoverUrls() {
    objectUrls.forEach((url) => URL.revokeObjectURL(url));
    objectUrls = [];
  }

  function renderGames() {
    revokeCoverUrls();
    elements.grid.replaceChildren();

    for (const game of games) {
      const item = document.createElement("article");
      item.className = "game-card";
      item.setAttribute("role", "listitem");
      item.style.setProperty("--card-color", game.color || "#4e7c73");

      const button = document.createElement("button");
      button.className = "game-card__button";
      button.type = "button";
      button.dataset.gameId = game.id;
      button.setAttribute("aria-label", `Jugar a ${game.title}, ${game.consoleName}`);

      if (game.cover) {
        const image = document.createElement("img");
        image.className = "game-card__art";
        image.src = trackObjectUrl(game.cover);
        image.alt = "";
        button.append(image);
      } else {
        const placeholder = document.createElement("span");
        placeholder.className = "game-card__placeholder";
        placeholder.setAttribute("aria-hidden", "true");
        placeholder.textContent = game.consoleName.charAt(0);
        button.append(placeholder);
      }

      const label = document.createElement("span");
      const consoleLabel = document.createElement("span");
      consoleLabel.className = "game-card__console";
      consoleLabel.textContent = game.consoleName;
      const title = document.createElement("strong");
      title.className = "game-card__title";
      title.textContent = game.title;
      const play = document.createElement("span");
      play.className = "game-card__play";
      play.setAttribute("aria-hidden", "true");
      play.textContent = "▶";
      label.append(consoleLabel, title, play);
      button.append(label);
      item.append(button);
      elements.grid.append(item);
    }

    selectedGameIndex = Math.min(selectedGameIndex, Math.max(0, games.length - 1));
    updateSelectedGameCard();
    const countText = pluralizeGames(games.length);
    elements.gameCount.textContent = countText;
    elements.emptyState.hidden = games.length > 0;
  }

  function updateSelectedGameCard() {
    const cards = [...elements.grid.querySelectorAll(".game-card")];
    if (!cards.length) {
      selectedGameIndex = -1;
      return;
    }
    selectedGameIndex = Math.max(0, Math.min(selectedGameIndex, cards.length - 1));
    cards.forEach((card, index) => {
      const selected = index === selectedGameIndex;
      card.classList.toggle("is-selected", selected);
      const button = card.querySelector(".game-card__button");
      if (selected) {
        button.setAttribute("aria-current", "true");
      } else {
        button.removeAttribute("aria-current");
      }
    });
  }

  function selectGameCard(index, focus = false) {
    if (!games.length) return;
    selectedGameIndex = Math.max(0, Math.min(index, games.length - 1));
    updateSelectedGameCard();
    if (focus) {
      const button = elements.grid.querySelectorAll(".game-card__button")[selectedGameIndex];
      button?.focus({ preventScroll: true });
      button?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }

  function renderManageList() {
    revokeManageUrls();
    elements.manageList.replaceChildren();

    for (const game of games) {
      const row = document.createElement("article");
      row.className = "manage-game";

      const cover = document.createElement("div");
      cover.className = "manage-game__cover";
      cover.style.setProperty("--cover-color", game.color || "#4e7c73");
      if (game.cover) {
        const image = document.createElement("img");
        image.src = trackObjectUrl(game.cover);
        image.alt = "";
        cover.append(image);
      } else {
        cover.textContent = game.consoleName.charAt(0);
      }

      const info = document.createElement("div");
      info.className = "manage-game__info";
      const title = document.createElement("strong");
      title.textContent = game.title;
      const metadata = document.createElement("span");
      metadata.textContent = `${game.consoleName} · .${game.extension}`;
      info.append(title, metadata);

      const actions = document.createElement("div");
      actions.className = "manage-game__actions";
      const edit = document.createElement("button");
      edit.type = "button";
      edit.dataset.editGame = game.id;
      edit.textContent = "Editar";
      edit.setAttribute("aria-label", `Editar ${game.title}`);
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "delete-game";
      remove.dataset.deleteGame = game.id;
      remove.textContent = "Borrar";
      remove.setAttribute("aria-label", `Borrar ${game.title}`);
      actions.append(edit, remove);
      row.append(cover, info, actions);
      elements.manageList.append(row);
    }

    elements.manageEmpty.hidden = games.length > 0;
    elements.manageCount.textContent = pluralizeGames(games.length);
  }

  function revokeManageUrls() {
    for (const image of elements.manageList.querySelectorAll("img")) {
      if (image.src.startsWith("blob:")) URL.revokeObjectURL(image.src);
    }
  }

  async function refreshGames() {
    games = (await TomDB.listGames()).sort((a, b) =>
      (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0)
    );
    renderGames();
    renderManageList();
  }

  function finishFormReset() {
    elements.editingId.value = "";
    elements.romFile.required = true;
    elements.removeCover.checked = false;
    elements.removeCoverRow.hidden = true;
    elements.formTitle.textContent = "Añadir un juego";
    elements.saveGame.textContent = "Añadir a Mis Juegos";
    elements.compatibilityNotice.textContent = "";
    elements.compatibilityNotice.classList.remove("is-error");
  }

  function resetForm() {
    elements.form.reset();
    finishFormReset();
  }

  async function saveGame(event) {
    event.preventDefault();
    elements.saveGame.disabled = true;
    elements.compatibilityNotice.classList.remove("is-error");
    elements.compatibilityNotice.textContent = "Guardando en este dispositivo…";

    try {
      const title = elements.title.value.trim();
      if (!title) throw new Error("Escribe un título para el juego.");

      const existingId = elements.editingId.value;
      const existing = existingId ? await TomDB.getGame(existingId) : null;
      const newRom = elements.romFile.files[0];
      if (!existing && !newRom) throw new Error("Selecciona un archivo ROM.");

      let romDetails;
      if (newRom) {
        romDetails = detectRom(newRom);
      } else if (existing) {
        romDetails = {
          extension: existing.extension,
          core: existing.core,
          consoleName: existing.consoleName
        };
      }

      const coverFile = elements.cover.files[0];
      if (coverFile && coverFile.size > MAX_COVER_BYTES) {
        throw new Error("La portada supera 5 MB. Elige una imagen más pequeña.");
      }
      if (coverFile && !coverFile.type.startsWith("image/")) {
        throw new Error("El archivo de portada debe ser una imagen.");
      }

      const now = Date.now();
      const game = {
        id: existing?.id || createId(),
        title,
        filename: newRom?.name || existing.filename,
        extension: romDetails.extension,
        core: romDetails.core,
        consoleName: romDetails.consoleName,
        color: elements.color.value,
        cover: elements.removeCover.checked ? null : (coverFile || existing?.cover || null),
        rom: newRom || existing.rom,
        createdAt: existing?.createdAt || now,
        updatedAt: now
      };

      await TomDB.putGame(game);
      resetForm();
      await refreshGames();
      notify(existing ? "Juego actualizado." : "Juego añadido a Mis Juegos.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "No se pudo guardar el juego.";
      elements.compatibilityNotice.textContent = message;
      elements.compatibilityNotice.classList.add("is-error");
      announceError(message);
    } finally {
      elements.saveGame.disabled = false;
    }
  }

  async function beginEdit(gameId) {
    try {
      const game = await TomDB.getGame(gameId);
      if (!game) throw new Error("No se encontró el juego seleccionado.");
      resetForm();
      elements.editingId.value = game.id;
      elements.title.value = game.title;
      elements.color.value = game.color || "#4e7c73";
      elements.romFile.required = false;
      elements.formTitle.textContent = `Editar: ${game.title}`;
      elements.saveGame.textContent = "Guardar cambios";
      elements.removeCoverRow.hidden = !game.cover;
      elements.compatibilityNotice.textContent = `ROM actual: ${game.filename}. Selecciona otra solo si quieres sustituirla.`;
      elements.formTitle.scrollIntoView({ behavior: "smooth", block: "start" });
      elements.title.focus();
    } catch (error) {
      notify(error.message, true);
    }
  }

  async function removeGame(gameId) {
    const game = games.find((item) => item.id === gameId);
    if (!game) return;
    const confirmed = window.confirm(
      `¿Borrar “${game.title}”? Se eliminarán la ROM y su partida guardada de este dispositivo. Esta acción no se puede deshacer.`
    );
    if (!confirmed) return;

    try {
      await TomDB.deleteGame(gameId);
      resetForm();
      await refreshGames();
      notify("Juego borrado.");
    } catch (error) {
      notify(error.message || "No se pudo borrar el juego.", true);
    }
  }

  function setHoldProgress(progress) {
    const degrees = Math.max(0, Math.min(1, progress)) * 360;
    elements.adultLock.style.setProperty("--hold-progress", `${degrees}deg`);
  }

  function finishAdultHold() {
    if (holdCompleted) return;
    holdCompleted = true;
    cancelAdultHold(false);
    elements.adultLock.setAttribute("aria-label", "Modo Adulto abierto");
    elements.adultDialog.showModal();
    resetForm();
    renderManageList();
  }

  function updateAdultHold() {
    const elapsed = performance.now() - holdStartedAt;
    setHoldProgress(elapsed / ADULT_HOLD_MS);
    if (elapsed >= ADULT_HOLD_MS) {
      finishAdultHold();
      return;
    }
    holdFrame = window.requestAnimationFrame(updateAdultHold);
  }

  function startAdultHold(event) {
    if (elements.adultDialog.open || event.button !== 0) return;
    event.preventDefault();
    holdCompleted = false;
    holdStartedAt = performance.now();
    elements.adultLock.classList.add("is-holding");
    elements.adultLock.setAttribute("aria-label", "Sigue pulsando para abrir el Modo Adulto");
    holdFrame = window.requestAnimationFrame(updateAdultHold);
    holdTimer = window.setTimeout(finishAdultHold, ADULT_HOLD_MS);
  }

  function cancelAdultHold(resetProgress = true) {
    window.clearTimeout(holdTimer);
    window.cancelAnimationFrame(holdFrame);
    holdTimer = null;
    holdFrame = null;
    elements.adultLock.classList.remove("is-holding");
    if (resetProgress) {
      setHoldProgress(0);
      elements.adultLock.setAttribute("aria-label", "Mantén pulsado tres segundos para abrir el Modo Adulto");
    }
  }

  function emulatorDocument(game, url) {
    const json = (value) => JSON.stringify(value).replace(/</g, "\\u003c");
    return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover">
  <style>
    * { box-sizing: border-box; }
    html, body { width: 100%; height: 100%; margin: 0; overflow: hidden; background: #000; touch-action: none; }
    #game { width: 100%; height: 100%; }
    .ejs_parent { width: 100% !important; height: 100% !important; }
  </style>
</head>
<body>
  <div id="game" aria-label="Pantalla del juego"></div>
  <script>
    (function () {
      "use strict";

      const audioContexts = [];
      const blobUrls = new Set();
      const timeouts = new Set();
      const intervals = new Set();
      const animationFrames = new Set();
      const nativeSetTimeout = window.setTimeout.bind(window);
      const nativeClearTimeout = window.clearTimeout.bind(window);
      const nativeSetInterval = window.setInterval.bind(window);
      const nativeClearInterval = window.clearInterval.bind(window);
      const nativeRequestAnimationFrame = window.requestAnimationFrame.bind(window);
      const nativeCancelAnimationFrame = window.cancelAnimationFrame.bind(window);
      const nativeCreateObjectURL = URL.createObjectURL.bind(URL);
      const nativeRevokeObjectURL = URL.revokeObjectURL.bind(URL);

      window.__ejsAudioContexts = audioContexts;
      window.__ejsBlobUrls = blobUrls;

      for (const name of ["AudioContext", "webkitAudioContext"]) {
        const NativeAudioContext = window[name];
        if (!NativeAudioContext) continue;
        window[name] = new Proxy(NativeAudioContext, {
          construct(target, args) {
            const context = Reflect.construct(target, args, target);
            audioContexts.push(context);
            return context;
          }
        });
      }

      window.setTimeout = function (callback, delay, ...args) {
        if (typeof callback !== "function") {
          const timer = nativeSetTimeout(callback, delay, ...args);
          timeouts.add(timer);
          return timer;
        }
        let timer;
        timer = nativeSetTimeout((...callbackArgs) => {
          timeouts.delete(timer);
          callback(...callbackArgs);
        }, delay, ...args);
        timeouts.add(timer);
        return timer;
      };
      window.clearTimeout = function (timer) {
        timeouts.delete(timer);
        nativeClearTimeout(timer);
      };
      window.setInterval = function (callback, delay, ...args) {
        const timer = nativeSetInterval(callback, delay, ...args);
        intervals.add(timer);
        return timer;
      };
      window.clearInterval = function (timer) {
        intervals.delete(timer);
        nativeClearInterval(timer);
      };
      window.requestAnimationFrame = function (callback) {
        let frame;
        frame = nativeRequestAnimationFrame((timestamp) => {
          animationFrames.delete(frame);
          callback(timestamp);
        });
        animationFrames.add(frame);
        return frame;
      };
      window.cancelAnimationFrame = function (frame) {
        animationFrames.delete(frame);
        nativeCancelAnimationFrame(frame);
      };
      URL.createObjectURL = function (blob) {
        const blobUrl = nativeCreateObjectURL(blob);
        blobUrls.add(blobUrl);
        return blobUrl;
      };
      URL.revokeObjectURL = function (blobUrl) {
        blobUrls.delete(blobUrl);
        nativeRevokeObjectURL(blobUrl);
      };
      window.__ejsDestroyRuntime = function () {
        for (const timer of timeouts) nativeClearTimeout(timer);
        for (const timer of intervals) nativeClearInterval(timer);
        for (const frame of animationFrames) nativeCancelAnimationFrame(frame);
        for (const blobUrl of blobUrls) nativeRevokeObjectURL(blobUrl);
        timeouts.clear();
        intervals.clear();
        animationFrames.clear();
        blobUrls.clear();
      };
      window.__tomFocusEmulator = function () {
        window.focus();
        const canvas = document.querySelector("canvas");
        if (!canvas) return;
        canvas.tabIndex = 0;
        canvas.focus({ preventScroll: true });
      };
    }());

    window.EJS_player = "#game";
    window.EJS_core = ${json(game.core)};
    window.EJS_gameName = ${json(game.title)};
    window.EJS_gameID = ${json(gameNumericId(game.id))};
    window.EJS_gameUrl = ${json(url)};
    window.EJS_pathtodata = ${json(EJS_DATA_PATH)};
    window.EJS_language = "en";
    window.EJS_color = "#73d6ba";
    window.EJS_startOnLoaded = true;
    window.EJS_fullscreenOnLoaded = false;
    window.EJS_defaultOptions = {
      "save-state-location": "browser",
      "save-state-slot": "1"
    };
    window.EJS_defaultControls = {
      0: {
        0: { value: "x", value2: "BUTTON_2" },
        1: { value: "s", value2: "BUTTON_4" },
        2: { value: "v", value2: "SELECT" },
        3: { value: "enter", value2: "START" },
        4: { value: "up arrow", value2: "DPAD_UP" },
        5: { value: "down arrow", value2: "DPAD_DOWN" },
        6: { value: "left arrow", value2: "DPAD_LEFT" },
        7: { value: "right arrow", value2: "DPAD_RIGHT" },
        8: { value: "z", value2: "BUTTON_1" },
        9: { value: "a", value2: "BUTTON_3" },
        10: { value: "q", value2: "LEFT_TOP_SHOULDER" },
        11: { value: "e", value2: "RIGHT_TOP_SHOULDER" },
        12: { value: "tab", value2: "LEFT_BOTTOM_SHOULDER" },
        13: { value: "r", value2: "RIGHT_BOTTOM_SHOULDER" },
        14: { value: "", value2: "LEFT_STICK" },
        15: { value: "", value2: "RIGHT_STICK" },
        16: { value: "h", value2: "LEFT_STICK_X:+1" },
        17: { value: "f", value2: "LEFT_STICK_X:-1" },
        18: { value: "g", value2: "LEFT_STICK_Y:+1" },
        19: { value: "t", value2: "LEFT_STICK_Y:-1" },
        20: { value: "l", value2: "RIGHT_STICK_X:+1" },
        21: { value: "j", value2: "RIGHT_STICK_X:-1" },
        22: { value: "k", value2: "RIGHT_STICK_Y:+1" },
        23: { value: "i", value2: "RIGHT_STICK_Y:-1" },
        24: { value: "1" },
        25: { value: "2" },
        26: { value: "3" },
        27: {},
        28: {},
        29: {}
      },
      1: {},
      2: {},
      3: {}
    };
    window.EJS_onGameStart = function () {
      window.__tomFocusEmulator();
      window.setTimeout(window.__tomFocusEmulator, 0);
      parent.postMessage({ type: "tom-emulator-ready" }, "*");
    };
    window.EJS_onExit = function () {
      parent.postMessage({ type: "tom-emulator-exit" }, "*");
    };
  <\/script>
  <script
    src="${EJS_DATA_PATH}loader.js"
    onerror="parent.postMessage({ type: 'tom-emulator-error' }, '*')"
  ><\/script>
</body>
</html>`;
  }

  function gameNumericId(id) {
    let hash = 2166136261;
    for (let index = 0; index < id.length; index += 1) {
      hash ^= id.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return String(hash >>> 0);
  }

  function enterPlayView() {
    for (const region of backgroundRegions) {
      region.inert = true;
      region.setAttribute("aria-hidden", "true");
    }
    elements.playView.hidden = false;
    elements.gameLoading.hidden = false;
    elements.gameLoading.classList.remove("is-error");
    elements.gameLoading.replaceChildren();
    const orbit = document.createElement("span");
    orbit.className = "loading-orbit";
    orbit.setAttribute("aria-hidden", "true");
    const loadingText = document.createElement("span");
    loadingText.textContent = "Preparando el juego…";
    elements.gameLoading.append(orbit, loadingText);
    elements.toolbar.classList.remove("is-collapsed");
    elements.toolbarToggle.setAttribute("aria-expanded", "true");
    document.body.classList.add("is-playing");
    gameReady = false;
    elements.saveState.disabled = true;
    elements.loadState.disabled = true;
    leavingGame = false;

    if (elements.playView.requestFullscreen && !document.fullscreenElement) {
      elements.playView.requestFullscreen({ navigationUI: "hide" }).catch(() => {
        notify("Modo pantalla completa no disponible; se ha abierto el juego a pantalla completa en la app.", false);
      });
    }
    if (screen.orientation?.lock) {
      screen.orientation.lock("landscape").catch(() => {});
    }
  }

  async function launchGame(gameId) {
    const launchId = ++gameLaunchId;
    enterPlayView();
    try {
      const game = await TomDB.getGame(gameId);
      if (launchId !== gameLaunchId || elements.playView.hidden) return;
      if (!game?.rom) throw new Error("No se pudo recuperar la ROM de este juego.");
      currentGame = game;
      elements.nowPlayingTitle.textContent = game.title;
      elements.gameFrame.title = `Pantalla de ${game.title}`;
      if (romObjectUrl) URL.revokeObjectURL(romObjectUrl);
      romObjectUrl = URL.createObjectURL(game.rom);
      elements.gameFrame.srcdoc = emulatorDocument(game, romObjectUrl);
      focusGameFrame();
      window.clearTimeout(loadingTimer);
      loadingTimer = window.setTimeout(() => {
        if (!gameReady) {
          elements.gameLoading.textContent = "El emulador está tardando. Comprueba la conexión y pulsa Salir a Juegos para volver.";
          elements.gameLoading.classList.add("is-error");
        }
      }, 30000);
    } catch (error) {
      if (launchId !== gameLaunchId) return;
      notify(error.message || "No se pudo iniciar el juego.", true);
      leaveGame();
    }
  }

  async function saveCurrentState() {
    if (!gameReady || !currentGame) return;
    elements.saveState.disabled = true;
    try {
      const emulator = elements.gameFrame.contentWindow.EJS_emulator;
      const state = emulator?.gameManager?.getState();
      if (!state) throw new Error("El emulador aún no está preparado para guardar.");
      await TomDB.putSaveState(currentGame.id, state);
      notify("Partida guardada en este dispositivo.");
    } catch (error) {
      notify(error.message || "No se pudo guardar la partida.", true);
    } finally {
      elements.saveState.disabled = !gameReady;
    }
  }

  async function loadCurrentState() {
    if (!gameReady || !currentGame) return;
    elements.loadState.disabled = true;
    try {
      const saved = await TomDB.getSaveState(currentGame.id);
      if (!saved?.state) throw new Error("Todavía no hay ninguna partida guardada para este juego.");
      const state = new Uint8Array(await saved.state.arrayBuffer());
      const emulator = elements.gameFrame.contentWindow.EJS_emulator;
      if (!emulator?.gameManager?.loadState) throw new Error("El emulador aún no está preparado para cargar.");
      emulator.gameManager.loadState(state);
      notify("Partida cargada.");
    } catch (error) {
      notify(error.message || "No se pudo cargar la partida.", true);
    } finally {
      elements.loadState.disabled = !gameReady;
    }
  }

  function pauseAndDestroyEmulatorFrame() {
    const frame = elements.gameFrame;
    let frameWindow = null;

    try {
      frameWindow = frame.contentWindow;
    } catch (error) {
      console.warn("No se pudo acceder a la ventana del emulador antes de retirarla:", error);
    }

    if (frameWindow) {
      if (typeof frameWindow.EJS_emulator?.pause === "function") {
        try {
          frameWindow.EJS_emulator.pause();
        } catch (error) {
          console.warn("No se pudo pausar el núcleo del emulador:", error);
        }
      }
      if (typeof frameWindow.Module?.pauseMainLoop === "function") {
        try {
          frameWindow.Module.pauseMainLoop();
        } catch (error) {
          console.warn("No se pudo pausar el bucle principal del emulador:", error);
        }
      }
      for (const context of frameWindow.__ejsAudioContexts || []) {
        try {
          const suspended = context.suspend?.();
          suspended?.catch?.(() => {});
        } catch (error) {
          console.warn("No se pudo suspender un AudioContext del emulador:", error);
        }
        try {
          const closed = context.close?.();
          closed?.catch?.(() => {});
        } catch (error) {
          console.warn("No se pudo cerrar un AudioContext del emulador:", error);
        }
      }
      try {
        for (const media of frameWindow.document?.querySelectorAll("audio, video") || []) {
          media.muted = true;
          media.pause();
        }
      } catch (error) {
        console.warn("No se pudo silenciar el contenido multimedia del emulador:", error);
      }
      try {
        frameWindow.__ejsDestroyRuntime?.();
      } catch (error) {
        console.warn("No se pudieron limpiar todos los temporizadores del emulador:", error);
      }
    }

    if (romObjectUrl) {
      URL.revokeObjectURL(romObjectUrl);
      romObjectUrl = null;
    }
    frame.removeAttribute("srcdoc");
    frame.removeAttribute("src");

    const replacement = document.createElement("iframe");
    replacement.className = "game-frame";
    replacement.id = "game-frame";
    replacement.title = "Pantalla del juego";
    replacement.setAttribute("allow", "gamepad; autoplay; fullscreen");
    replacement.setAttribute("referrerpolicy", "no-referrer");
    replacement.tabIndex = 0;
    frame.replaceWith(replacement);
    elements.gameFrame = replacement;
    bindGameFrameFocus();
  }

  function leaveGame() {
    gameLaunchId += 1;
    leavingGame = true;
    gameReady = false;
    currentGame = null;
    window.clearTimeout(loadingTimer);
    pauseAndDestroyEmulatorFrame();
    elements.playView.hidden = true;
    for (const region of backgroundRegions) {
      region.inert = false;
      region.removeAttribute("aria-hidden");
    }
    document.body.classList.remove("is-playing");
    elements.saveState.disabled = true;
    elements.loadState.disabled = true;
    if (screen.orientation?.unlock) screen.orientation.unlock();
    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
    window.setTimeout(() => {
      leavingGame = false;
    }, 100);
    homeGamepadDirection = "";
    homeGamepadLastMoveAt = performance.now();
    homeGamepadActionPressed = readHomeGamepadInput().actionPressed;
    startHomeGamepadLoop();
  }

  function focusGameFrame() {
    if (elements.playView.hidden) return;
    const frame = elements.gameFrame;
    try {
      frame.contentWindow?.focus();
      frame.focus();
      const canvas = frame.contentWindow?.document?.querySelector("canvas");
      if (canvas) {
        canvas.tabIndex = 0;
        canvas.focus({ preventScroll: true });
      }
      frame.contentWindow?.__tomFocusEmulator?.();
    } catch (error) {
      console.warn("No se pudo dar foco al emulador todavía:", error);
    }
  }

  function bindGameFrameFocus() {
    elements.gameFrame.addEventListener("load", () => {
      if (!elements.playView.hidden) {
        window.requestAnimationFrame(focusGameFrame);
      }
    });
  }

  function handleEmulatorMessage(event) {
    if (event.source !== elements.gameFrame.contentWindow || !currentGame) return;
    if (event.data?.type === "tom-emulator-ready") {
      gameReady = true;
      window.clearTimeout(loadingTimer);
      elements.gameLoading.hidden = true;
      elements.gameLoading.classList.remove("is-error");
      elements.saveState.disabled = false;
      elements.loadState.disabled = false;
      focusGameFrame();
      notify("Juego listo. Puedes jugar con la pantalla táctil o un mando.");
    }
    if (event.data?.type === "tom-emulator-error") {
      window.clearTimeout(loadingTimer);
      const message = "No se pudo cargar EmulatorJS. Comprueba la conexión y vuelve a intentarlo.";
      elements.gameLoading.textContent = message;
      elements.gameLoading.classList.add("is-error");
      announceError(message);
    }
    if (event.data?.type === "tom-emulator-exit") leaveGame();
  }

  function toggleToolbar() {
    const collapsed = elements.toolbar.classList.toggle("is-collapsed");
    elements.toolbarToggle.setAttribute("aria-expanded", String(!collapsed));
    const description = elements.toolbarToggle.querySelector(".sr-only");
    description.textContent = collapsed ? "Mostrar controles" : "Ocultar controles";
  }

  function updateGamepadStatus() {
    const pads = readGamepads();
    const connected = pads.some((pad) => pad?.connected);
    document.querySelectorAll("[data-gamepad-badge]").forEach((badge) => {
      badge.classList.toggle("is-connected", connected);
    });
    document.querySelectorAll("[data-gamepad-text]").forEach((label) => {
      label.textContent = connected ? "Mando conectado" : "Sin mando";
    });
  }

  function readGamepads() {
    if (typeof navigator.getGamepads !== "function") return [];
    try {
      return Array.from(navigator.getGamepads.call(navigator) || []);
    } catch (error) {
      if (!gamepadReadFailed) {
        console.warn("No se pudo leer el estado del mando:", error);
        gamepadReadFailed = true;
      }
      return [];
    }
  }

  function readHomeGamepadInput() {
    const pads = readGamepads();
    let horizontal = 0;
    let vertical = 0;
    let dpadLeft = false;
    let dpadRight = false;
    let dpadUp = false;
    let dpadDown = false;
    let actionPressed = false;
    let exitPressed = false;

    for (const pad of pads) {
      if (!pad) continue;
      const axisX = Math.abs(pad.axes?.[0] || 0) > GAMEPAD_DEADZONE ? pad.axes[0] : 0;
      const axisY = Math.abs(pad.axes?.[1] || 0) > GAMEPAD_DEADZONE ? pad.axes[1] : 0;
      if (Math.abs(axisX) > Math.abs(horizontal)) horizontal = axisX;
      if (Math.abs(axisY) > Math.abs(vertical)) vertical = axisY;
      dpadLeft ||= Boolean(pad.buttons?.[14]?.pressed);
      dpadRight ||= Boolean(pad.buttons?.[15]?.pressed);
      dpadUp ||= Boolean(pad.buttons?.[12]?.pressed);
      dpadDown ||= Boolean(pad.buttons?.[13]?.pressed);
      actionPressed ||= Boolean(pad.buttons?.[0]?.pressed);
      exitPressed ||= Boolean(pad.buttons?.[8]?.pressed && pad.buttons?.[9]?.pressed);
    }

    if (dpadLeft) horizontal = -1;
    if (dpadRight) horizontal = 1;
    if (dpadUp) vertical = -1;
    if (dpadDown) vertical = 1;

    let direction = "";
    if (Math.abs(horizontal) >= Math.abs(vertical) && Math.abs(horizontal) > 0) {
      direction = horizontal < 0 ? "left" : "right";
    } else if (Math.abs(vertical) > 0) {
      direction = vertical < 0 ? "up" : "down";
    }
    return { direction, actionPressed, exitPressed };
  }

  function gameGridColumnCount() {
    const cards = [...elements.grid.querySelectorAll(".game-card")];
    if (cards.length < 2) return 1;
    const firstTop = cards[0].offsetTop;
    const firstRow = cards.filter((card) => card.offsetTop === firstTop);
    return Math.max(1, firstRow.length);
  }

  function moveGamepadSelection(direction) {
    const columns = gameGridColumnCount();
    const offsets = {
      left: -1,
      right: 1,
      up: -columns,
      down: columns
    };
    const targetIndex = selectedGameIndex + offsets[direction];
    if (targetIndex < 0 || targetIndex >= games.length) return;
    if (direction === "left" && selectedGameIndex % columns === 0) return;
    if (direction === "right" && selectedGameIndex % columns === columns - 1) return;
    selectGameCard(targetIndex, true);
  }

  function pollHomeGamepads(timestamp) {
    homeGamepadFrame = null;
    if (!elements.playView.hidden) {
      const input = readHomeGamepadInput();
      if (input.exitPressed) {
        if (gamepadExitHoldStartedAt === 0) {
          gamepadExitHoldStartedAt = timestamp;
        } else if (timestamp - gamepadExitHoldStartedAt >= GAMEPAD_EXIT_HOLD_MS) {
          gamepadExitHoldStartedAt = 0;
          leaveGame();
        }
      } else {
        gamepadExitHoldStartedAt = 0;
      }
      startHomeGamepadLoop();
      return;
    }
    gamepadExitHoldStartedAt = 0;

    if (!elements.adultDialog.open && games.length) {
      const input = readHomeGamepadInput();
      if (input.direction !== homeGamepadDirection) {
        homeGamepadDirection = input.direction;
        homeGamepadDirectionStartedAt = timestamp;
        if (input.direction &&
          timestamp - homeGamepadLastMoveAt >= GAMEPAD_DIRECTION_DEBOUNCE_MS) {
          moveGamepadSelection(input.direction);
          homeGamepadLastMoveAt = timestamp;
        }
      } else if (
        input.direction &&
        timestamp - homeGamepadDirectionStartedAt >= GAMEPAD_INITIAL_REPEAT_MS &&
        timestamp - homeGamepadLastMoveAt >= GAMEPAD_REPEAT_MS
      ) {
        moveGamepadSelection(input.direction);
        homeGamepadLastMoveAt = timestamp;
      }

      if (input.actionPressed && !homeGamepadActionPressed) {
        const game = games[selectedGameIndex];
        if (game) launchGame(game.id);
      }
      homeGamepadActionPressed = input.actionPressed;
    } else {
      homeGamepadDirection = "";
      homeGamepadActionPressed = readHomeGamepadInput().actionPressed;
    }

    startHomeGamepadLoop();
  }

  function startHomeGamepadLoop() {
    if (homeGamepadFrame === null) {
      homeGamepadFrame = window.requestAnimationFrame(pollHomeGamepads);
    }
  }

  function stopHomeGamepadLoop() {
    if (homeGamepadFrame !== null) {
      window.cancelAnimationFrame(homeGamepadFrame);
      homeGamepadFrame = null;
    }
  }

  elements.adultLock.addEventListener("pointerdown", startAdultHold);
  elements.adultLock.addEventListener("pointerup", () => cancelAdultHold());
  elements.adultLock.addEventListener("pointercancel", () => cancelAdultHold());
  elements.adultLock.addEventListener("pointerleave", () => cancelAdultHold());
  elements.adultLock.addEventListener("click", (event) => event.preventDefault());
  elements.adultLock.addEventListener("contextmenu", (event) => event.preventDefault());
  elements.closeAdult.addEventListener("click", () => elements.adultDialog.close());
  elements.adultDialog.addEventListener("close", () => {
    resetForm();
    cancelAdultHold();
  });
  elements.form.addEventListener("submit", saveGame);
  elements.form.addEventListener("reset", finishFormReset);
  elements.romFile.addEventListener("change", () => {
    const file = elements.romFile.files[0];
    if (!file) {
      elements.compatibilityNotice.textContent = "";
      return;
    }
    try {
      const detected = detectRom(file);
      if (!elements.title.value.trim()) {
        elements.title.value = file.name.replace(/\.[^.]+$/, "");
      }
      elements.compatibilityNotice.textContent =
        `${detected.consoleName}: núcleo ${detected.core}.`;
      elements.compatibilityNotice.classList.remove("is-error");
    } catch (error) {
      elements.compatibilityNotice.textContent = error.message;
      elements.compatibilityNotice.classList.add("is-error");
    }
  });
  elements.cover.addEventListener("change", () => {
    if (elements.cover.files[0]?.size > MAX_COVER_BYTES) {
      elements.compatibilityNotice.textContent = "La portada supera 5 MB. Elige una imagen más pequeña.";
      elements.compatibilityNotice.classList.add("is-error");
    }
  });
  elements.grid.addEventListener("click", (event) => {
    const button = event.target.closest("[data-game-id]");
    if (button) {
      selectedGameIndex = games.findIndex((game) => game.id === button.dataset.gameId);
      updateSelectedGameCard();
      launchGame(button.dataset.gameId);
    }
  });
  elements.grid.addEventListener("focusin", (event) => {
    const button = event.target.closest("[data-game-id]");
    if (button) {
      selectedGameIndex = games.findIndex((game) => game.id === button.dataset.gameId);
      updateSelectedGameCard();
    }
  });
  elements.manageList.addEventListener("click", (event) => {
    const edit = event.target.closest("[data-edit-game]");
    const remove = event.target.closest("[data-delete-game]");
    if (edit) beginEdit(edit.dataset.editGame);
    if (remove) removeGame(remove.dataset.deleteGame);
  });
  elements.saveState.addEventListener("click", saveCurrentState);
  elements.loadState.addEventListener("click", loadCurrentState);
  elements.exitGame.addEventListener("click", leaveGame);
  elements.toolbarToggle.addEventListener("click", toggleToolbar);
  window.addEventListener("message", handleEmulatorMessage);
  window.addEventListener("gamepadconnected", updateGamepadStatus);
  window.addEventListener("gamepaddisconnected", updateGamepadStatus);
  document.addEventListener("fullscreenchange", () => {
    if (!document.fullscreenElement && currentGame && !leavingGame) leaveGame();
  });
  window.addEventListener("beforeunload", () => {
    pauseAndDestroyEmulatorFrame();
    if (romObjectUrl) URL.revokeObjectURL(romObjectUrl);
    revokeCoverUrls();
  });
  bindGameFrameFocus();

  async function start() {
    try {
      await refreshGames();
    } catch (error) {
      notify(error.message || "No se pudo abrir la biblioteca de juegos.", true);
      announceError(error.message);
    }
    updateGamepadStatus();
    window.setInterval(updateGamepadStatus, 1500);
    startHomeGamepadLoop();

    if ("serviceWorker" in navigator && window.isSecureContext) {
      navigator.serviceWorker.register("./sw.js").catch((error) => {
        console.warn("No se pudo registrar el Service Worker:", error);
      });
    }
  }

  start();
}());
