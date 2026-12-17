/**
 * Puente seguro entre el sitio y la app (contextIsolation + sandbox). Sólo se
 * expone en las páginas de SystemPOS; el proceso principal vuelve a validar
 * el origen de cada llamada.
 */
"use strict";
const { contextBridge, ipcRenderer } = require("electron");

const TRUSTED = ["systempos.app", "dev.systempos.app", "localhost", "127.0.0.1"];
const version = (process.argv.find((a) => a.startsWith("--systempos-version=")) || "").split("=")[1] || "0.0.0";

if (TRUSTED.includes(window.location.hostname)) {
  contextBridge.exposeInMainWorld("systempos", {
    version,
    listPrinters: () => ipcRenderer.invoke("printers:list"),
    sendRaw: (target, data) => ipcRenderer.invoke("printers:raw", target, data),
  });
}
