(() => {
  "use strict";

  const root = document.querySelector('[data-page="board"]');
  const api = window.officinaApi;
  const currency = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" });
  let revision = 0;

  function node(tag, className, content) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (content !== undefined) el.textContent = content;
    return el;
  }

  function routeLink(kind, id, className) {
    const link = node("a", className);
    link.href = kind ? "#bacheca/" + kind + "/" + encodeURIComponent(id) : "#bacheca";
    return link;
  }

  function arrow() {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("class", "icon");
    svg.setAttribute("aria-hidden", "true");
    const use = document.createElementNS(ns, "use");
    use.setAttribute("href", "#arrow");
    svg.append(use);
    return svg;
  }

  function backLink() {
    const link = routeLink(null, null, "board-back");
    link.dataset.marketBack = "";
    link.append(arrow(), "Bacheca");
    return link;
  }

  function photograph(item, detail = false) {
    const img = node("img", detail ? "board-detail-photo" : "board-card-photo");
    img.src = item.photo;
    img.alt = detail ? item.title + " · " + item.vehicle : "";
    img.decoding = "async";
    return img;
  }

  function listingGrid(items, titleTag, featureFirst = false) {
    const grid = node("ul", "board-grid");
    for (const item of items) {
      const li = node("li");
      const link = routeLink("annuncio", item.id, "board-card");
      link.dataset.marketListing = item.id;
      const copy = node("div", "board-card-copy");
      const title = node(titleTag, "board-card-title", item.title);
      const vehicle = node("p", "ac-car", item.vehicle);
      const amount = node("strong", "board-card-price", currency.format(item.price));
      copy.append(title, vehicle, amount);
      link.append(photograph(item), copy);
      li.append(link);
      grid.append(li);
    }
    if (featureFirst && items.length >= 4) grid.firstElementChild.classList.add("board-featured");
    return grid;
  }

  function countText(number) {
    return number === 1 ? "1 ricambio disponibile" : number + " ricambi disponibili";
  }

  function marketIndex(items) {
    const head = node("header", "ac-heading board-heading");
    head.append(node("h1", "", "Bacheca ricambi"));
    if (items.length) head.append(node("p", "board-count", countText(items.length)));
    return [head, items.length ? listingGrid(items, "h2", true) : node("p", "ac-empty", "Al momento non ci sono ricambi in vendita.")];
  }

  function initials(seller) {
    const words = seller.displayName.trim().split(/\s+/);
    const text = (words[0].slice(0, 1) + (words.length > 1 ? words[words.length - 1].slice(0, 1) : "")).toLocaleUpperCase("it-IT");
    const avatar = node("span", "ac-avatar", text);
    avatar.setAttribute("aria-hidden", "true");
    return avatar;
  }

  function sellerLink(seller) {
    const link = routeLink("venditore", seller.id, "board-seller-link");
    link.dataset.marketSeller = seller.id;
    const summary = node("span", "board-seller-summary");
    const name = node("strong", "", seller.displayName);
    const city = node("span", "", seller.city);
    summary.append(name, city);
    const action = node("span", "board-seller-action", "Vedi profilo");
    action.append(arrow());
    link.append(initials(seller), summary, action);
    return link;
  }

  function feature(label, value) {
    const pair = node("div");
    pair.append(node("dt", "", label), node("dd", "", value));
    return pair;
  }

  function listingDetail(item, seller) {
    const article = node("article", "board-detail");
    const info = node("div", "board-detail-info");
    const amount = node("strong", "board-detail-price", currency.format(item.price));
    amount.dataset.marketPrice = "";
    const specs = node("dl", "board-specs");
    specs.append(feature("Veicolo", item.vehicle), feature("Condizione", item.condition));
    info.append(node("h1", "", item.title), amount, specs, node("p", "ac-description", item.description));
    const sellerSection = node("section", "board-seller-section");
    sellerSection.append(node("h2", "", "Venditore"), seller ? sellerLink(seller) : node("p", "", "Profilo non disponibile."));
    info.append(sellerSection);
    article.append(photograph(item, true), info);
    return [backLink(), article];
  }

  function sellerProfile(seller, items) {
    const header = node("header", "board-profile");
    const identity = node("div", "ac-identity");
    const text = node("div");
    text.append(node("h1", "", seller.displayName), node("p", "ac-city", seller.city));
    identity.append(initials(seller), text);
    header.append(identity);
    if (seller.bio) header.append(node("p", "ac-bio", seller.bio));
    const title = node("h2", "board-profile-list-title", "Ricambi in vendita");
    const collection = items.length ? listingGrid(items, "h3") : node("p", "ac-empty", "Questo venditore non ha ricambi in vendita.");
    return [backLink(), header, title, collection];
  }

  function unavailable(message) {
    return [backLink(), node("h1", "board-state-title", message)];
  }

  async function routeContent(hash) {
    if (hash === "#bacheca" || hash === "#bacheca/") {
      return marketIndex(await api.listMarketListings());
    }
    const match = /^#bacheca\/(annuncio|venditore)\/([^/]+)$/.exec(hash);
    if (!match) return unavailable("Pagina non disponibile");
    let id;
    try { id = decodeURIComponent(match[2]); } catch { return unavailable("Indirizzo non valido"); }
    if (match[1] === "annuncio") {
      const item = await api.getMarketListing(id);
      if (!item) return unavailable("Annuncio non disponibile");
      return listingDetail(item, await api.getMarketSeller(item.sellerId));
    }
    const [seller, items] = await Promise.all([api.getMarketSeller(id), api.listMarketListings(id)]);
    return seller ? sellerProfile(seller, items) : unavailable("Venditore non disponibile");
  }

  async function loadPage() {
    const current = ++revision;
    const hash = location.hash;
    const focusOrigin = document.activeElement;
    root.setAttribute("aria-busy", "true");
    const pending = node("p", "ac-loading", "Caricamento…");
    pending.setAttribute("role", "status");
    root.replaceChildren(pending);
    try {
      const content = await routeContent(hash);
      if (current !== revision || location.hash !== hash) return;
      root.replaceChildren(...content);
      const heading = root.querySelector("h1");
      if (document.activeElement === focusOrigin || document.activeElement === document.body) {
        heading.tabIndex = -1;
        heading.focus({ preventScroll: true });
      }
    } catch {
      if (current !== revision || location.hash !== hash) return;
      const error = node("div", "ac-empty");
      const message = node("p", "", "Impossibile caricare questa pagina.");
      message.setAttribute("role", "alert");
      const retry = node("button", "ac-secondary", "Riprova");
      retry.type = "button";
      retry.addEventListener("click", loadPage);
      error.append(message, retry);
      root.replaceChildren(error);
    } finally {
      if (current === revision) root.removeAttribute("aria-busy");
    }
  }

  document.addEventListener("officina:navigate", event => {
    if (event.detail.page === "board") {
      loadPage();
    } else {
      ++revision;
      root.removeAttribute("aria-busy");
    }
  });
})();
