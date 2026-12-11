if (process.env.NODE_ENV !== "production") {
  try {
    const dotenv = await import("dotenv");
    dotenv.config();
  } catch (error) {
    if (error.code !== "ERR_MODULE_NOT_FOUND") {
      throw error;
    }
  }
}

export default {
  token:
    process.env.TELEGRAM_BOT_TOKEN ||
    process.env.BOT_TOKEN ||
    process.env.TELEGRAM_TOKEN ||
    process.env.TOKEN ||
    "",

  city: process.env.CITY || "Guliston",

  adminIds: (process.env.ADMIN_IDS || "")
    .split(",")
    .map((id) => Number(id.trim()))
    .filter((id) => Number.isInteger(id) && id > 0),

  baseFare: Number(process.env.BASE_FARE || 5000),

  pricePerKm: Number(process.env.PRICE_PER_KM || 2000),

  minFare: Number(process.env.MIN_FARE || 5000),

  roadFactor: Number(process.env.ROAD_FACTOR || 1.3),
};
