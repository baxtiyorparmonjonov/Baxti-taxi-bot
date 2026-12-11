import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const databaseDirectory = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(
  process.env.DATABASE_FILE ||
    process.env.DATABASE_PATH ||
    path.join(databaseDirectory, "data.json"),
);

function save(data) {
  try {
    fs.writeFileSync(file, JSON.stringify(data, null, 2), "utf8");
  } catch (error) {
    console.error(`Bazaga yozishda xato (${file}):`, error);
    throw error;
  }
}

function load() {
  try {
    if (!fs.existsSync(file)) {
      save({
        users: [],
        drivers: [],
        orders: [],
        nextOrderId: 1,
      });
    }

    const oldData = JSON.parse(fs.readFileSync(file, "utf8"));

    return {
      users: Array.isArray(oldData.users) ? oldData.users : [],
      drivers: Array.isArray(oldData.drivers) ? oldData.drivers : [],
      orders: Array.isArray(oldData.orders) ? oldData.orders : [],
      nextOrderId:
        Number(oldData.nextOrderId) ||
        Math.max(0, ...oldData.orders.map((o) => Number(o.id) || 0)) + 1,
    };
  } catch (error) {
    console.error(`Bazadan o'qishda xato (${file}):`, error);
    throw error;
  }
}

const data = load();

export default {
  data,
  save() {
    save(data);
  },
};
