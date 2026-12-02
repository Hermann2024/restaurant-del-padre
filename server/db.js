const mysql = require("mysql2/promise");

const config = {
  host: process.env.MYSQL_HOST || "127.0.0.1",
  port: Number(process.env.MYSQL_PORT || 3306),
  user: process.env.MYSQL_USER || "root",
  password: process.env.MYSQL_PASSWORD || "",
  database: process.env.MYSQL_DATABASE || "osteria_del_padre",
  waitForConnections: true,
  connectionLimit: 10,
  namedPlaceholders: true,
};

let pool;

async function ensureDatabase() {
  const { database, ...serverConfig } = config;
  const conn = await mysql.createConnection(serverConfig);
  await conn.query(
    `CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
  );
  await conn.end();
}

async function initSchema(p) {
  await p.query(`
    CREATE TABLE IF NOT EXISTS orders (
      number INT AUTO_INCREMENT PRIMARY KEY,
      id VARCHAR(64) NOT NULL UNIQUE,
      status VARCHAR(20) NOT NULL,
      type VARCHAR(20) NOT NULL,
      payment VARCHAR(20) NOT NULL DEFAULT 'sur_place',
      customer_name VARCHAR(60) NOT NULL,
      customer_phone VARCHAR(30) NOT NULL,
      customer_address VARCHAR(160) NOT NULL DEFAULT '',
      items JSON NOT NULL,
      note VARCHAR(300) NOT NULL DEFAULT '',
      total DECIMAL(10,2) NOT NULL,
      created_at BIGINT NOT NULL,
      updated_at BIGINT NOT NULL,
      INDEX idx_status (status),
      INDEX idx_created (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
}

function rowToOrder(row) {
  let items = row.items;
  if (typeof items === "string") {
    try {
      items = JSON.parse(items);
    } catch (_) {
      items = [];
    }
  }
  return {
    id: row.id,
    number: Number(row.number),
    status: row.status,
    type: row.type,
    payment: row.payment || "sur_place",
    customer: {
      name: row.customer_name,
      phone: row.customer_phone,
      address: row.customer_address || "",
    },
    items: Array.isArray(items) ? items : [],
    note: row.note || "",
    total: Number(row.total),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

async function getPool() {
  if (pool) return pool;
  await ensureDatabase();
  pool = mysql.createPool(config);
  await initSchema(pool);
  return pool;
}

async function listOrders({ activeOnly = false } = {}) {
  const p = await getPool();
  let sql = "SELECT * FROM orders";
  if (activeOnly) {
    sql += " WHERE status NOT IN ('termine', 'annule')";
  }
  sql += " ORDER BY created_at DESC";
  const [rows] = await p.query(sql);
  return rows.map(rowToOrder);
}

async function getOrderByNumber(number) {
  const p = await getPool();
  const [rows] = await p.query("SELECT * FROM orders WHERE number = :number LIMIT 1", {
    number,
  });
  return rows[0] ? rowToOrder(rows[0]) : null;
}

async function createOrder(order) {
  const p = await getPool();
  const conn = await p.getConnection();
  try {
    await conn.beginTransaction();
    const [result] = await conn.query(
      `INSERT INTO orders
        (id, status, type, payment, customer_name, customer_phone, customer_address, items, note, total, created_at, updated_at)
       VALUES
        (:id, :status, :type, :payment, :customer_name, :customer_phone, :customer_address, CAST(:items AS JSON), :note, :total, :created_at, :updated_at)`,
      {
        id: order.id,
        status: order.status,
        type: order.type,
        payment: order.payment,
        customer_name: order.customer.name,
        customer_phone: order.customer.phone,
        customer_address: order.customer.address || "",
        items: JSON.stringify(order.items),
        note: order.note || "",
        total: order.total,
        created_at: order.createdAt,
        updated_at: order.updatedAt,
      }
    );
    const number = result.insertId;
    await conn.commit();
    return { ...order, number };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

async function updateOrderStatus(number, status) {
  const p = await getPool();
  const updatedAt = Date.now();
  const [result] = await p.query(
    `UPDATE orders SET status = :status, updated_at = :updated_at WHERE number = :number`,
    { status, updated_at: updatedAt, number }
  );
  if (!result.affectedRows) return null;
  return getOrderByNumber(number);
}

async function importFromJsonStore(store) {
  if (!store || !Array.isArray(store.orders) || !store.orders.length) return 0;
  const p = await getPool();
  const [existing] = await p.query("SELECT COUNT(*) AS c FROM orders");
  if (Number(existing[0].c) > 0) return 0;

  let imported = 0;
  const conn = await p.getConnection();
  try {
    await conn.beginTransaction();
    for (const order of [...store.orders].sort((a, b) => a.number - b.number)) {
      await conn.query(
        `INSERT INTO orders
          (number, id, status, type, payment, customer_name, customer_phone, customer_address, items, note, total, created_at, updated_at)
         VALUES
          (:number, :id, :status, :type, :payment, :customer_name, :customer_phone, :customer_address, CAST(:items AS JSON), :note, :total, :created_at, :updated_at)`,
        {
          number: order.number,
          id: order.id,
          status: order.status,
          type: order.type,
          payment: order.payment || "sur_place",
          customer_name: order.customer?.name || "",
          customer_phone: order.customer?.phone || "",
          customer_address: order.customer?.address || "",
          items: JSON.stringify(order.items || []),
          note: order.note || "",
          total: order.total,
          created_at: order.createdAt,
          updated_at: order.updatedAt,
        }
      );
      imported += 1;
    }
    if (store.nextNumber) {
      await conn.query("ALTER TABLE orders AUTO_INCREMENT = ?", [
        Math.max(Number(store.nextNumber) || 1, imported + 1),
      ]);
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
  return imported;
}

async function ping() {
  const p = await getPool();
  await p.query("SELECT 1");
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
