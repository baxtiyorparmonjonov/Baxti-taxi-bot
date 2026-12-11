import { Markup } from "telegraf";

export function mainMenuButtons() {
  return Markup.keyboard([
    ["🚕 Taksi chaqirish"],
    ["👨‍✈️ Haydovchi bo‘lish"],
    ["📦 Haydovchi paneli"],
    ["📋 Mening buyurtmalarim"],
    ["ℹ️ Yordam"],
  ]).resize();
}

export function driverMenuButtons() {
  return Markup.keyboard([
    ["📦 Yangi buyurtmalar"],
    ["🟢 Faol buyurtmam"],
    ["🚘 Mening profilim"],
    ["⬅️ Bosh menyu"],
  ]).resize();
}

export function locationMenu(text) {
  return Markup.keyboard([
    [Markup.button.locationRequest(text)],
    ["⬅️ Bosh menyu"],
  ]).resize();
}

function contactMenu() {
  return Markup.keyboard([
    [Markup.button.contactRequest("📱 Telefon raqamni yuborish")],
    ["⬅️ Bosh menyu"],
  ]).resize();
}

function removeKeyboard() {
  return Markup.removeKeyboard();
}

module.exports = {
  mainMenu,
  driverMenu,
  locationMenu,
  contactMenu,
  removeKeyboard,
};
