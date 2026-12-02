(() => {
  const STATUS_LABEL = {
    nouvelle: "Nouvelle",
    preparation: "En préparation",
    pret: "Prête",
    termine: "Terminée",
    annule: "Annulée",
  };
  const TYPE_LABEL = {
    emporter: "À emporter",
    livraison: "Livraison",
    surplace: "Sur place",
  };
  const STEP_ORDER = ["nouvelle", "preparation", "pret"];

  const form = document.getElementById("lookupForm");
  const alertEl = document.getElementById("alert");
  const result = document.getElementById("result");
  const timeline = document.getElementById("timeline");
  let pollTimer = null;

  function money(n) {
    return `${Number(n).toFixed(n % 1 ? 2 : 0).replace(".", ",")}€`;
  }

  function showAlert(msg, isError = false) {
    alertEl.hidden = false;
    alertEl.textContent = msg;
    alertEl.classList.toggle("error", isError);
  }

  function setTimeline(status) {
    const steps = [...timeline.querySelectorAll(".suivi-step")];
    const idx = STEP_ORDER.indexOf(status);
    const done = status === "termine";
    const cancelled = status === "annule";

    timeline.classList.toggle("is-cancelled", cancelled);
    timeline.classList.toggle("is-done", done);

    steps.forEach((el, i) => {
      el.classList.remove("is-done", "is-current", "is-upcoming");
      if (cancelled) {
        el.classList.add(i === 0 ? "is-current" : "is-upcoming");
        return;
      }
      if (done) {
        el.classList.add("is-done");
        if (i === steps.length - 1) el.classList.add("is-current");
        return;
      }
      if (idx > i) el.classList.add("is-done");
      else if (idx === i) el.classList.add("is-current");
      else el.classList.add("is-upcoming");
    });
  }

  function render(order) {
    result.hidden = false;
    result.dataset.status = order.status;
    document.getElementById("resNumber").textContent = `#${order.number}`;
    const badge = document.getElementById("resBadge");
    badge.textContent = STATUS_LABEL[order.status] || order.status;
    badge.className = `badge ${order.status}`;
    document.getElementById("resType").textContent = TYPE_LABEL[order.type] || order.type;
    document.getElementById("resCustomer").textContent = order.customer.name;
    document.getElementById("resItems").innerHTML = order.items
      .map(
        (it) => `
        <li>
          <span class="suivi-qty">×${it.qty}</span>
          <span class="suivi-item-name">${it.name}</span>
          ${it.unitPrice != null ? `<span class="suivi-item-price">${money(it.unitPrice * it.qty)}</span>` : ""}
        </li>`
      )
      .join("");
    const note = document.getElementById("resNote");
    if (order.note) {
      note.hidden = false;
      note.textContent = order.note;
    } else {
      note.hidden = true;
    }
    document.getElementById("resTotal").textContent = money(order.total);
    setTimeline(order.status);
  }

  async function fetchOrder(n) {
    const res = await fetch(window.odpUrl(`/api/orders/${n}`));
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Introuvable");
    return data.order;
  }

  async function lookup(n) {
    alertEl.hidden = true;
    try {
      const order = await fetchOrder(n);
      render(order);
      if (pollTimer) clearInterval(pollTimer);
      pollTimer = setInterval(async () => {
        try {
          render(await fetchOrder(n));
        } catch (_) {}
      }, 4000);
    } catch (err) {
      result.hidden = true;
      showAlert(err.message || "Commande introuvable", true);
    }
  }

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const n = Number(new FormData(form).get("number"));
    if (!n) return;
    history.replaceState(null, "", window.odpUrl(`/suivi?n=${n}`));
    lookup(n);
  });

  const params = new URLSearchParams(location.search);
  const initial = Number(params.get("n"));
  if (initial) {
    form.number.value = initial;
    lookup(initial);
  }
})();
