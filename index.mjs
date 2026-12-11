// Baxti TAXI - Telegram bot + OpenStreetMap Mini App

import { Telegraf, Markup, session } from "telegraf";
import http from "http";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "node:url";
import config from "./config.js";

import db from "./database/database.js";
import { mainMenuButtons, driverMenuButtons } from "./keyboards/buttons.js";

const BOT_TOKEN = config.token;

if (!BOT_TOKEN) {
  console.error(
    "❌ Telegram token topilmadi. TELEGRAM_BOT_TOKEN (yoki BOT_TOKEN, TELEGRAM_TOKEN, TOKEN) ni sozlang.",
  );
  process.exit(1);
}

const bot = new Telegraf(BOT_TOKEN);
bot.use(session());

function safeErrorMessage(error) {
  const message = error instanceof Error ? error.message : String(error);
  return message.split(BOT_TOKEN).join("[REDACTED]");
}

// Ma'lumotlar bazasi
db.data = db.data || {};
db.data.users = Array.isArray(db.data.users) ? db.data.users : [];
db.data.drivers = Array.isArray(db.data.drivers) ? db.data.drivers : [];
db.data.orders = Array.isArray(db.data.orders) ? db.data.orders : [];

if (!Number.isInteger(db.data.nextOrderId) || db.data.nextOrderId < 1) {
  const maxId = db.data.orders.reduce(
    (max, order) => Math.max(max, Number(order.id) || 0),
    0,
  );
  db.data.nextOrderId = maxId + 1;
}

const adminIds = Array.isArray(config.adminIds)
  ? config.adminIds.map(String)
  : String(process.env.ADMIN_IDS || "")
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);

const CITY = config.city || process.env.CITY || "Guliston";
const BASE_FARE = Number(config.baseFare) || 5000;
const PRICE_PER_KM = Number(config.pricePerKm) || 3000;
const MIN_FARE = Number(config.minFare) || 10000;
const ROAD_FACTOR = Number(config.roadFactor) || 1.3;

const mainMenu = mainMenuButtons();
const driverMenu = driverMenuButtons();

// Ma'lumotlarni saqlash
function save() {
  if (typeof db.save !== "function") {
    throw new Error("database.js ichida save() funksiyasi topilmadi.");
  }
  db.save();
}

function getUserId(ctx) {
  return String(ctx.from.id);
}

function getUser(id) {
  return db.data.users.find((user) => String(user.id) === String(id));
}

function getDriver(id) {
  return db.data.drivers.find((driver) => String(driver.id) === String(id));
}

function isAdmin(id) {
  return adminIds.includes(String(id));
}

function money(value) {
  return `${Number(value || 0).toLocaleString("uz-UZ")} so'm`;
}

// Ikki nuqta orasidagi masofa
function distanceBetween(a, b) {
  const toRad = (value) => (value * Math.PI) / 180;
  const earthRadiusKm = 6371;

  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);

  const x =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.latitude)) *
      Math.cos(toRad(b.latitude)) *
      Math.sin(dLon / 2) ** 2;

  return 2 * earthRadiusKm * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

// Taxminiy narx
function calculatePrice(straightLineKm) {
  const estimatedRoadKm = straightLineKm * ROAD_FACTOR;
  const rawPrice = BASE_FARE + estimatedRoadKm * PRICE_PER_KM;

  return Math.max(Math.round(rawPrice / 1000) * 1000, MIN_FARE);
}

// Lokatsiyani tekshirish
function validPoint(point) {
  return (
    point &&
    Number.isFinite(Number(point.lat)) &&
    Number.isFinite(Number(point.lng)) &&
    Number(point.lat) >= -90 &&
    Number(point.lat) <= 90 &&
    Number(point.lng) >= -180 &&
    Number(point.lng) <= 180
  );
}

function toTelegramLocation(point) {
  return {
    latitude: Number(point.lat),
    longitude: Number(point.lng),
  };
}

// OpenStreetMap havolasi
function osmLink(point) {
  return `https://www.openstreetmap.org/?mlat=${point.latitude}&mlon=${point.longitude}#map=16/${point.latitude}/${point.longitude}`;
}

