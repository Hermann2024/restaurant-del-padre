const fs = require("fs");
const path = require("path");

const DATA_FILE = path.join(__dirname, "orders.json");

const config = {
  driver: "json",
  host: "file",
  port: 0,
  user: "local",
  database: path.basename(DATA_FILE),
};

function ensureStore() {
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(
      DATA_FILE,
      JSON.stringify({ nextNumber: 1, orders: [] }, null, 2),
      "utf8"
    );
  }
}

function readStore() {
  ensureStore();
  try {
    const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
    if (!Array.isArray(data.orders)) data.orders = [];
    if (!data.nextNumber) data.nextNumber = 1;
    return data;
  } catch {
    return { nextNumber: 1, orders: [] };
  }
}

function writeStore(store) {
  ensureStore();
  fs.writeFileSync(DATA_FILE, JSON.stringify(store, null, 2), "utf8");
}

async function getPool() {
  ensureStore();
  return true;
}

async function ping() {
  ensureStore();
  return true;
}

async function listOrders({ activeOnly = false } = {}) {
  const store = readStore();
  let orders = [...store.orders].sort((a, b) => b.createdAt - a.createdAt);
  if (activeOnly) {
    orders = orders.filter((o) => !["termine", "annule"].includes(o.status));
  }
  return orders;
}

async function getOrderByNumber(number) {
  const store = readStore();
  return store.orders.find((o) => Number(o.number) === Number(number)) || null;
}

async function createOrder(order) {
  const store = readStore();
  const number = store.nextNumber++;
  const saved = { ...order, number };
  store.orders.push(saved);
  writeStore(store);
  return saved;
}

async function updateOrderStatus(number, status) {
  const store = readStore();
  const idx = store.orders.findIndex((o) => Number(o.number) === Number(number));
  if (idx < 0) return null;
  store.orders[idx] = {
    ...store.orders[idx],
    status,
    updatedAt: Date.now(),
  };
  writeStore(store);
  return store.orders[idx];
}

async function importFromJsonStore() {
  return 0;
}

module.exports = {
  getPool,
  listOrders,
  getOrderByNumber,
  createOrder,
  updateOrderStatus,
  importFromJsonStore,
  ping,
  config,
};
