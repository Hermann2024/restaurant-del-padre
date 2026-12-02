(() => {
  const TYPE_LABEL = {
    emporter: "À emporter",
    livraison: "Livraison",
    surplace: "Sur place",
  };
  const STATUS_LABEL = {
    nouvelle: "Nouvelle",
    preparation: "En préparation",
    pret: "Prête",
    termine: "Terminée",
    annule: "Annulée",
  };

  const TOKEN_KEY = "odp_kitchen_token";
  const lockScreen = document.getElementById("lockScreen");
  const kitchenApp = document.getElementById("kitchenApp");
  const lockForm = document.getElementById("lockForm");
  const lockError = document.getElementById("lockError");
  const pinInput = document.getElementById("pinInput");
  const board = document.getElementById("board");
  const liveDot = document.getElementById("liveDot");
  const clock = document.getElementById("clock");
  const logoutBtn = document.getElementById("logoutBtn");

  const seen = new Set();
  let orders = [];
  let es = null;
  let clockTimer = null;
  let pollTimer = null;

  function getToken() {
    return sessionStorage.getItem(TOKEN_KEY) || "";
  }

  function setToken(token) {
    sessionStorage.setItem(TOKEN_KEY, token);
  }

  function clearToken() {
    sessionStorage.removeItem(TOKEN_KEY);
  }

  function authHeaders() {
    return {
      "Content-Type": "application/json",
      Authorization: `Bearer ${getToken()}`,
    };
  }

  function money(n) {
    return `${Number(n).toFixed(n % 1 ? 2 : 0).replace(".", ",")}€`;
  }

  function timeAgo(ts) {
    const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (s < 60) return `${s}s`;
    const m = Math.floor(s / 60);
    if (m < 60) return `${m} min`;
    return `${Math.floor(m / 60)} h`;
  }

  function beep() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.connect(g);
      g.connect(ctx.destination);
      o.frequency.value = 880;
      g.gain.value = 0.04;
      o.start();
      setTimeout(() => {
        o.stop();
        ctx.close();
      }, 180);
    } catch (_) {}
  }

  function nextActions(status) {
    if (status === "nouvelle") {
      return [
        { status: "preparation", label: "En préparation", cls: "btn-warn" },
        { status: "annule", label: "Annuler", cls: "btn-ghost" },
      ];
    }
    if (status === "preparation") {
      return [
        { status: "pret", label: "Prête", cls: "btn-ok" },
        { status: "annule", label: "Annuler", cls: "btn-ghost" },
      ];
    }
    if (status === "pret") {
      return [{ status: "termine", label: "Terminée", cls: "btn-ghost" }];
    }
    return [];
  }

  function render() {
    const active = orders
      .filter((o) => o.status !== "termine" && o.status !== "annule")
      .sort((a, b) => a.createdAt - b.createdAt);

    if (!active.length) {
      board.innerHTML = `<div class="k-empty">Aucune commande en cours</div>`;
      return;
    }

    board.innerHTML = active
      .map((o) => {
        const isNew = o.status === "nouvelle";
        const actions = nextActions(o.status)
          .map(
            (a) =>
              `<button type="button" class="btn btn-sm ${a.cls}" data-num="${o.number}" data-status="${a.status}">${a.label}</button>`
          )
          .join("");

        const items = o.items
          .map(
            (it) => `
            <li>
              <span class="q">×${it.qty}</span>
              <div>
                <div class="name">${it.name}</div>
                ${it.desc ? `<div class="desc">${it.desc}</div>` : ""}
                ${it.note ? `<div class="desc">Note : ${it.note}</div>` : ""}
              </div>
            </li>`
          )
          .join("");

        return `
          <article class="ticket ${isNew ? "is-new" : ""}" data-number="${o.number}">
            <div class="ticket-top">
              <div>
                <div class="ticket-num">#${o.number}</div>
                <div style="opacity:0.6;font-size:0.8rem;margin-top:0.2rem">${timeAgo(o.createdAt)}</div>
              </div>
              <div style="text-align:right">
                <span class="badge ${o.status}">${STATUS_LABEL[o.status]}</span>
                <div style="margin-top:0.45rem;font-size:0.85rem;opacity:0.8">${TYPE_LABEL[o.type] || o.type}</div>
              </div>
            </div>
            <div class="ticket-customer">
              <strong>${o.customer.name}</strong>
              <span>${o.customer.phone}${o.customer.address ? " · " + o.customer.address : ""}</span>
              <span style="display:block;margin-top:0.25rem;color:#9be7b7">Payer sur place · ${money(o.total)}</span>
            </div>
            <ul class="ticket-items">${items}</ul>
            ${o.note ? `<div class="ticket-note">${o.note}</div>` : ""}
            <div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem">
              <strong>${money(o.total)}</strong>
              <div class="ticket-actions">${actions}</div>
            </div>
          </article>`;
      })
      .join("");
  }

  async function setStatus(number, status) {
    const res = await fetch(window.odpUrl(`/api/orders/${number}/status`), {
      method: "PATCH",
      headers: authHeaders(),
      body: JSON.stringify({ status }),
    });
    if (res.status === 401) {
      lock();
      return;
    }
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      alert(data.error || "Erreur statut");
    }
  }

  board.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-status]");
    if (!btn) return;
    setStatus(btn.dataset.num, btn.dataset.status);
  });

  function upsert(order) {
    const idx = orders.findIndex((o) => o.number === order.number);
    const isFresh = !seen.has(order.number);
    if (idx >= 0) orders[idx] = order;
    else orders.unshift(order);

    if (isFresh && order.status === "nouvelle") {
      seen.add(order.number);
      beep();
    } else {
      seen.add(order.number);
    }
    render();
  }

  async function load() {
    const res = await fetch(window.odpUrl("/api/orders?active=1"), {
      headers: authHeaders(),
    });
    if (res.status === 401) {
      lock();
      return;
    }
    const data = await res.json();
    orders = data.orders || [];
    orders.forEach((o) => seen.add(o.number));
    render();
  }

  function connectSSE() {
    if (es) {
      es.close();
      es = null;
    }
    const token = encodeURIComponent(getToken());
    es = new EventSource(window.odpUrl(`/api/orders/stream?token=${token}`));
    es.addEventListener("order", (ev) => {
      try {
        upsert(JSON.parse(ev.data));
      } catch (_) {}
    });
    es.onopen = () => liveDot.classList.remove("off");
    es.onerror = () => {
      liveDot.classList.add("off");
      es.close();
      setTimeout(() => {
        if (getToken()) connectSSE();
      }, 2000);
    };
  }

  function unlockUI() {
    lockScreen.hidden = true;
    kitchenApp.hidden = false;
    lockError.textContent = "";
    if (!clockTimer) {
      clockTimer = setInterval(() => {
        clock.textContent = new Date().toLocaleTimeString("fr-FR", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        });
        if (!kitchenApp.hidden) render();
      }, 1000);
    }
    load().then(connectSSE);
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(() => {
      if (getToken()) load();
    }, 5000);
  }

  function lock() {
    if (es) {
      es.close();
      es = null;
    }
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    clearToken();
    orders = [];
    seen.clear();
    liveDot.classList.add("off");
    kitchenApp.hidden = true;
    lockScreen.hidden = false;
    pinInput.value = "";
    pinInput.focus();
  }

  lockForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    lockError.textContent = "";
    const pin = pinInput.value.trim();
    try {
      const res = await fetch(window.odpUrl("/api/kitchen/login"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Code incorrect");
      setToken(data.token);
      unlockUI();
    } catch (err) {
      lockError.textContent = err.message || "Code incorrect";
      pinInput.select();
    }
  });

  logoutBtn.addEventListener("click", async () => {
    try {
      await fetch(window.odpUrl("/api/kitchen/logout"), {
        method: "POST",
        headers: authHeaders(),
      });
    } catch (_) {}
    lock();
  });

  async function boot() {
    const token = getToken();
    if (!token) {
      lock();
      return;
    }
    const res = await fetch(window.odpUrl("/api/kitchen/check"), {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json();
    if (data.ok) unlockUI();
    else lock();
  }

  boot();
})();
