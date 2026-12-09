(() => {
  "use strict";

  const api = window.officinaApi;
  const targets = {
    profile: document.querySelector('[data-page="profile"]'),
    selling: document.querySelector('[data-page="selling"]'),
  };
  const escape = value => String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
  const price = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" });
  const drawings = {
    plus: "M12 5v14M5 12h14",
    edit: "m14.5 5.5 4 4M4 20l4.8-.9L20 7.9a2 2 0 0 0 0-2.8l-1.1-1.1a2 2 0 0 0-2.8 0L4.9 15.2 4 20Z",
    bag: "M4 8h16l-1 12H5L4 8Zm4 0V6a4 4 0 0 1 8 0v2",
    arrow: "M5 12h14m-6-6 6 6-6 6",
    pin: "M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0ZM14 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0",
    cross: "m6 6 12 12M18 6 6 18",
    camera: "M3 7h4l2-3h6l2 3h4v13H3V7Zm13 6a4 4 0 1 1-8 0 4 4 0 0 1 8 0",
  };
  const icon = name => '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="' + drawings[name] + '"/></svg>';
  const badge = item => '<span class="ac-badge ' + (item.status === "sold" ? "ac-sold" : "") + '">' +
    (item.status === "sold" ? "Venduto" : "In vendita") + '</span>';
  let page;
  let loadId = 0;
  let listings = [];
  let profile;
  let busy = false;
  let noticeTimer;
  const pageUrls = [];
  const dialogUrls = [];
  const modal = document.createElement("dialog");
  modal.className = "ac-dialog";
  modal.setAttribute("aria-labelledby", "ac-dialog-title");
  document.body.append(modal);
  const notice = document.createElement("div");
  notice.className = "ac-notice";
  notice.setAttribute("role", "status");
  document.body.append(notice);

  function notify(message) {
    clearTimeout(noticeTimer);
    notice.textContent = message;
    noticeTimer = setTimeout(() => { notice.textContent = ""; }, 4200);
  }

  function clearUrls(collection) {
    collection.splice(0).forEach(url => URL.revokeObjectURL(url));
  }

  function photoUrl(photo, collection) {
    if (photo instanceof Blob) {
      const url = URL.createObjectURL(photo);
      collection.push(url);
      return url;
    }
    return typeof photo === "string" ? photo : "";
  }

  function showModal(title, content) {
    clearUrls(dialogUrls);
    modal.innerHTML = '<header class="ac-dialog-head"><h2 id="ac-dialog-title" tabindex="-1">' + escape(title) +
      '</h2><button class="ac-close" type="button" aria-label="Chiudi">' + icon("cross") +
      '</button></header><div class="ac-dialog-content"></div>';
    modal.querySelector(".ac-dialog-content").innerHTML = typeof content === "function" ? content() : content;
    modal.querySelector(".ac-close").onclick = () => { if (!busy) modal.close(); };
    if (!modal.open) modal.showModal();
    modal.querySelector("h2").focus({ preventScroll: true });
    modal.scrollTop = 0;
  }

  modal.addEventListener("close", () => { if (!modal.open) clearUrls(dialogUrls); });
  modal.addEventListener("cancel", event => { if (busy) event.preventDefault(); });
  modal.addEventListener("click", event => {
    if (event.target !== modal || busy) return;
    const box = modal.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) modal.close();
  });

  function header(title, action = "") {
    return '<div class="ac-heading"><h1>' + title + '</h1>' + action + '</div>';
  }

  function renderProfile(root) {
    const name = profile.displayName || "Il mio profilo";
    const words = name.trim().split(/\s+/);
    const initials = [...words[0]].slice(0, 1).concat(words.length > 1 ? [...words.at(-1)].slice(0, 1) : []).join("").toLocaleUpperCase("it-IT");
    const total = listings.length;
    const available = listings.filter(item => item.status !== "sold").length;
    const featured = listings.filter(item => item.status !== "sold").slice(0, 2);
    const preview = featured.map(item => '<span class="ac-profile-piece"><img alt="" src="' +
      escape(photoUrl(item.photo, pageUrls)) + '"><span><strong>' + escape(item.title) +
      '</strong><small>' + price.format(item.price) + '</small></span></span>').join("");
    root.innerHTML = header("Il mio profilo") +
      '<div class="ac-profile-grid"><article class="ac-profile-card"><div class="ac-identity"><span class="ac-avatar" aria-hidden="true">' + escape(initials) +
      '</span><div><h2>' + escape(name) + '</h2>' +
      (profile.city ? '<p class="ac-city">' + icon("pin") + escape(profile.city) + '</p>' : '') + '</div></div>' +
      (profile.bio ? '<p class="ac-bio">' + escape(profile.bio) + '</p>' : '') +
      '<button class="ac-secondary" type="button" data-edit-profile>' + icon("edit") + 'Modifica profilo</button></article>' +
      '<a class="ac-profile-sales" href="#in-vendita"><span class="ac-sale-icon">' + icon("bag") + '</span>' +
      '<h2>I miei annunci</h2><p>' + (total ? (available === 1 ? "1 in vendita" : available + " in vendita") + ' · ' +
      (total - available === 1 ? "1 venduto" : (total - available) + " venduti") : "Nessun annuncio pubblicato") +
      '</p>' + (preview ? '<span class="ac-profile-preview">' + preview + '</span>' : '') +
      '<span class="ac-sale-link">Gestisci annunci ' + icon("arrow") + '</span></a></div>';
    root.querySelector("[data-edit-profile]").onclick = editProfile;
  }

  function renderSelling(root) {
    root.innerHTML = header("I miei annunci", '<button type="button" class="primary-button" data-new-listing>' + icon("plus") + 'Nuovo annuncio</button>') +
      (listings.length ? '<div class="ac-listings">' + listings.map((item, index) =>
        '<button type="button" class="ac-listing" data-open-listing="' + index + '"><span class="ac-listing-photo"><img alt="" src="' +
        escape(photoUrl(item.photo, pageUrls)) + '">' + badge(item) + '</span><span class="ac-listing-copy"><strong>' + escape(item.title) +
        '</strong><span class="ac-car">' + escape(item.vehicle) + '</span><span class="ac-listing-price">' + price.format(item.price) +
        '</span></span></button>').join("") + '</div>' :
        '<div class="ac-empty"><span class="ac-sale-icon">' + icon("bag") + '</span><h2>Nessun annuncio</h2><p>Pubblica il tuo primo ricambio con una foto e il prezzo.</p></div>');
    root.querySelector("[data-new-listing]").onclick = () => editListing();
    root.querySelectorAll("[data-open-listing]").forEach(button => {
      button.onclick = () => showListing(listings[Number(button.dataset.openListing)]);
    });
  }

  async function loadPage(next) {
    const revision = ++loadId;
    page = next;
    clearUrls(pageUrls);
    const root = targets[page];
    if (!root) return;
    root.setAttribute("aria-busy", "true");
    root.innerHTML = '<p class="ac-loading" role="status">Caricamento…</p>';
    try {
      const [items, user] = await Promise.all([api.listListings(), next === "profile" ? api.getProfile() : null]);
      if (revision !== loadId) return;
      listings = items;
      if (next === "profile") {
        profile = user;
        renderProfile(root);
      } else {
        renderSelling(root);
      }
    } catch {
      if (revision !== loadId) return;
      root.innerHTML = '<div class="ac-empty"><p role="alert">Caricamento non riuscito.</p><button class="ac-secondary" type="button">Riprova</button></div>';
      root.querySelector("button").onclick = () => loadPage(next);
    } finally {
      if (revision === loadId) root.removeAttribute("aria-busy");
    }
  }

  const errorLine = '<p class="ac-error" role="alert"></p>';

  async function saveAction(operation, message) {
    if (busy) return;
    busy = true;
    modal.setAttribute("aria-busy", "true");
    const controls = [...modal.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)')];
    controls.forEach(control => { control.disabled = true; });
    try {
      await operation();
      if (modal.open) modal.close();
      notify(message);
      await loadPage(page);
    } catch (error) {
      const box = modal.querySelector(".ac-error");
      if (box) box.textContent = error?.name === "QuotaExceededError" ? "Memoria insufficiente. Prova con una foto più piccola." :
        "Salvataggio non riuscito. Riprova.";
    } finally {
      busy = false;
      modal.removeAttribute("aria-busy");
      controls.forEach(control => { control.disabled = false; });
    }
  }

  function validateText(form) {
    for (const field of form.querySelectorAll("input[required]:not([type]),textarea[required]")) {
      field.value = field.value.trim();
    }
    return form.reportValidity();
  }

  function editProfile() {
    showModal("Modifica profilo", '<form class="ac-form"><label>Nome<input name="displayName" required maxlength="80" autocomplete="name" value="' +
      escape(profile.displayName) + '"></label><label>Città<input name="city" maxlength="80" autocomplete="address-level2" value="' + escape(profile.city) +
      '"></label><label>Biografia<textarea name="bio" maxlength="400" rows="3">' + escape(profile.bio) + '</textarea></label>' + errorLine +
      '<button class="primary-button" type="submit">Salva profilo</button></form>');
    modal.querySelector("form").onsubmit = event => {
      event.preventDefault();
      const form = event.currentTarget;
      if (!validateText(form)) return;
      const data = Object.fromEntries(new FormData(form));
      saveAction(() => api.updateProfile(data), "Profilo aggiornato.");
    };
  }

  function showListing(item) {
    showModal(item.title, () => '<img class="ac-detail-photo" src="' + escape(photoUrl(item.photo, dialogUrls)) + '" alt="' + escape(item.title) + '">' +
      '<div class="ac-detail-price"><strong>' + price.format(item.price) + '</strong>' + badge(item) + '</div>' +
      '<dl class="ac-specs"><div><dt>Veicolo</dt><dd>' + escape(item.vehicle) + '</dd></div><div><dt>Condizione</dt><dd>' + escape(item.condition) +
      '</dd></div></dl><p class="ac-description">' + escape(item.description) + '</p>' + errorLine +
      '<div class="ac-controls"><button type="button" class="primary-button" data-edit-listing>' + icon("edit") + 'Modifica annuncio</button>' +
      '<button type="button" class="ac-secondary" data-change-status>' + (item.status === "sold" ? "Rimetti in vendita" : "Segna come venduto") +
      '</button><button type="button" class="ac-delete" data-remove-listing>Elimina annuncio</button></div>');
    modal.querySelector("[data-edit-listing]").onclick = () => editListing(item);
    modal.querySelector("[data-change-status]").onclick = () => {
      const status = item.status === "sold" ? "available" : "sold";
      saveAction(() => api.saveListing({ ...item, status }), status === "sold" ? "Ricambio segnato come venduto." : "Ricambio di nuovo in vendita.");
    };
    modal.querySelector("[data-remove-listing]").onclick = () => {
      showModal("Eliminare l’annuncio?", '<p class="ac-description">«' + escape(item.title) + '» verrà rimosso dai tuoi annunci.</p>' + errorLine +
        '<div class="ac-controls"><button class="ac-secondary" type="button" data-cancel>Annulla</button>' +
        '<button class="ac-confirm-delete" type="button" data-confirm>Elimina annuncio</button></div>');
      modal.querySelector("[data-cancel]").onclick = () => showListing(item);
      modal.querySelector("[data-confirm]").onclick = () => saveAction(() => api.removeListing(item.id), "Annuncio eliminato.");
    };
  }

  function editListing(item = {}) {
    let photo = item.photo;
    let checking = false;
    let checkId = 0;
    const conditions = [...new Set(["Usato", "Nuovo", "Ricondizionato", item.condition].filter(Boolean))];
    showModal(item.id ? "Modifica annuncio" : "Nuovo annuncio", () =>
      '<form class="ac-form"><div class="ac-photo-row"><span class="ac-photo-preview">' + icon("camera") +
      '<img alt="Anteprima del ricambio"' + (photo ? ' src="' + escape(photoUrl(photo, dialogUrls)) + '"' : ' hidden') + '></span>' +
      '<div><input hidden type="file" name="photo" aria-label="Foto del ricambio" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp">' +
      '<button class="ac-secondary" type="button" data-choose-photo>' + (photo ? "Sostituisci foto" : "Carica foto") + '</button>' +
      '<small>JPG, PNG o WebP · Max 10 MB</small></div></div><p class="ac-error" data-photo-error role="alert"></p>' +
      '<label>Titolo<input name="title" maxlength="100" required placeholder="Es. Faro anteriore destro" value="' + escape(item.title) +
      '"></label><label>Veicolo<input name="vehicle" maxlength="100" required placeholder="Marca e modello" value="' + escape(item.vehicle) +
      '"></label><div class="ac-form-pair"><label>Prezzo (€)<input type="number" step="0.01" min="0" required name="price" inputmode="decimal" value="' +
      escape(item.price) + '"></label><label>Condizione<select name="condition">' + conditions.map(condition =>
        '<option' + (condition === item.condition ? " selected" : "") + '>' + escape(condition) + '</option>').join("") +
      '</select></label></div><label>Descrizione<textarea rows="3" name="description" maxlength="1800" required>' + escape(item.description) +
      '</textarea></label>' + errorLine + '<button class="primary-button" type="submit">' + (item.id ? "Salva modifiche" : "Pubblica annuncio") + '</button></form>');
    const form = modal.querySelector("form");
    const fileInput = form.elements.photo;
    const choose = form.querySelector("[data-choose-photo]");
    const photoError = form.querySelector("[data-photo-error]");
    const preview = form.querySelector(".ac-photo-preview img");
    const submit = form.querySelector('[type="submit"]');
    choose.onclick = () => fileInput.click();
    fileInput.onchange = async () => {
      const file = fileInput.files[0];
      fileInput.value = "";
      if (!file) return;
      const token = ++checkId;
      checking = false;
      submit.disabled = false;
      photoError.textContent = "";
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || !file.size || file.size > 10 * 1024 * 1024) {
        photoError.textContent = "Scegli una foto JPG, PNG o WebP fino a 10 MB.";
        return;
      }
      checking = true;
      submit.disabled = true;
      const temporary = URL.createObjectURL(file);
      const testImage = new Image();
      testImage.src = temporary;
      try {
        await testImage.decode();
        if (token !== checkId || !form.isConnected || !modal.open) return;
        clearUrls(dialogUrls);
        photo = file;
        preview.src = photoUrl(file, dialogUrls);
        preview.hidden = false;
        choose.textContent = "Sostituisci foto";
      } catch {
        if (token === checkId) photoError.textContent = "Impossibile leggere la foto. Scegli un altro file.";
      } finally {
        URL.revokeObjectURL(temporary);
        if (token === checkId) {
          checking = false;
          submit.disabled = false;
        }
      }
    };
    form.onsubmit = event => {
      event.preventDefault();
      if (checking || !validateText(form)) return;
      if (!photo) {
        photoError.textContent = "Aggiungi una foto del ricambio.";
        choose.focus();
        return;
      }
      const data = Object.fromEntries(new FormData(form));
      const updated = { ...item, ...data, photo, price: form.elements.price.valueAsNumber, status: item.status || "available" };
      saveAction(() => api.saveListing(updated), item.id ? "Annuncio aggiornato." : "Annuncio pubblicato.");
    };
  }

  document.addEventListener("officina:navigate", event => {
    if (modal.open) modal.close();
    loadPage(event.detail.page);
  });
})();
