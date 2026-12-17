/**
 * Envío de bytes a impresoras (proceso principal de la app de escritorio).
 * Módulo de Node sin Electron: se prueba con `node --test` (test/).
 *
 *  - network: térmicas de red (Ethernet/Wi-Fi), puerto 9100 "RAW".
 *  - windows: impresora instalada en Windows (USB, serial, compartida), por la
 *    cola de impresión con datos RAW (winspool.drv vía PowerShell, sin
 *    módulos nativos). El nombre de la impresora y el archivo viajan en
 *    variables de entorno: nunca se arman dentro del comando (sin inyección).
 *  - En Mac (y Linux) la misma impresora instalada va por CUPS: `lp -o raw`,
 *    con el nombre como argumento propio (execFile, sin shell).
 *
 * El tipo "windows" es el contrato con el sitio para "impresora instalada en
 * este computador"; se conserva el nombre aunque también sirva en Mac.
 */
"use strict";
const net = require("node:net");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFile } = require("node:child_process");

const MAX_BYTES = 1024 * 1024;
const HOST_RE = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}|[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*)$/;

/** Valida lo que llega desde la página. Lanza Error con mensaje en español. */
function validate(target, data) {
  if (!target || typeof target !== "object") throw new Error("Impresora inválida.");
  if (!(data instanceof Uint8Array) || data.length === 0) throw new Error("No hay nada que imprimir.");
  if (data.length > MAX_BYTES) throw new Error("El documento es demasiado grande.");
  if (target.kind === "network") {
    const port = Number(target.port ?? 9100);
    if (typeof target.host !== "string" || !HOST_RE.test(target.host)) throw new Error("Dirección de la impresora inválida.");
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Puerto inválido.");
    return { kind: "network", host: target.host, port };
  }
  if (target.kind === "windows") {
    if (typeof target.name !== "string" || !target.name.trim() || target.name.length > 256 || /[\0\r\n]/.test(target.name) || target.name.startsWith("-")) throw new Error("Nombre de impresora inválido.");
    return { kind: "windows", name: target.name };
  }
  throw new Error("Tipo de impresora desconocido.");
}

function sendNetwork(host, port, data, timeoutMs = 7000) {
  return new Promise((resolve, reject) => {
    const sock = net.connect({ host, port });
    let done = false;
    const finish = (err) => {
      if (done) return;
      done = true;
      sock.destroy();
      err ? reject(err) : resolve();
    };
    sock.setTimeout(timeoutMs, () => finish(new Error(`La impresora ${host}:${port} no respondió.`)));
    sock.on("error", (e) => finish(new Error(`No se pudo conectar con ${host}:${port} (${e.code || e.message}).`)));
    sock.on("connect", () => sock.end(Buffer.from(data), () => setTimeout(() => finish(), 150)));
  });
}

const PS_SCRIPT = `
$ErrorActionPreference = 'Stop'
$code = @"
using System; using System.Runtime.InteropServices;
public static class SystemPosRaw {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public class DOCINFO { [MarshalAs(UnmanagedType.LPWStr)] public string pDocName; [MarshalAs(UnmanagedType.LPWStr)] public string pOutputFile; [MarshalAs(UnmanagedType.LPWStr)] public string pDataType; }
  [DllImport("winspool.drv", EntryPoint = "OpenPrinterW", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool OpenPrinter(string name, out IntPtr h, IntPtr d);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool ClosePrinter(IntPtr h);
  [DllImport("winspool.drv", EntryPoint = "StartDocPrinterW", SetLastError = true, CharSet = CharSet.Unicode)] static extern int StartDocPrinter(IntPtr h, int level, [In, MarshalAs(UnmanagedType.LPStruct)] DOCINFO di);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool EndDocPrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool StartPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool EndPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool WritePrinter(IntPtr h, byte[] buf, int count, out int written);
  public static void Send(string printer, byte[] data) {
    IntPtr h;
    if (!OpenPrinter(printer, out h, IntPtr.Zero)) throw new Exception("No se pudo abrir la impresora (error " + Marshal.GetLastWin32Error() + ").");
    try {
      var di = new DOCINFO { pDocName = "SystemPOS", pDataType = "RAW" };
      if (StartDocPrinter(h, 1, di) == 0) throw new Exception("La impresora no aceptó el trabajo (error " + Marshal.GetLastWin32Error() + ").");
      try {
        StartPagePrinter(h);
        int w;
        if (!WritePrinter(h, data, data.Length, out w) || w != data.Length) throw new Exception("No se pudo enviar a la impresora (error " + Marshal.GetLastWin32Error() + ").");
        EndPagePrinter(h);
      } finally { EndDocPrinter(h); }
    } finally { ClosePrinter(h); }
  }
}
"@
Add-Type -TypeDefinition $code -Language CSharp
[SystemPosRaw]::Send($env:SYSTEMPOS_PRINTER, [System.IO.File]::ReadAllBytes($env:SYSTEMPOS_FILE))
`;

function sendWindowsRaw(name, data, { platform = process.platform, exec = execFile } = {}) {
  if (platform !== "win32") return Promise.reject(new Error("La impresión por la cola de Windows sólo funciona en Windows."));
  const file = path.join(os.tmpdir(), `systempos-${crypto.randomUUID()}.bin`);
  fs.writeFileSync(file, Buffer.from(data));
  return new Promise((resolve, reject) => {
    exec(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", PS_SCRIPT],
      { env: { ...process.env, SYSTEMPOS_PRINTER: name, SYSTEMPOS_FILE: file }, windowsHide: true, timeout: 20000 },
      (err, _stdout, stderr) => {
        fs.rm(file, { force: true }, () => {});
        if (err) {
          const msg = String(stderr || err.message).split("\n").find((l) => /impresora|error/i.test(l)) || "No se pudo imprimir.";
          reject(new Error(msg.trim()));
        } else resolve();
      },
    );
  });
}

/** Mac y Linux: impresora instalada (CUPS) con datos RAW. */
function sendCupsRaw(name, data, { exec = execFile } = {}) {
  const file = path.join(os.tmpdir(), `systempos-${crypto.randomUUID()}.bin`);
  fs.writeFileSync(file, Buffer.from(data));
  return new Promise((resolve, reject) => {
    exec("lp", ["-d", name, "-o", "raw", "-t", "SystemPOS", "--", file], { timeout: 20000 }, (err, _stdout, stderr) => {
      fs.rm(file, { force: true }, () => {});
      if (err) reject(new Error(String(stderr || err.message).trim().split("\n")[0] || "No se pudo imprimir."));
      else resolve();
    });
  });
}

/** Envía los bytes a la impresora indicada. */
async function sendRaw(target, data, deps = {}) {
  const t = validate(target, data);
  if (t.kind === "network") return sendNetwork(t.host, t.port, data);
  const platform = deps.platform ?? process.platform;
  return platform === "win32" ? sendWindowsRaw(t.name, data, deps) : sendCupsRaw(t.name, data, deps);
}

module.exports = { validate, sendNetwork, sendWindowsRaw, sendCupsRaw, sendRaw, PS_SCRIPT };
