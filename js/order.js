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

  let type = "emporter";
  let cat = "pizzas";
  let cart = [];

  const typeRow = document.getElementById("typeRow");
  const catTabs = document.getElementById("catTabs");
  const menuGrid = document.getElementById("menuGrid");
  const cartLines = document.getElementById("cartLines");
  const cartEmpty = document.getElementById("cartEmpty");
  const checkoutForm = document.getElementById("checkoutForm");
  const addressField = document.getElementById("addressField");
  const cartTotal = document.getElementById("cartTotal");
  const alertEl = document.getElementById("alert");
  const orderFlow = document.getElementById("orderFlow");
  const confirmView = document.getElementById("confirmView");

  function money(n) {
    return `${Number(n).toFixed(n % 1 ? 2 : 0).replace(".", ",")}€`;
  }

  function priceOf(item) {
    const key = type === "livraison" ? "livraison" : "emporter";
    return item.price[key];
  }

  function showAlert(msg, isError = false) {
    alertEl.hidden = false;
    alertEl.textContent = msg;
    alertEl.classList.toggle("error", isError);
  }

  function hideAlert() {
    alertEl.hidden = true;
  }

  function renderCats() {
    catTabs.innerHTML = MENU_CATS.map(
      (c) =>
        `<button type="button" class="chip ${c.id === cat ? "is-active" : ""}" data-cat="${c.id}">${c.label}</button>`
    ).join("");
  }

  function renderMenu() {
    const items = MENU_DATA.filter((i) => i.cat === cat);
    menuGrid.innerHTML = items
      .map((item) => {
        const p = priceOf(item);
        return `
          <article class="menu-item">
            <div>
              <strong>${item.name}</strong>
              ${item.desc ? `<p>${item.desc}</p>` : ""}
            </div>
            <div>
              <div class="price">${money(p)}</div>
              <button type="button" class="btn btn-sm" data-add="${item.id}">Ajouter</button>
            </div>
          </article>`;
      })
      .join("");
  }

  function renderCart() {
    if (!cart.length) {
      cartEmpty.hidden = false;
      cartLines.hidden = true;
      checkoutForm.hidden = true;
      return;
    }
    cartEmpty.hidden = true;
    cartLines.hidden = false;
    checkoutForm.hidden = false;

    cartLines.innerHTML = cart
      .map((line, idx) => {
        const sub = line.unitPrice * line.qty;
        return `
          <div class="cart-line">
            <div>
              <strong>${line.name}</strong>
              <div class="meta">${money(line.unitPrice)} · ${money(sub)}</div>
            </div>
            <div class="qty">
              <button type="button" data-dec="${idx}" aria-label="Moins">−</button>
              <span>${line.qty}</span>
              <button type="button" data-inc="${idx}" aria-label="Plus">+</button>
            </div>
          </div>`;
      })
      .join("");

    const total = cart.reduce((s, l) => s + l.unitPrice * l.qty, 0);
    cartTotal.textContent = money(total);
    addressField.hidden = type !== "livraison";
    const addressInput = addressField.querySelector("textarea");
    if (addressInput) addressInput.required = type === "livraison";
  }

  function addItem(id) {
    const item = MENU_DATA.find((i) => i.id === id);
    if (!item) return;
    const unitPrice = priceOf(item);
    const existing = cart.find((l) => l.id === id && l.unitPrice === unitPrice);
    if (existing) existing.qty += 1;
    else {
      cart.push({
        id: item.id,
        name: item.name,
        desc: item.desc || "",
        qty: 1,
        unitPrice,
      });
    }
    hideAlert();
    renderCart();
  }

  function refreshPrices() {
    cart = cart.map((line) => {
      const item = MENU_DATA.find((i) => i.id === line.id);
      return item ? { ...line, unitPrice: priceOf(item) } : line;
    });
    renderMenu();
    renderCart();
  }

  typeRow.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-type]");
    if (!btn) return;
    type = btn.dataset.type;
    typeRow.querySelectorAll(".chip").forEach((c) => {
      c.classList.toggle("is-active", c === btn);
    });
    refreshPrices();
  });

  catTabs.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-cat]");
    if (!btn) return;
    cat = btn.dataset.cat;
    renderCats();
    renderMenu();
  });

  menuGrid.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-add]");
    if (!btn) return;
    addItem(btn.dataset.add);
  });

  cartLines.addEventListener("click", (e) => {
    const dec = e.target.closest("[data-dec]");
    const inc = e.target.closest("[data-inc]");
    if (dec) {
      const i = Number(dec.dataset.dec);
      cart[i].qty -= 1;
      if (cart[i].qty <= 0) cart.splice(i, 1);
      renderCart();
    }
    if (inc) {
      const i = Number(inc.dataset.inc);
      cart[i].qty += 1;
      renderCart();
    }
  });

  checkoutForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    hideAlert();
    const fd = new FormData(checkoutForm);
    const payload = {
      type,
      payment: "sur_place",
      items: cart,
      note: String(fd.get("note") || ""),
      customer: {
        name: String(fd.get("name") || ""),
        phone: String(fd.get("phone") || ""),
        address: String(fd.get("address") || ""),
      },
    };

    const btn = document.getElementById("submitBtn");
    btn.disabled = true;
    btn.textContent = "Envoi…";

    try {
      const res = await fetch(window.odpUrl("/api/orders"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Erreur");

      const order = data.order;
      orderFlow.hidden = true;
      confirmView.hidden = false;
      document.getElementById("confirmNumber").textContent = `#${order.number}`;
      document.getElementById("confirmStatus").textContent =
        STATUS_LABEL[order.status] || order.status;
      document.getElementById("confirmTotal").textContent = money(order.total);
      document.getElementById("suiviLink").href = window.odpUrl(`/suivi?n=${order.number}`);
      cart = [];
      checkoutForm.reset();
      const payRadio = checkoutForm.querySelector('input[name="payment"]');
      if (payRadio) payRadio.checked = true;
      renderCart();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      showAlert(err.message || "Impossible d’envoyer la commande", true);
    } finally {
      btn.disabled = false;
      btn.textContent = "Valider la commande";
    }
  });

  document.getElementById("newOrderBtn").addEventListener("click", () => {
    confirmView.hidden = true;
    orderFlow.hidden = false;
    hideAlert();
  });

  renderCats();
  renderMenu();
  renderCart();
})();
