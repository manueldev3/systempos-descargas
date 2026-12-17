/** Transporte de impresión de la app de escritorio. Ejecuta: npm test (en apps/escritorio) */
"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const net = require("node:net");
const fs = require("node:fs");
const { validate, sendRaw, sendWindowsRaw, PS_SCRIPT } = require("../transport.cjs");

const bytes = new Uint8Array([0x1b, 0x40, 0x48, 0x6f, 0x6c, 0x61, 0x0a, 0x1d, 0x56, 66, 0]);

test("impresora de red: llegan exactamente los bytes", async () => {
  const received = [];
  const server = net.createServer((s) => s.on("data", (d) => received.push(...d)));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  await sendRaw({ kind: "network", host: "127.0.0.1", port: server.address().port }, bytes);
  await new Promise((r) => setTimeout(r, 100));
  server.close();
  assert.deepEqual(received, [...bytes]);
});

test("impresora de red apagada: error claro", async () => {
  await assert.rejects(sendRaw({ kind: "network", host: "127.0.0.1", port: 1 }, bytes), /No se pudo conectar/);
});

test("validación de lo que llega desde la página", () => {
  assert.throws(() => validate({ kind: "network", host: "1.2.3.4; rm -rf /", port: 9100 }, bytes), /inválida/);
  assert.throws(() => validate({ kind: "network", host: "10.0.0.5", port: 70000 }, bytes), /Puerto/);
  assert.throws(() => validate({ kind: "windows", name: "" }, bytes), /inválido/);
  assert.throws(() => validate({ kind: "windows", name: "EPSON\nX" }, bytes), /inválido/);
  assert.throws(() => validate({ kind: "usb" }, bytes), /desconocido/);
  assert.throws(() => validate({ kind: "windows", name: "EPSON" }, new Uint8Array()), /nada que imprimir/);
  assert.throws(() => validate({ kind: "windows", name: "EPSON" }, "texto"), /nada que imprimir/);
  assert.deepEqual(validate({ kind: "network", host: "impresora-cocina.local" }, bytes), { kind: "network", host: "impresora-cocina.local", port: 9100 });
});

test("cola de Windows: el nombre viaja en variables de entorno, no en el comando", async () => {
  let call;
  const exec = (cmd, args, opts, cb) => { call = { cmd, args, opts }; cb(null, "", ""); };
  await sendWindowsRaw('EPSON TM-T20"; Remove-Item C:\\ -Recurse', bytes, { platform: "win32", exec });
  assert.equal(call.cmd, "powershell.exe");
  assert.ok(!call.args.join(" ").includes("EPSON"), "el nombre no va en el comando");
  assert.equal(call.opts.env.SYSTEMPOS_PRINTER, 'EPSON TM-T20"; Remove-Item C:\\ -Recurse');
  assert.ok(PS_SCRIPT.includes('pDataType = "RAW"') && PS_SCRIPT.includes("$env:SYSTEMPOS_PRINTER"));
});

test("cola de Windows fuera de Windows: mensaje claro", async () => {
  await assert.rejects(sendWindowsRaw("X", bytes, { platform: "linux" }), /sólo funciona en Windows/);
});

test("Mac: la impresora instalada va por CUPS en RAW, con el nombre como argumento", async () => {
  let call, sent;
  const exec = (cmd, args, _opts, cb) => { call = { cmd, args }; sent = fs.readFileSync(args.at(-1)); cb(null, "", ""); };
  await sendRaw({ kind: "windows", name: "EPSON_TM_T20; rm -rf ~" }, bytes, { platform: "darwin", exec });
  assert.equal(call.cmd, "lp");
  assert.deepEqual(call.args.slice(0, 4), ["-d", "EPSON_TM_T20; rm -rf ~", "-o", "raw"]);
  assert.deepEqual([...sent], [...bytes]);
  assert.throws(() => validate({ kind: "windows", name: "-oalgo" }, bytes), /inválido/);
});