// Haydovchining faol buyurtmasi
function getActiveOrder(driverId) {
  return db.data.orders.find(
    (order) =>
      String(order.driverId) === String(driverId) &&
      order.status === "accepted",
  );
}

// Haydovchilarga buyurtma yuborish
async function notifyDrivers(order) {
  const drivers = db.data.drivers.filter(
    (driver) => driver.status === "approved",
  );

  for (const driver of drivers) {
    try {
      await bot.telegram.sendMessage(
        driver.id,
        `🚕 YANGI BUYURTMA #${order.id}\n\n` +
          `📍 Olish joyi: ${osmLink(order.pickup)}\n` +
          `🏁 Borish manzili: ${osmLink(order.destination)}\n` +
          `📏 Taxminiy masofa: ${order.distance} km\n` +
          `💰 Taxminiy narx: ${money(order.price)}`,
        Markup.inlineKeyboard([
          [Markup.button.callback("✅ Buyurtmani olish", `accept_${order.id}`)],
        ]),
      );
    } catch (error) {
      console.error(
        `Haydovchiga (${driver.id}) xabar yuborilmadi:`,
        safeErrorMessage(error),
      );
    }
  }
}

// Yangi buyurtma yaratish
async function createOrder(ctx, pickup, destination) {
  const straightKm = distanceBetween(pickup, destination);
  const roadKm = straightKm * ROAD_FACTOR;
  const price = calculatePrice(straightKm);

  const order = {
    id: db.data.nextOrderId++,
    customerId: getUserId(ctx),
    customerName: ctx.from.first_name || "Mijoz",
    pickup,
    destination,
    distance: Number(roadKm.toFixed(1)),
    price,
    status: "waiting",
    driverId: null,
    createdAt: new Date().toISOString(),
  };

  db.data.orders.push(order);
  save();

  await ctx.reply(
    `✅ Buyurtmangiz yaratildi!\n\n` +
      `🆔 Buyurtma: #${order.id}\n` +
      `📏 Taxminiy masofa: ${order.distance} km\n` +
      `💰 Taxminiy narx: ${money(order.price)}\n\n` +
      `🚕 Haydovchi qidirilmoqda...`,
    mainMenu,
  );

  await notifyDrivers(order);
}

// Mini App manzili
const miniAppUrl = process.env.MINI_APP_URL || "";

// ==================================
// MINI APP UCHUN WEB SERVER
// ==================================

const appDirectory = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(appDirectory, "public");

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

const webServer = http.createServer((req, res) => {
  let requestPath;

  try {
    requestPath = decodeURIComponent((req.url || "/").split("?")[0]);
  } catch {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    return res.end("Bad Request");
  }

  const relativePath =
    requestPath === "/" ? "index.html" : requestPath.replace(/^\/+/, "");

  const filePath = path.resolve(publicDir, relativePath);

  if (
    !filePath.startsWith(publicDir + path.sep) &&
    filePath !== path.join(publicDir, "index.html")
  ) {
    res.writeHead(403);
    return res.end("Forbidden");
  }

  fs.readFile(filePath, (error, content) => {
    if (error) {
      res.writeHead(404, {
        "Content-Type": "text/plain; charset=utf-8",
      });

      return res.end(
        "Baxti TAXI Mini App fayli topilmadi. public/index.html mavjudligini tekshiring.",
      );
    }

    res.writeHead(200, {
      "Content-Type":
        mimeTypes[path.extname(filePath)] || "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
    });

    res.end(content);
  });
});

const PORT = Number(process.env.PORT) || 3000;

webServer.listen(PORT, () => {
  console.log(`🌐 Mini App web server ${PORT}-portda ishga tushdi.`);
});
webServer.on("error", (error) => {
  console.error("Mini App web server xatosi:", error);
});

// ==================================
// START
// ==================================

