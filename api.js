(() => {
  "use strict";

  const databaseName = "officinavicina";
  const profileKey = "account";
  const maxFileSize = 10 * 1024 * 1024;
  const imageTypes = ["image/jpeg", "image/png", "image/webp"];
  const commonTypes = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", pdf: "application/pdf" };
  const parts = [
    { kind: "brake", title: "Freno a disco", vehicle: "Ferrari F430 Challenge", photo: "assets/freno-f430.webp", price: 520, condition: "Usato", description: "Gruppo freno anteriore con disco e pinza. Disponibile per visione e ritiro a Torino." },
    { kind: "headlight", title: "Faro anteriore", vehicle: "Fiat 500 classica", photo: "assets/faro-fiat-500.webp", price: 85, condition: "Usato", description: "Faro rotondo con cornice cromata per Fiat 500 classica. Vetro integro." },
    { kind: "engine", title: "Motore bialbero", vehicle: "Alfa Romeo Giulia Sprint Speciale", photo: "assets/motore-giulia-ss.webp", price: 3400, condition: "Usato", description: "Motore bialbero per Giulia Sprint Speciale, con carburatori. Ritiro in officina." },
  ];
  const marketSellers = [
    { id: "seller-lucia", displayName: "Lucia Bernardi", city: "Bologna", bio: "Restauro auto italiane d’epoca. Conservo le finiture originali e i ricambi avanzati dai miei lavori." },
    { id: "seller-paolo", displayName: "Paolo Moretti", city: "Modena", bio: "Mi occupo di meccanica sportiva e di motori bialbero. Puoi vedere i miei ricambi di persona a Modena." },
  ];
  const marketListings = [
    {
      id: "market-cerchio-giulia", sellerId: "seller-paolo", title: "Cerchio in lega",
      vehicle: "Alfa Romeo Giulia Quadrifoglio", price: 280, condition: "Usato", photo: "assets/cerchio-giulia.webp",
      description: "Cerchio singolo per Giulia Quadrifoglio. Il prezzo riguarda il cerchio senza pneumatico. Disponibile per il ritiro a Modena.",
    },
    {
      id: "market-volante-500", sellerId: "seller-lucia", title: "Volante",
      vehicle: "Fiat 500 (312)", price: 90, condition: "Usato", photo: "assets/volante-fiat-500.webp",
      description: "Volante per Fiat 500 serie 312, con normali tracce d’uso sull’impugnatura. Ritiro a Bologna.",
    },
    {
      id: "market-cornice-500", sellerId: "seller-lucia", title: "Cornice cromata del faro",
      vehicle: "Fiat 500 classica", price: 32, condition: "Usato", photo: "assets/faro-fiat-500.webp",
      description: "Cornice per il proiettore anteriore rotondo. La cromatura presenta piccoli segni del tempo. Il prezzo è per la sola cornice.",
    },
    {
      id: "market-pinza-f430", sellerId: "seller-paolo", title: "Pinza freno",
      vehicle: "Ferrari F430 Challenge", price: 460, condition: "Usato", photo: "assets/freno-f430.webp",
      description: "Pinza usata con scritta Ferrari, fotografata montata sul disco. L’annuncio riguarda la sola pinza. Disponibile per il ritiro a Modena.",
    },
    {
      id: "market-coperchio-giulia", sellerId: "seller-paolo", title: "Coperchio punterie",
      vehicle: "Alfa Romeo Giulia Sprint Speciale", price: 165, condition: "Usato", photo: "assets/motore-giulia-ss.webp",
      description: "Coperchio in alluminio del motore bialbero. La foto mostra il pezzo nel vano motore. Ritiro in officina su appuntamento.",
    },
  ];
  let connection;

  function seed(db) {
    const profiles = db.createObjectStore("profiles");
    const requests = db.createObjectStore("requests", { keyPath: "id", autoIncrement: true });
    const listings = db.createObjectStore("listings", { keyPath: "id" });
    db.createObjectStore("draft");
    profiles.put({ displayName: "Andrea Riva", city: "Torino", bio: "Appassionato di auto italiane e ricambi d’epoca." }, profileKey);
    parts.forEach(({ kind, title, vehicle, photo, price, condition, description }, index) => {
      const date = new Date();
      date.setDate(date.getDate() - [1, 3, 6][index]);
      requests.add({ id: 103 - index, kind, title, vehicle, photo, state: index ? "ready" : "analysis", date });
      listings.add({ id: kind, title, vehicle, photo, price, condition, description, status: index === 2 ? "sold" : "available", createdAt: date.getTime() });
    });
  }

  function database() {
    if (!connection) {
      connection = new Promise((resolve, reject) => {
        const opening = indexedDB.open(databaseName, 1);
        let blocked = false;
        opening.onupgradeneeded = () => seed(opening.result);
        opening.onerror = () => reject(opening.error);
        opening.onblocked = () => {
          blocked = true;
          reject(new Error("Chiudi le altre schede di OfficinaVicina e riprova."));
        };
        opening.onsuccess = () => {
          const db = opening.result;
          if (blocked) { db.close(); return; }
          db.onversionchange = () => { db.close(); connection = undefined; };
          db.onclose = () => { connection = undefined; };
          resolve(db);
        };
      }).catch(error => { connection = undefined; throw error; });
    }
    return connection;
  }

  async function transaction(stores, mode, work) {
    const db = await database();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(stores, mode);
      let result;
      let failure;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(failure || tx.error || new Error("Salvataggio interrotto."));
      const finish = value => { result = value; };
      const abort = error => { failure = error; tx.abort(); };
      try { work(tx, finish, abort); } catch (error) { abort(error); }
    });
  }

  function read(storeName, key) {
    return transaction(storeName, "readonly", (tx, finish) => {
      const store = tx.objectStore(storeName);
      const request = key === undefined ? store.getAll() : store.get(key);
      request.onsuccess = () => finish(request.result);
    });
  }

  function textField(value, label) {
    const text = typeof value === "string" ? value.trim() : "";
    if (!text) throw new Error("Inserisci " + label + ".");
    return text;
  }

  function attachment(file, key) {
    if (!(file instanceof Blob) || !file.size || file.size > maxFileSize) throw new Error("Scegli un file valido fino a 10 MB.");
    const name = file.name || (key === "document" ? "Libretto" : "Foto");
    const type = file.type || commonTypes[name.split(".").pop().toLowerCase()];
    if (!imageTypes.includes(type) && !(key === "document" && type === "application/pdf")) {
      throw new Error(key === "document" ? "Scegli un’immagine o un PDF." : "Scegli una foto JPG, PNG o WebP.");
    }
    return { file, name, type };
  }

  async function updateProfile(data) {
    const displayName = textField(data.displayName, "il tuo nome");
    const profile = { displayName, city: (data.city || "").trim(), bio: (data.bio || "").trim() };
    await transaction("profiles", "readwrite", tx => tx.objectStore("profiles").put(profile, profileKey));
    return profile;
  }

  async function saveListing(data) {
    const title = textField(data.title, "il nome del ricambio");
    const vehicle = textField(data.vehicle, "il veicolo compatibile");
    const condition = textField(data.condition, "la condizione del ricambio");
    if (typeof data.price !== "number" || !Number.isFinite(data.price) || data.price < 0) throw new Error("Inserisci un prezzo valido.");
    if (!["available", "sold"].includes(data.status)) throw new Error("Seleziona lo stato dell’annuncio.");
    if (data.photo instanceof Blob) attachment(data.photo, "part");
    else if (!parts.some(part => part.photo === data.photo)) throw new Error("Aggiungi una foto del ricambio.");
    const fields = { title, vehicle, price: data.price, condition, description: (data.description || "").trim(), photo: data.photo, status: data.status };
    return transaction("listings", "readwrite", (tx, finish, abort) => {
      const store = tx.objectStore("listings");
      if (!data.id) {
        const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join("");
        const record = { ...fields, id, createdAt: Date.now() };
        store.add(record);
        finish(record);
        return;
      }
      const current = store.get(data.id);
      current.onsuccess = () => {
        if (!current.result) { abort(new Error("L’annuncio è già stato eliminato.")); return; }
        const record = { ...current.result, ...fields };
        store.put(record);
        finish(record);
      };
    });
  }

  async function listRequests() {
    const records = await read("requests");
    return records.sort((a, b) => b.id - a.id).map(record => ({ ...record, title: record.title || "Richiesta " + record.id }));
  }

  async function createRequest({ part, document }) {
    const files = { part: attachment(part, "part"), document: attachment(document, "document") };
    return transaction(["requests", "draft"], "readwrite", (tx, finish) => {
      const record = { date: new Date(), state: "created", kind: "photo", files };
      const added = tx.objectStore("requests").add(record);
      tx.objectStore("draft").clear();
      added.onsuccess = () => finish({ ...record, id: added.result, title: "Richiesta " + added.result });
    });
  }

  async function setDraftAttachment(key, file) {
    if (key !== "part" && key !== "document") throw new Error("Allegato sconosciuto.");
    const value = file ? attachment(file, key) : null;
    await transaction("draft", "readwrite", tx => {
      const store = tx.objectStore("draft");
      if (value) store.put(value, key);
      else store.delete(key);
    });
  }

  async function listMarketListings(sellerId) {
    const records = sellerId === undefined ? marketListings : marketListings.filter(item => item.sellerId === sellerId);
    return records.map(item => ({ ...item }));
  }

  async function getMarketRecord(records, id) {
    const record = records.find(item => item.id === id);
    return record ? { ...record } : null;
  }

  window.officinaApi = Object.freeze({
    listMarketListings,
    getMarketListing: id => getMarketRecord(marketListings, id),
    getMarketSeller: id => getMarketRecord(marketSellers, id),
    getProfile: () => read("profiles", profileKey),
    updateProfile,
    listListings: async () => (await read("listings")).sort((a, b) => b.createdAt - a.createdAt),
    saveListing,
    removeListing: id => transaction("listings", "readwrite", tx => tx.objectStore("listings").delete(id)),
    listRequests, createRequest,
    removeRequest: id => transaction("requests", "readwrite", tx => tx.objectStore("requests").delete(id)),
    getDraft: () => transaction("draft", "readonly", (tx, finish) => {
      const store = tx.objectStore("draft");
      const part = store.get("part");
      const document = store.get("document");
      document.onsuccess = () => finish({ part: part.result, document: document.result });
    }),
    setDraftAttachment,
  });
})();
