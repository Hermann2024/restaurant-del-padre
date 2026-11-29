const express = require("express");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const app = express();
const PORT = process.env.PORT || 3080;
const ROOT = path.join(__dirname, "..");
const DATA_FILE = path.join(__dirname, "orders.json");
const KITCHEN_PIN = String(process.env.KITCHEN_PIN || "1984");

app.use(express.json({ limit: "1mb" }));
app.use(express.static(ROOT));

const clients = new Set();
const kitchenTokens = new Map(); // token -> expiresAt

function createKitchenToken() {
  const token = crypto.randomBytes(24).toString("hex");
  kitchenTokens.set(token, Date.now() + 12 * 60 * 60 * 1000); // 12h
  return token;
}

function isValidKitchenToken(token) {
  if (!token) return false;
  const exp = kitchenTokens.get(token);
  if (!exp) return false;
  if (Date.now() > exp) {
    kitchenTokens.delete(token);
    return false;
  }
  return true;
}

function getKitchenToken(req) {
  const header = req.headers.authorization || "";
  if (header.startsWith("Bearer ")) return header.slice(7).trim();
  return String(req.query.token || req.body?.token || "").trim();
}

function requireKitchen(req, res, next) {
  if (!isValidKitchenToken(getKitchenToken(req))) {
    return res.status(401).json({ error: "Code cuisine requis" });
  }
  next();
}

function loadStore() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      return JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
    }
  } catch (_) {}
  return { nextNumber: 1, orders: [] };
}

function saveStore(store) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(store, null, 2));
}

let store = loadStore();

function broadcast(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) {
    res.write(payload);
  }
}

function publicOrder(order) {
  return {
    id: order.id,
    number: order.number,
    status: order.status,
    type: order.type,
    payment: order.payment || "sur_place",
    customer: order.customer,
    items: order.items,
    note: order.note,
    total: order.total,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}

app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});

app.post("/api/kitchen/login", (req, res) => {
  const pin = String(req.body?.pin || "").trim();
  if (pin !== KITCHEN_PIN) {
    return res.status(401).json({ error: "Code incorrect" });
  }
  const token = createKitchenToken();
  res.json({ token, expiresInHours: 12 });
});

app.post("/api/kitchen/logout", (req, res) => {
  const token = getKitchenToken(req);
  if (token) kitchenTokens.delete(token);
  res.json({ ok: true });
});

app.get("/api/kitchen/check", (req, res) => {
  res.json({ ok: isValidKitchenToken(getKitchenToken(req)) });
});

app.get("/api/orders/stream", requireKitchen, (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();
  res.write(`event: hello\ndata: ${JSON.stringify({ ok: true })}\n\n`);
  clients.add(res);
  req.on("close", () => clients.delete(res));
});

app.get("/api/orders", requireKitchen, (req, res) => {
  const active = req.query.active === "1";
  let orders = store.orders.map(publicOrder).sort((a, b) => b.createdAt - a.createdAt);
  if (active) {
    orders = orders.filter((o) => o.status !== "termine" && o.status !== "annule");
  }
  res.json({ orders });
});

app.get("/api/orders/:number", (req, res) => {
  const num = Number(req.params.number);
  const order = store.orders.find((o) => o.number === num);
  if (!order) return res.status(404).json({ error: "Commande introuvable" });
  res.json({ order: publicOrder(order) });
});

app.post("/api/orders", (req, res) => {
  const body = req.body || {};
  const type = body.type;
  const items = Array.isArray(body.items) ? body.items : [];
  const customer = body.customer || {};

  if (!["emporter", "livraison", "surplace"].includes(type)) {
    return res.status(400).json({ error: "Type de commande invalide" });
  }
  if (!items.length) {
    return res.status(400).json({ error: "Panier vide" });
  }
  if (!customer.name || !String(customer.name).trim()) {
    return res.status(400).json({ error: "Nom requis" });
  }
  if (!customer.phone || !String(customer.phone).trim()) {
    return res.status(400).json({ error: "Téléphone requis" });
  }
  if (type === "livraison" && !String(customer.address || "").trim()) {
    return res.status(400).json({ error: "Adresse requise pour la livraison" });
  }

  const cleanItems = items
    .filter((it) => it && it.name && Number(it.qty) > 0)
    .map((it) => ({
      id: String(it.id || ""),
      name: String(it.name).slice(0, 80),
      desc: String(it.desc || "").slice(0, 160),
      qty: Math.min(99, Math.max(1, Number(it.qty) || 1)),
      unitPrice: Math.round((Number(it.unitPrice) || 0) * 100) / 100,
      note: String(it.note || "").slice(0, 120),
    }));

  if (!cleanItems.length) {
    return res.status(400).json({ error: "Articles invalides" });
  }

  const total = Math.round(
    cleanItems.reduce((sum, it) => sum + it.unitPrice * it.qty, 0) * 100
  ) / 100;

  const now = Date.now();
  const order = {
    id: `ord_${now}_${Math.random().toString(36).slice(2, 8)}`,
    number: store.nextNumber++,
    status: "nouvelle",
    type,
    payment: "sur_place",
    customer: {
      name: String(customer.name).trim().slice(0, 60),
      phone: String(customer.phone).trim().slice(0, 30),
      address: String(customer.address || "").trim().slice(0, 160),
    },
    items: cleanItems,
    note: String(body.note || "").trim().slice(0, 300),
    total,
    createdAt: now,
    updatedAt: now,
  };

  store.orders.unshift(order);
  if (store.orders.length > 500) store.orders = store.orders.slice(0, 500);
  saveStore(store);
  broadcast("order", publicOrder(order));
  res.status(201).json({ order: publicOrder(order) });
});

app.patch("/api/orders/:number/status", requireKitchen, (req, res) => {
  const num = Number(req.params.number);
  const status = req.body?.status;
  const allowed = ["nouvelle", "preparation", "pret", "termine", "annule"];
  if (!allowed.includes(status)) {
    return res.status(400).json({ error: "Statut invalide" });
  }
  const order = store.orders.find((o) => o.number === num);
  if (!order) return res.status(404).json({ error: "Commande introuvable" });
  order.status = status;
  order.updatedAt = Date.now();
  saveStore(store);
  broadcast("order", publicOrder(order));
  res.json({ order: publicOrder(order) });
});

app.get(["/commander", "/commander.html"], (_req, res) => {
  res.sendFile(path.join(ROOT, "commander.html"));
});
app.get(["/cuisine", "/cuisine.html"], (_req, res) => {
  res.sendFile(path.join(ROOT, "cuisine.html"));
});
app.get(["/suivi", "/suivi.html"], (_req, res) => {
  res.sendFile(path.join(ROOT, "suivi.html"));
});

app.listen(PORT, () => {
  console.log(`Osteria Del Padre — http://localhost:${PORT}`);
  console.log(`Commandes client — http://localhost:${PORT}/commander`);
  console.log(`Écran cuisine    — http://localhost:${PORT}/cuisine`);
  console.log(`Code cuisine PIN — ${KITCHEN_PIN} (env KITCHEN_PIN)`);
});
