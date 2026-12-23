// Отправка писем по SMTP без сторонних библиотек. Соединение всегда зашифровано:
// порт 465 - сразу TLS, остальные порты (587, 2525) - STARTTLS.
import { randomUUID } from "node:crypto";
import net from "node:net";
import tls from "node:tls";

const TIMEOUT = 10_000;
const CRLF = "\r\n";

// Кириллица в заголовках: слова по 39 байт в base64, чтобы строка была короче 76 знаков (RFC 2047).
function encodeHeader(value) {
  const text = String(value).replace(/[\r\n]+/g, " ");
  if (/^[\x20-\x7e]*$/.test(text)) return text;
  const words = [];
  let chunk = "";
  for (const char of text) {
    if (Buffer.byteLength(chunk + char) > 39) { words.push(chunk); chunk = ""; }
    chunk += char;
  }
  if (chunk) words.push(chunk);
  return words.map(word => `=?UTF-8?B?${Buffer.from(word).toString("base64")}?=`).join(`${CRLF} `);
}

function buildMessage({ from, to, subject, text }) {
  return [
    `From: ${encodeHeader("Сайт Таксимания")}${CRLF} <${from}>`,
    `To: ${to.map(address => `<${address}>`).join(", ")}`,
    `Subject: ${encodeHeader(subject)}`,
    `Date: ${new Date().toUTCString().replace("GMT", "+0000")}`,
    `Message-ID: <${randomUUID()}@${from.split("@")[1]}>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(text).toString("base64").replace(/.{76}/g, `$&${CRLF}`)
  ].join(CRLF);
}

// Ответы сервера: строки «250-...» продолжают ответ, «250 ...» заканчивает его.
function dialog(socket) {
  let buffer = "", lines = [], waiting = null, failure = null;
  const settle = () => {
    if (!waiting) return;
    if (failure) { waiting.reject(failure); waiting = null; return; }
    let end;
    while ((end = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, end).replace(/\r$/, "");
      buffer = buffer.slice(end + 1);
      lines.push(line);
      if (/^\d{3}-/.test(line)) continue;
      const reply = { code: Number(line.slice(0, 3)), lines };
      lines = [];
      waiting.resolve(reply);
      waiting = null;
      return;
    }
  };
  const onData = data => { buffer += data.toString("utf8"); settle(); };
  const onError = error => { failure = error; settle(); };
  const onClose = () => { failure ||= Error("почтовый сервер закрыл соединение"); settle(); };
  const onTimeout = () => socket.destroy(Error("почтовый сервер не ответил вовремя"));
  socket.setTimeout(TIMEOUT);
  socket.on("data", onData).on("error", onError).on("close", onClose).on("timeout", onTimeout);

  const read = () => new Promise((resolve, reject) => { waiting = { resolve, reject }; settle(); });
  return {
    async expect(codes, command, label = command) {
      if (command !== undefined) socket.write(command + CRLF);
      const reply = await read();
      if (!codes.includes(reply.code)) throw Error(`${label ? `${label}: ` : ""}${reply.lines.join(" ").slice(0, 300)}`);
      return reply;
    },
    release() {
      socket.off("data", onData).off("error", onError).off("close", onClose).off("timeout", onTimeout);
    }
  };
}

function connect({ host, port, secure }) {
  return new Promise((resolve, reject) => {
    const socket = secure ? tls.connect({ host, port, servername: host }) : net.connect({ host, port });
    const closed = () => reject(Error(`порт ${port} на ${host} недоступен. Проверьте адрес. Если он верный, исходящие почтовые порты закрывает хостинг: попросите его поддержку открыть порт ${port}`));
    const timer = setTimeout(() => { socket.destroy(); closed(); }, TIMEOUT);
    socket.once(secure ? "secureConnect" : "connect", () => { clearTimeout(timer); socket.removeAllListeners("error"); resolve(socket); });
    socket.once("error", error => {
      clearTimeout(timer);
      if (["ETIMEDOUT", "ECONNREFUSED", "EHOSTUNREACH", "ENETUNREACH"].includes(error.code)) closed();
      else reject(error.code === "ENOTFOUND" ? Error(`сервер ${host} не найден`) : error);
    });
  });
}

export async function sendMail({ host, port, login, password, from, to, subject, text, client = "localhost" }) {
  const secure = port === 465;
  let socket = await connect({ host, port, secure });
  try {
    let smtp = dialog(socket);
    await smtp.expect([220]);
    let hello = await smtp.expect([250], `EHLO ${client}`);
    if (!secure) {
      if (!hello.lines.some(line => /^\d{3}[ -]STARTTLS\b/i.test(line))) throw Error("сервер не поддерживает шифрование на этом порту, укажите 465 или 587");
      await smtp.expect([220], "STARTTLS");
      smtp.release();
      const plain = socket;
      socket = await new Promise((resolve, reject) => {
        const upgraded = tls.connect({ socket: plain, servername: host }, () => { upgraded.off("error", reject); resolve(upgraded); });
        upgraded.once("error", reject);
      });
      smtp = dialog(socket);
      hello = await smtp.expect([250], `EHLO ${client}`);
    }
    const methods = hello.lines.find(line => /^\d{3}[ -]AUTH\b/i.test(line)) || "";
    // Логин и пароль в текст ошибки не попадают: вместо команды в ней слово «Вход».
    if (/\bPLAIN\b/i.test(methods) || !methods) {
      await smtp.expect([235], `AUTH PLAIN ${Buffer.from(`\0${login}\0${password}`).toString("base64")}`, "Вход");
    } else {
      await smtp.expect([334], "AUTH LOGIN", "Вход");
      await smtp.expect([334], Buffer.from(login).toString("base64"), "Вход");
      await smtp.expect([235], Buffer.from(password).toString("base64"), "Вход");
    }
    await smtp.expect([250], `MAIL FROM:<${from}>`);
    for (const address of to) await smtp.expect([250, 251], `RCPT TO:<${address}>`);
    await smtp.expect([354], "DATA");
    // Тело в base64, поэтому строк, которые начинаются с точки, в письме нет.
    await smtp.expect([250], `${buildMessage({ from, to, subject, text })}${CRLF}.`, "Отправка");
    smtp.release();
    socket.on("error", () => {});
    socket.end(`QUIT${CRLF}`);
  } catch (error) {
    socket.on("error", () => {});
    socket.destroy();
    throw error;
  }
}