bot.start(async (ctx) => {
  const id = getUserId(ctx);

  if (!getUser(id)) {
    db.data.users.push({
      id,
      name: ctx.from.first_name || "Foydalanuvchi",
      username: ctx.from.username || "",
      createdAt: new Date().toISOString(),
    });

    save();
  }

  await ctx.reply(
    `🚕 Baxti TAXI botiga xush kelibsiz!\n\n` +
      `📍 Shahar: ${CITY}\n\n` +
      `Taksi chaqirish uchun tugmani bosing.`,
    mainMenu,
  );
});

// Telegram ID
bot.command("myid", (ctx) => {
  ctx.reply(`🆔 Sizning Telegram ID raqamingiz:\n${ctx.from.id}`);
});

// ==================================
// TAKSI CHAQIRISH
// ==================================

bot.hears("🚕 Taksi chaqirish", async (ctx) => {
  if (!miniAppUrl || !miniAppUrl.startsWith("https://")) {
    return ctx.reply(
      "⚠️ Mini App manzili sozlanmagan. .env fayliga HTTPS MINI_APP_URL kiriting.",
    );
  }

  await ctx.reply(
    "🗺 Xarita ochish uchun quyidagi tugmani bosing. Xarita ichida avval olish joyini, keyin boradigan manzilni tanlang.",
    Markup.keyboard([
      [Markup.button.webApp("🗺 XARITANI OCHISH", miniAppUrl)],
      ["⬅️ Bosh menyu"],
    ]).resize(),
  );
});

// ==================================
// MINI APP DAN KELGAN BUYURTMA
// ==================================

bot.on("message", async (ctx, next) => {
  const rawData =
    ctx.message && ctx.message.web_app_data
      ? ctx.message.web_app_data.data
      : null;

  if (!rawData) return next();

  try {
    const data = JSON.parse(rawData);

    if (
      data.type !== "taxi_order" ||
      !validPoint(data.pickup) ||
      !validPoint(data.destination)
    ) {
      return ctx.reply(
        "❌ Xarita ma'lumotlari noto'g'ri. Iltimos, manzillarni qayta tanlang.",
      );
    }

    const pickup = toTelegramLocation(data.pickup);
    const destination = toTelegramLocation(data.destination);

    await createOrder(ctx, pickup, destination);
  } catch (error) {
    console.error("Mini App buyurtma xatosi:", error);

    await ctx.reply(
      "⚠️ Buyurtmani yaratishda xatolik yuz berdi. Qayta urinib ko'ring.",
    );
  }
});

// Eski lokatsiya usuli
bot.hears("📍 Joylashuvni yuborish", (ctx) => {
  ctx.reply("Lokatsiyani Telegramdagi 📎 biriktirish menyusidan yuboring.");
});

bot.on("location", async (ctx) => {
  ctx.session = ctx.session || {};

  if (ctx.session.step === "pickup") {
    ctx.session.pickup = ctx.message.location;
    ctx.session.step = "destination";

    return ctx.reply(
      "🏁 Endi boradigan manzilingiz lokatsiyasini yuboring.",
      Markup.keyboard([
        [Markup.button.locationRequest("📍 Manzilni yuborish")],
        ["❌ Bekor qilish"],
      ]).resize(),
    );
  }

  if (ctx.session.step === "destination" && ctx.session.pickup) {
    const pickup = ctx.session.pickup;
    const destination = ctx.message.location;

    ctx.session.step = null;
    ctx.session.pickup = null;

    return createOrder(ctx, pickup, destination);
  }
});

// ==================================
// BEKOR QILISH VA BOSH MENYU
// ==================================

bot.hears("❌ Bekor qilish", (ctx) => {
  ctx.session = ctx.session || {};

  ctx.session.step = null;
  ctx.session.pickup = null;
  ctx.session.driverPhone = null;
  ctx.session.driverCar = null;

  ctx.reply("❌ Amal bekor qilindi.", mainMenu);
});

bot.hears("⬅️ Bosh menyu", (ctx) => {
  ctx.session = ctx.session || {};
  ctx.session.step = null;

  ctx.reply("🏠 Bosh menyu", mainMenu);
});

// ==================================
// HAYDOVCHI PANELI
// ==================================

