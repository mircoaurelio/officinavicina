(() => {
  "use strict";

  const all = (selector, root = document) => [...root.querySelectorAll(selector)];
  const one = (selector, root = document) => root.querySelector(selector);
  const labels = { part: "Foto del ricambio", document: "Libretto di circolazione" };
  const files = { part: null, document: null };
  const api = window.officinaApi;
  const pages = { new: "#nuova-richiesta", history: "#richieste", board: "#bacheca", profile: "#profilo", selling: "#in-vendita" };
  const draftChanges = { part: 0, document: 0 };
  const shortDate = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "short" });
  const fullDate = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "long", year: "numeric" });
  const states = {
    analysis: "In verifica",
    ready: "Completata",
    created: "Creata",
  };
  const maxBytes = 10 * 1024 * 1024;
  const imageTypes = ["image/jpeg", "image/png", "image/webp"];
  const mimeByExtension = {
    jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", pdf: "application/pdf",
  };
  let requests = [];
  let requestRevision = 0;
  let saving = false;
  let previousFocus;
  let currentPage;
  let dialog;
  let dialogBody;

  function element(tag, className = "", content) {
    const result = document.createElement(tag);
    if (className) result.className = className;
    if (content !== undefined) result.textContent = content;
    return result;
  }

  const iconPaths = {
    close: "M6 6l12 12M18 6 6 18",
    next: "m9 5 7 7-7 7",
    check: "m5 12 4 4 10-10",
    file: "M6 3h8l5 5v13H6z M14 3v6h5 M9 13h7 M9 17h5",
    photo: "M3 6h4l2-3h6l2 3h4v14H3z M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0",
  };

  function icon(name, className = "") {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const path = document.createElementNS(svg.namespaceURI, "path");
    const attributes = {
      viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
      "stroke-width": "1.7", "stroke-linecap": "round", "stroke-linejoin": "round",
      "aria-hidden": "true", width: "24", height: "24", focusable: "false",
    };
    for (const [key, value] of Object.entries(attributes)) svg.setAttribute(key, value);
    if (className) svg.setAttribute("class", className);
    path.setAttribute("d", iconPaths[name]);
    svg.append(path);
    return svg;
  }

  function image(src) {
    const img = element("img");
    img.src = src;
    img.alt = "";
    return img;
  }

  function fileSize(bytes) {
    if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + " KB";
    return (bytes / (1024 * 1024)).toLocaleString("it-IT", { maximumFractionDigits: 1 }) + " MB";
  }

  function localAttachment(entry) {
    if (!entry) return null;
    const file = entry.file.name === entry.name ? entry.file : new File([entry.file], entry.name, { type: entry.type });
    return { file, name: entry.name, preview: entry.type.startsWith("image/") ? URL.createObjectURL(file) : "" };
  }

  function release(entry) {
    if (entry?.preview) URL.revokeObjectURL(entry.preview);
  }

  function requestWithPreviews(record) {
    if (!record.files) return record;
    return { ...record, files: { part: localAttachment(record.files.part), document: localAttachment(record.files.document) } };
  }

  function saveProblem(error) {
    return error?.name === "QuotaExceededError"
      ? "Lo spazio sul dispositivo è esaurito. Libera spazio e riprova."
      : "Salvataggio non riuscito. Consenti al browser di salvare dati sul dispositivo e riprova.";
  }

  function updateProgress() {
    const count = Object.values(files).filter(Boolean).length;
    all("[data-progress]").forEach(node => {
      node.textContent = count + " di 2";
    });
    all("[data-meter]").forEach(node => { node.dataset.count = count; });
    all("[data-review]").forEach(button => { button.disabled = count < 2 || saving; });
  }

  function drawUpload(root, key) {
    const entry = files[key];
    root.classList.toggle("has-file", Boolean(entry));
    one("[data-empty]", root).hidden = Boolean(entry);
    one("[data-selected]", root).hidden = !entry;
    const thumb = one("[data-thumb]", root);
    if (thumb) {
      thumb.hidden = !entry?.preview;
      if (entry?.preview) thumb.src = entry.preview;
      else thumb.removeAttribute("src");
    }
    const docIcon = one("[data-file-icon]", root);
    if (docIcon) docIcon.hidden = Boolean(entry?.preview);
    const name = one("[data-filename]", root);
    if (name) name.textContent = entry?.name || "";
    const size = one("[data-filesize]", root);
    if (size) size.textContent = entry ? fileSize(entry.file.size) : "";
    updateProgress();
  }

  function showFileError(root, message = "") {
    const error = one("[data-error]", root);
    error.textContent = message;
    error.hidden = !message;
  }

  async function assignFile(root, key, fileList) {
    if (!fileList.length || saving) return;
    if (fileList.length > 1) {
      showFileError(root, "Seleziona un solo file per questo allegato.");
      return;
    }
    const file = fileList[0];
    const extension = file.name.split(".").pop().toLowerCase();
    const type = file.type || mimeByExtension[extension];
    const isImage = imageTypes.includes(type);
    if (!isImage && !(key === "document" && type === "application/pdf")) {
      showFileError(root, key === "part" ? "Scegli una foto JPG, PNG o WebP." : "Scegli un file JPG, PNG, WebP o PDF.");
      return;
    }
    if (!file.size || file.size > maxBytes) {
      showFileError(root, file.size ? "Il file supera il limite di 10 MB." : "Il file è vuoto. Scegli un altro allegato.");
      return;
    }
    const change = ++draftChanges[key];
    release(files[key]);
    files[key] = localAttachment({ file, name: file.name, type });
    showFileError(root);
    drawUpload(root, key);
    one("[data-replace]", root)?.focus({ preventScroll: true });
    try { await api.setDraftAttachment(key, file); }
    catch (error) {
      if (change === draftChanges[key]) showFileError(root, "La bozza non è stata salvata. " + saveProblem(error));
    }
  }

  function configureUpload(root) {
    const key = root.dataset.upload;
    const input = one('input[type="file"]', root);
    const error = one("[data-error]", root);
    error.setAttribute("role", "alert");
    input.addEventListener("change", () => {
      assignFile(root, key, input.files);
      input.value = "";
    });
    for (const button of all("[data-choose], [data-replace]", root)) {
      button.addEventListener("click", event => {
        if (event.target === input) return;
        event.preventDefault();
        input.click();
      });
    }
    one("[data-remove]", root).addEventListener("click", async () => {
      if (saving) return;
      const change = ++draftChanges[key];
      const previous = files[key];
      files[key] = null;
      showFileError(root);
      drawUpload(root, key);
      one("[data-choose]", root).focus();
      try { await api.setDraftAttachment(key, null); }
      catch (error) {
        if (change === draftChanges[key]) {
          files[key] = previous;
          drawUpload(root, key);
          showFileError(root, saveProblem(error));
          return;
        }
      }
      release(previous);
    });
    let dragDepth = 0;
    root.addEventListener("dragenter", event => {
      if (!event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      dragDepth++;
      root.classList.add("is-dragging");
    });
    root.addEventListener("dragover", event => {
      if (!event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
    });
    root.addEventListener("dragleave", () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (!dragDepth) root.classList.remove("is-dragging");
    });
    root.addEventListener("drop", event => {
      if (!event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      dragDepth = 0;
      root.classList.remove("is-dragging");
      assignFile(root, key, event.dataTransfer.files);
    });
    drawUpload(root, key);
  }

  function statusBadge(state) {
    const badge = element("span", "request-status", states[state]);
    badge.dataset.state = state;
    return badge;
  }

  function requestRow(request, compact) {
    const row = element("button", "request-row");
    row.type = "button";
    row.dataset.request = request.id;
    const thumbnail = element("span", "request-thumbnail");
    thumbnail.dataset.kind = request.kind;
    const src = request.files?.part.preview || request.photo;
    thumbnail.append(src ? image(src) : icon("photo"));
    const copy = element("span", "request-copy");
    copy.append(element("strong", "request-title", request.title));
    row.append(thumbnail, copy);
    if (compact) {
      const byline = element("span", "request-byline");
      if (request.vehicle) byline.append(element("span", "request-meta", request.vehicle));
      byline.append(statusBadge(request.state));
      copy.append(byline);
    } else {
      const meta = [request.vehicle, shortDate.format(request.date)].filter(Boolean).join(" · ");
      copy.append(element("span", "request-meta", meta));
      row.append(statusBadge(request.state));
    }
    row.append(icon("next", "request-chevron"));
    row.addEventListener("click", () => showDetails(request));
    return row;
  }

  function renderRequests() {
    for (const list of all("[data-recent-list], [data-history-list]")) {
      const compact = list.hasAttribute("data-recent-list");
      const visible = compact ? requests.slice(0, 3) : requests;
      list.replaceChildren(...visible.map(request => requestRow(request, compact)));
    }
  }

  async function loadRequests() {
    const revision = ++requestRevision;
    const lists = all("[data-recent-list], [data-history-list]");
    for (const list of lists) {
      list.setAttribute("aria-busy", "true");
      if (!requests.length) list.replaceChildren(element("p", "ov-note", "Caricamento delle richieste…"));
    }
    try {
      const records = await api.listRequests();
      if (revision !== requestRevision) return;
      for (const request of requests) Object.values(request.files || {}).forEach(release);
      requests = records.map(requestWithPreviews);
      renderRequests();
    } catch {
      if (revision !== requestRevision) return;
      for (const list of lists) {
        const message = element("p", "ov-note", "Impossibile caricare le richieste su questo dispositivo.");
        message.setAttribute("role", "alert");
        list.replaceChildren(message, action("Riprova", "text-link", loadRequests));
      }
    } finally {
      if (revision === requestRevision) lists.forEach(list => list.removeAttribute("aria-busy"));
    }
  }

  async function restoreDraft() {
    try {
      const draft = await api.getDraft();
      for (const root of all("[data-upload]")) {
        const key = root.dataset.upload;
        if (draftChanges[key] || !draft[key]) continue;
        files[key] = localAttachment(draft[key]);
        drawUpload(root, key);
      }
    } catch {
      // Uploads stay available; a storage error is shown on the next save.
    }
  }

  function showPage(page, moveFocus = false) {
    currentPage = page;
    for (const view of all("[data-page]")) view.hidden = view.dataset.page !== page;
    for (const link of all("[data-nav]")) {
      const active = link.dataset.nav === page;
      link.classList.toggle("active", active);
      if (active) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    if (page === "history" || page === "new") loadRequests();
    document.dispatchEvent(new CustomEvent("officina:navigate", { bubbles: true, detail: { page } }));
    if (moveFocus) {
      const heading = one('[data-page="' + page + '"] h1');
      if (heading) {
        heading.tabIndex = -1;
        heading.focus({ preventScroll: true });
      }
      window.scrollTo({ top: 0, behavior: "instant" });
    }
  }

  function hashPage() {
    if (location.hash.startsWith(pages.board + "/")) return "board";
    return Object.keys(pages).find(page => pages[page] === location.hash) || "new";
  }

  function navigate(page) {
    const hash = pages[page];
    if (!hash) return;
    if (location.hash === hash) showPage(page, true);
    else location.hash = hash;
  }

  function action(label, className, handler) {
    const button = element("button", className, label);
    button.type = "button";
    button.addEventListener("click", handler);
    return button;
  }

  function openDialog(title) {
    if (!dialog.open) previousFocus = document.activeElement;
    const head = element("div", "ov-modal-head");
    const heading = element("h2", "", title);
    heading.id = "ov-modal-title";
    heading.tabIndex = -1;
    const close = action("", "ov-close", () => dialog.close());
    close.setAttribute("aria-label", "Chiudi finestra");
    close.append(icon("close"));
    head.append(heading, close);
    dialogBody.replaceChildren(head);
    if (!dialog.open) dialog.showModal();
    heading.focus({ preventScroll: true });
  }

  function attachmentRow(key, entry) {
    const row = element("div", "ov-attachment");
    const tile = element("span", "ov-preview");
    tile.append(entry.preview ? image(entry.preview) : icon("file"));
    const copy = element("span", "ov-attachment-copy");
    copy.append(element("small", "", labels[key]), element("strong", "", entry.name), element("small", "", fileSize(entry.file.size)));
    row.append(tile, copy);
    return row;
  }

  function footer(...buttons) {
    const actions = element("div", "ov-actions");
    actions.append(...buttons);
    dialogBody.append(actions);
  }

  function showReview() {
    if (!files.part || !files.document) return;
    openDialog("Riepilogo richiesta");
    dialogBody.append(
      element("p", "ov-intro", "Controlla i due allegati prima di confermare."),
      attachmentRow("part", files.part), attachmentRow("document", files.document),
    );
    footer(action("Modifica", "ov-secondary", () => dialog.close()), action("Conferma richiesta", "ov-primary", createRequest));
  }

  async function changeRequest(button, busyLabel, operation) {
    if (saving) return;
    saving = true;
    button.textContent = busyLabel;
    const controls = all("button", dialog);
    controls.forEach(control => { control.disabled = true; });
    dialog.setAttribute("aria-busy", "true");
    updateProgress();
    try {
      return await operation();
    } catch (error) {
      let note = one("[data-save-error]", dialog);
      if (!note) {
        note = element("p", "file-error");
        note.dataset.saveError = "";
        note.setAttribute("role", "alert");
        dialogBody.insertBefore(note, button.parentElement);
      }
      note.textContent = saveProblem(error);
      button.textContent = "Riprova";
      controls.forEach(control => { control.disabled = false; });
      button.focus();
      return;
    } finally {
      saving = false;
      dialog.removeAttribute("aria-busy");
      updateProgress();
    }
  }

  async function createRequest(event) {
    if (!files.part || !files.document) return;
    const record = await changeRequest(event.currentTarget, "Salvataggio…", () =>
      api.createRequest({ part: files.part.file, document: files.document.file })
    );
    if (!record) return;
    const request = requestWithPreviews(record);
    ++requestRevision;
    all("[data-recent-list], [data-history-list]").forEach(list => list.removeAttribute("aria-busy"));
    requests.unshift(request);
    for (const root of all("[data-upload]")) {
      const key = root.dataset.upload;
      ++draftChanges[key];
      release(files[key]);
      files[key] = null;
      showFileError(root);
      drawUpload(root, key);
    }
    renderRequests();
    openDialog("Richiesta creata");
    const check = element("div", "ov-success");
    check.append(icon("check"));
    dialogBody.append(check, element("p", "ov-intro", "La richiesta " + request.id + " e i suoi allegati sono salvati in «Le mie richieste»."));
    footer(action("Le mie richieste", "ov-primary", () => { dialog.close(); navigate("history"); }));
  }

  function showDetails(request) {
    openDialog(request.title);
    const info = element("div", "ov-facts");
    info.append(statusBadge(request.state), element("span", "", fullDate.format(request.date)));
    dialogBody.append(info);
    if (request.photo) {
      const detail = element("div", "ov-sample");
      const photo = image(request.photo);
      photo.alt = request.title + " · " + request.vehicle;
      detail.append(photo, element("strong", "", request.vehicle));
      dialogBody.append(detail);
    } else {
      dialogBody.append(attachmentRow("part", request.files.part), attachmentRow("document", request.files.document));
    }
    const close = action("Chiudi", "ov-primary", () => dialog.close());
    if (request.files) footer(action("Elimina richiesta", "ov-secondary", () => confirmRemoval(request)), close);
    else footer(close);
  }

  function confirmRemoval(request) {
    openDialog("Eliminare la richiesta?");
    dialogBody.append(element("p", "ov-intro", "La richiesta " + request.id + ", la foto del ricambio e il libretto verranno eliminati da questo dispositivo."));
    footer(
      action("Annulla", "ov-secondary", () => showDetails(request)),
      action("Elimina richiesta", "ov-primary", async event => {
        const deleted = await changeRequest(event.currentTarget, "Eliminazione…", async () => {
          await api.removeRequest(request.id);
          return true;
        });
        if (!deleted) return;
        ++requestRevision;
        const removed = requests.find(item => item.id === request.id);
        Object.values(removed?.files || {}).forEach(release);
        requests = requests.filter(item => item.id !== request.id);
        renderRequests();
        openDialog("Richiesta eliminata");
        dialogBody.append(element("p", "ov-intro", "Anche la foto del ricambio e il libretto sono stati rimossi."));
        footer(action("Chiudi", "ov-primary", () => dialog.close()));
      }),
    );
  }

  function showHelp() {
    openDialog("Come funziona");
    const steps = element("ol", "ov-steps");
    for (const [label, text] of [
      ["Fotografa il ricambio", "Inquadra il pezzo per intero. Se è visibile un codice, includilo nella foto."],
      ["Aggiungi il libretto", "Scegli una foto leggibile o un PDF della carta di circolazione."],
      ["Controlla e conferma", "Apri il riepilogo. Dopo la conferma troverai la richiesta nella tua cronologia."],
    ]) {
      const step = element("li");
      step.append(element("strong", "", label), element("p", "", text));
      steps.append(step);
    }
    dialogBody.append(steps, element("p", "ov-note", "La bozza e gli allegati vengono salvati su questo dispositivo."));
    footer(action("Ho capito", "ov-primary", () => dialog.close()));
  }

  function setup() {
    dialog = element("dialog", "ov-modal");
    dialog.setAttribute("aria-labelledby", "ov-modal-title");
    dialogBody = element("div", "ov-modal-body");
    dialog.append(dialogBody);
    document.body.append(dialog);
    dialog.addEventListener("click", event => {
      if (event.target !== dialog || saving) return;
      const box = dialog.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close();
    });
    dialog.addEventListener("cancel", event => { if (saving) event.preventDefault(); });
    dialog.addEventListener("close", () => {
      if (previousFocus?.isConnected && !previousFocus.disabled && previousFocus.getClientRects().length) {
        previousFocus.focus({ preventScroll: true });
      } else if (currentPage === "new") {
        one("[data-choose]")?.focus({ preventScroll: true });
      } else if (currentPage === "history") {
        const heading = one('[data-page="history"] h1');
        heading.tabIndex = -1;
        heading.focus({ preventScroll: true });
      }
    });
    all("[data-upload]").forEach(configureUpload);
    all("[data-review]").forEach(button => button.addEventListener("click", showReview));
    all("[data-help]").forEach(button => button.addEventListener("click", showHelp));
    all("[data-nav]").forEach(button => button.addEventListener("click", event => {
      if (button.tagName === "A" && (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)) return;
      event.preventDefault();
      navigate(button.dataset.nav);
    }));
    window.addEventListener("hashchange", () => {
      showPage(hashPage(), true);
    });
    restoreDraft();
    showPage(hashPage());
    updateProgress();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", setup, { once: true });
  else setup();
})();
