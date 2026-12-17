// Пароль админов (Мухаммада и Эмины) → пароль их аккаунтов в Supabase.
// Сам пароль в код сайта не попадает: сайт так же превращает введённый пароль в эту строку,
// а проверяет её сервер Supabase.
//
// Запуск:
//   node tools/admin-password.mjs "<пароль админов>"
//
// Выведенную строку поставьте паролем обоим аккаунтам (muhammad@example.com и emina@example.com)
// в Supabase → Authentication → Users.

import { createHash } from "node:crypto";

const SALT = "muhammad-emina"; // как siteKey в assets/config.js
const pw = (process.argv[2] || "").trim();
if (!pw) {
  console.error('Нужен пароль: node tools/admin-password.mjs "<пароль>"');
  process.exit(1);
}
console.log(createHash("sha256").update(`${SALT}:admin:${pw}`, "utf8").digest("hex"));