bot.hears("📦 Haydovchi paneli", (ctx) => {
  const driver = getDriver(getUserId(ctx));

  if (!driver || driver.status !== "approved") {
    return ctx.reply(
      "🚘 Siz hali haydovchi sifatida tasdiqlanmagansiz. Haydovchi bo'lish uchun /driver yuboring.",
      mainMenu,
    );
  }

  return ctx.reply("🚕 Haydovchi paneli", driverMenu);
});

// Haydovchi bo'lish
bot.command("driver", (ctx) => {
  const id = getUserId(ctx);
  const existing = getDriver(id);

  if (existing && existing.status === "approved") {
    return ctx.reply(
      "✅ Siz allaqachon tasdiqlangan haydovchisiz.",
      driverMenu,
    );
  }

  ctx.session = ctx.session || {};
  ctx.session.step = "driver_phone";

  return ctx.reply(
    "🚘 Haydovchi bo'lish uchun o'zingizning telefon raqamingizni yuboring.",
    Markup.keyboard([
      [Markup.button.contactRequest("📱 Telefon raqamni yuborish")],
      ["❌ Bekor qilish"],
    ]).resize(),
  );
});

// Telefon raqamini olish
bot.on("contact", async (ctx) => {
  ctx.session = ctx.session || {};

  if (ctx.session.step !== "driver_phone") return;

  const contact = ctx.message.contact;

  if (!contact.user_id || String(contact.user_id) !== getUserId(ctx)) {
    return ctx.reply(
      "❌ Iltimos, tugma orqali o'zingizning telefon raqamingizni yuboring.",
    );
  }

  ctx.session.driverPhone = contact.phone_number;
  ctx.session.step = "driver_car";

  return ctx.reply(
    "🚗 Mashinangiz rusumini yozing. Masalan: Chevrolet Cobalt",
    Markup.removeKeyboard(),
  );
});

// Haydovchi ma'lumotlarini olish
bot.on("text", async (ctx, next) => {
  ctx.session = ctx.session || {};

  const step = ctx.session.step;
  const text = (ctx.message.text || "").trim();

  if (!step || text.startsWith("/")) return next();

  if (step === "driver_car") {
    if (text.length < 2) {
      return ctx.reply("Mashina rusumini to'g'ri kiriting.");
    }

    ctx.session.driverCar = text;
    ctx.session.step = "driver_plate";

    return ctx.reply("🔢 Mashina davlat raqamini yozing. Masalan: 01 A 123 BC");
  }

  if (step === "driver_plate") {
    if (text.length < 4) {
      return ctx.reply("Davlat raqamini to'g'ri kiriting.");
    }

    const id = getUserId(ctx);

    const driver = {
      id,
      name: ctx.from.first_name || "Haydovchi",
      phone: ctx.session.driverPhone,
      car: ctx.session.driverCar,
      plate: text,
      status: "pending",
      createdAt: new Date().toISOString(),
    };

    const index = db.data.drivers.findIndex((item) => String(item.id) === id);

    if (index >= 0) {
      db.data.drivers[index] = driver;
    } else {
      db.data.drivers.push(driver);
    }

    save();

    ctx.session.step = null;
    ctx.session.driverPhone = null;
    ctx.session.driverCar = null;

    await ctx.reply(
      "✅ Arizangiz adminga yuborildi! Tasdiqlanishini kuting.",
      mainMenu,
    );

    for (const adminId of adminIds) {
      try {
        await bot.telegram.sendMessage(
          adminId,
          `🚘 YANGI HAYDOVCHI ARIZASI\n\n` +
            `👤 Ism: ${driver.name}\n` +
            `📱 Telefon: ${driver.phone}\n` +
            `🚗 Mashina: ${driver.car}\n` +
            `🔢 Raqam: ${driver.plate}\n` +
            `🆔 ID: ${driver.id}`,
          Markup.inlineKeyboard([
            [
              Markup.button.callback("✅ Tasdiqlash", `approve_${id}`),
              Markup.button.callback("❌ Rad etish", `reject_${id}`),
            ],
          ]),
        );
      } catch (error) {
        console.error(
          `Adminga (${adminId}) xabar yuborilmadi:`,
          safeErrorMessage(error),
        );
      }
    }

    return;
  }

  return next();
});

