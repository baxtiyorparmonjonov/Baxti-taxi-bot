import { Markup } from "telegraf";

export function mainMenuButtons() {
  return Markup.keyboard([
    ["🚕 Taksi chaqirish"],
    ["📦 Haydovchi paneli"],
    ["👤 Mening profilim"],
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

export function contactMenu() {
  return Markup.keyboard([
    [Markup.button.contactRequest("📱 Telefon raqamni yuborish")],
    ["⬅️ Bosh menyu"],
  ]).resize();
}

export function removeKeyboard() {
  return Markup.removeKeyboard();
}
