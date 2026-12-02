const fs = require("fs");
const path = require("path");

const file = path.join(__dirname, "data.json");

function save(data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2), "utf8");
}

function load() {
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
}

const data = load();

module.exports = {
  data,
  save() {
    save(data);
  },
};