// ==================================
// BUYURTMANI QABUL QILISH
// ==================================

bot.action(/^accept_(\d+)$/, async (ctx) => {
  const orderId = Number(ctx.match[1]);
  const driverId = getUserId(ctx);
  const driver = getDriver(driverId);

  if (!driver || driver.status !== "approved") {
    return ctx.answerCbQuery("Siz tasdiqlangan haydovchi emassiz.");
  }

  if (getActiveOrder(driverId)) {
    return ctx.answerCbQuery("Sizda faol buyurtma mavjud.");
  }

  const order = db.data.orders.find((item) => Number(item.id) === orderId);

  if (!order || order.status !== "waiting") {
    return ctx.answerCbQuery("Bu buyurtma allaqachon olingan.");
  }

  order.status = "accepted";
  order.driverId = driverId;
  order.acceptedAt = new Date().toISOString();

  save();

  await ctx.answerCbQuery("Buyurtma sizga biriktirildi!");

  try {
    await ctx.editMessageText(
      `✅ Siz #${order.id} buyurtmani oldingiz.\n` +
        `💰 ${money(order.price)}\n` +
        `📍 Olish joyi: ${osmLink(order.pickup)}\n` +
        `🏁 Manzil: ${osmLink(order.destination)}`,
    );
  } catch (error) {
    console.error("Buyurtma xabarini yangilashda xato:", safeErrorMessage(error));
  }

  try {
    await bot.telegram.sendMessage(
      order.customerId,
      `🚕 Haydovchi topildi!\n\n` +
        `👤 Haydovchi: ${driver.name}\n` +
        `📱 Telefon: ${driver.phone}\n` +
        `🚗 Mashina: ${driver.car}\n` +
        `🔢 Raqam: ${driver.plate}\n\n` +
        `📍 Olish joyi: ${osmLink(order.pickup)}\n` +
        `🏁 Manzil: ${osmLink(order.destination)}`,
    );
  } catch (error) {
    console.error(
      "Mijozga haydovchi xabari yuborilmadi:",
      safeErrorMessage(error),
    );
  }
});

// Yangi buyurtmalar
bot.hears("📦 Yangi buyurtmalar", async (ctx) => {
  const driver = getDriver(getUserId(ctx));

  if (!driver || driver.status !== "approved") {
    return ctx.reply("❌ Siz tasdiqlangan haydovchi emassiz.");
  }

  const orders = db.data.orders.filter((order) => order.status === "waiting");

  if (!orders.length) {
    return ctx.reply("📭 Hozircha yangi buyurtmalar yo'q.", driverMenu);
  }

  for (const order of orders) {
    await ctx.reply(
      `🚕 BUYURTMA #${order.id}\n\n` +
        `📏 Masofa: ${order.distance} km\n` +
        `💰 Narx: ${money(order.price)}\n` +
        `📍 Olish joyi: ${osmLink(order.pickup)}\n` +
        `🏁 Manzil: ${osmLink(order.destination)}`,
      Markup.inlineKeyboard([
        [Markup.button.callback("✅ Qabul qilish", `accept_${order.id}`)],
      ]),
    );
  }
});

// Faol buyurtma
bot.hears("🟢 Faol buyurtmam", (ctx) => {
  const order = getActiveOrder(getUserId(ctx));

  if (!order) {
    return ctx.reply("📭 Sizda faol buyurtma yo'q.", driverMenu);
  }

  return ctx.reply(
    `🟢 FAOL BUYURTMA #${order.id}\n\n` +
      `📏 Masofa: ${order.distance} km\n` +
      `💰 Narx: ${money(order.price)}\n` +
      `📍 Olish joyi: ${osmLink(order.pickup)}\n` +
      `🏁 Manzil: ${osmLink(order.destination)}`,
    Markup.inlineKeyboard([
      [Markup.button.callback("🏁 Buyurtmani yakunlash", `finish_${order.id}`)],
    ]),
  );
});

// Buyurtmani yakunlash
bot.action(/^finish_(\d+)$/, async (ctx) => {
  const orderId = Number(ctx.match[1]);
  const driverId = getUserId(ctx);

  const order = db.data.orders.find(
    (item) =>
      Number(item.id) === orderId &&
      String(item.driverId) === driverId &&
      item.status === "accepted",
  );

  if (!order) {
    return ctx.answerCbQuery("Faol buyurtma topilmadi.");
  }

  order.status = "completed";
  order.completedAt = new Date().toISOString();

  save();

  await ctx.answerCbQuery("Buyurtma yakunlandi!");

  try {
    await ctx.editMessageText(`🏁 #${order.id} buyurtma yakunlandi.`);
  } catch (error) {
    console.error("Buyurtma xabarini yangilashda xato:", safeErrorMessage(error));
  }

  try {
    await bot.telegram.sendMessage(
      order.customerId,
      "🏁 Safaringiz yakunlandi! Baxti TAXI xizmatidan foydalanganingiz uchun rahmat.",
    );
  } catch (error) {
    console.error(
      "Mijozga yakun xabari yuborilmadi:",
      safeErrorMessage(error),
    );
  }
});

// ==================================
// PROFILLAR
// ==================================

// Haydovchi profili
bot.hears("🚘 Mening profilim", (ctx) => {
  const driver = getDriver(getUserId(ctx));

  if (!driver) {
    return ctx.reply(
      "Siz haydovchi sifatida ro'yxatdan o'tmagansiz. /driver buyrug'ini yuboring.",
    );
  }

  return ctx.reply(
    `🚘 HAYDOVCHI PROFILI\n\n` +
      `👤 Ism: ${driver.name}\n` +
      `📱 Telefon: ${driver.phone}\n` +
      `🚗 Mashina: ${driver.car}\n` +
      `🔢 Raqam: ${driver.plate}\n` +
      `📌 Holat: ${driver.status}`,
  );
});

// Mijoz profili
bot.hears("👤 Mening profilim", (ctx) => {
  const id = getUserId(ctx);
  const user = getUser(id);

  const orders = db.data.orders.filter(
    (order) => String(order.customerId) === id,
  );

  return ctx.reply(
    `👤 MIJOZ PROFILI\n\n` +
      `Ism: ${user ? user.name : ctx.from.first_name || "Foydalanuvchi"}\n` +
      `🆔 ID: ${id}\n` +
      `📦 Buyurtmalar soni: ${orders.length}\n` +
      `🏁 Yakunlangan safarlar: ${
        orders.filter((order) => order.status === "completed").length
      }`,
  );
});

// ==================================
// ADMIN PANELI
// ==================================

bot.command("admin", (ctx) => {
  if (!isAdmin(ctx.from.id)) {
    return ctx.reply("❌ Siz admin emassiz.");
  }

  return ctx.reply(
    "🛠 ADMIN PANELI\n\n" +
      "/stats - Statistika\n" +
      "/orders - Oxirgi buyurtmalar\n" +
      "/drivers - Haydovchilar",
  );
});

// Haydovchini tasdiqlash
bot.action(/^approve_(\d+)$/, async (ctx) => {
  if (!isAdmin(ctx.from.id)) {
    return ctx.answerCbQuery("Siz admin emassiz.");
  }

  const id = ctx.match[1];
  const driver = getDriver(id);

  if (!driver) {
    return ctx.answerCbQuery("Haydovchi topilmadi.");
  }

  driver.status = "approved";
  save();

  await ctx.answerCbQuery("Haydovchi tasdiqlandi.");

  try {
    await ctx.editMessageText("✅ Haydovchi tasdiqlandi.");
  } catch (error) {
    console.error("Ariza xabarini yangilashda xato:", safeErrorMessage(error));
  }

  try {
    await bot.telegram.sendMessage(
      id,
      "🎉 Arizangiz tasdiqlandi! Baxti TAXI haydovchilar paneliga xush kelibsiz.",
      driverMenu,
    );
  } catch (error) {
    console.error(
      "Haydovchiga tasdiq xabari yuborilmadi:",
      safeErrorMessage(error),
    );
  }
});

// Haydovchini rad etish
bot.action(/^reject_(\d+)$/, async (ctx) => {
  if (!isAdmin(ctx.from.id)) {
    return ctx.answerCbQuery("Siz admin emassiz.");
  }

  const id = ctx.match[1];
  const driver = getDriver(id);

  if (!driver) {
    return ctx.answerCbQuery("Haydovchi topilmadi.");
  }

  driver.status = "rejected";
  save();

  await ctx.answerCbQuery("Ariza rad etildi.");

  try {
    await ctx.editMessageText("❌ Haydovchi arizasi rad etildi.");
  } catch (error) {
    console.error("Ariza xabarini yangilashda xato:", safeErrorMessage(error));
  }

  try {
    await bot.telegram.sendMessage(
      id,
      "❌ Afsuski, haydovchilik arizangiz rad etildi.",
    );
  } catch (error) {
    console.error(
      "Haydovchiga rad xabari yuborilmadi:",
      safeErrorMessage(error),
    );
  }
});

// Statistika
bot.command("stats", (ctx) => {
  if (!isAdmin(ctx.from.id)) {
    return ctx.reply("❌ Ruxsat yo'q.");
  }

  const orders = db.data.orders;

  return ctx.reply(
    `📊 BAXTI TAXI STATISTIKA\n\n` +
      `👥 Mijozlar: ${db.data.users.length}\n` +
      `🚘 Haydovchilar: ${db.data.drivers.length}\n` +
      `📦 Jami buyurtmalar: ${orders.length}\n` +
      `🟡 Kutilayotgan: ${
        orders.filter((o) => o.status === "waiting").length
      }\n` +
      `🚕 Faol: ${orders.filter((o) => o.status === "accepted").length}\n` +
      `🏁 Yakunlangan: ${
        orders.filter((o) => o.status === "completed").length
      }`,
  );
});

// Buyurtmalar ro'yxati
bot.command("orders", (ctx) => {
  if (!isAdmin(ctx.from.id)) {
    return ctx.reply("❌ Ruxsat yo'q.");
  }

  const orders = db.data.orders.slice(-10).reverse();

  if (!orders.length) {
    return ctx.reply("Buyurtmalar mavjud emas.");
  }

  for (const order of orders) {
    ctx.reply(
      `📦 #${order.id}\n` +
        `👤 Mijoz: ${order.customerName}\n` +
        `💰 ${money(order.price)}\n` +
        `📌 Holat: ${order.status}`,
    );
  }
});

// Haydovchilar ro'yxati
bot.command("drivers", (ctx) => {
  if (!isAdmin(ctx.from.id)) {
    return ctx.reply("❌ Ruxsat yo'q.");
  }

  if (!db.data.drivers.length) {
    return ctx.reply("Haydovchilar yo'q.");
  }

  for (const driver of db.data.drivers) {
    ctx.reply(
      `🚘 ${driver.name}\n` +
        `📱 ${driver.phone}\n` +
        `🚗 ${driver.car}\n` +
        `🔢 ${driver.plate}\n` +
        `📌 ${driver.status}\n` +
        `🆔 ${driver.id}`,
    );
  }
});

// ==================================
// XATOLAR VA ISHGA TUSHIRISH
// ==================================

bot.catch((error, ctx) => {
  console.error("Bot xatosi:", safeErrorMessage(error));

  if (ctx && ctx.chat) {
    ctx
      .reply("⚠️ Xatolik yuz berdi. Qayta urinib ko'ring.")
      .catch((replyError) =>
        console.error(
          "Xatolik xabarini yuborishda xato:",
          safeErrorMessage(replyError),
        ),
      );
  }
});

bot
  .launch()
  .then(() => {
    console.log("🚕 Baxti TAXI bot ishga tushdi!");
  })
  .catch((error) => {
    console.error(
      "Botni ishga tushirishda xato:",
      safeErrorMessage(error),
    );
    webServer.close(() => {
      process.exitCode = 1;
    });
  });

// Dasturni toza yopish
process.once("SIGINT", () => {
  bot.stop("SIGINT");
  webServer.close();
});

process.once("SIGTERM", () => {
  bot.stop("SIGTERM");
  webServer.close();
});
