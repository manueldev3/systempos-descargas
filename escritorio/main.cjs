/**
 * SystemPOS Caja para Windows y Mac (Electron).
 *
 * La app es SÓLO DE CAJERO: abre systempos.app/caja, donde se inicia sesión con
 * la cuenta del sitio y se elige el negocio y la caja de este computador (un
 * cajero necesita la contraseña de un administrador). Después el sitio,
 * al reconocer la app por el User-Agent, muestra sólo el punto de venta, las
 * mesas, las ventas con el cierre de caja y las impresoras.
 *
 * Además le da al sitio un puente para imprimir DIRECTO: listar impresoras del
 * computador, enviar ESC/POS (cola de Windows, CUPS en Mac o red) y abrir el
 * cajón. El formato lo arma el sitio. Vende sin conexión gracias al service
 * worker y la caché de Firestore del sitio.
 *
 *   SystemPOS            → systempos.app
 *   SystemPOS --dev      → dev.systempos.app
 *   (sin empaquetar) --url=http://localhost:3000  → pruebas locales
 */
"use strict";
const { app, BrowserWindow, ipcMain, shell, Menu, dialog, net } = require("electron");
const path = require("node:path");
const { sendRaw } = require("./transport.cjs");

const VERSION = app.getVersion();
/** Plataforma para el sitio (User-Agent) y para el aviso de versiones. */
const PLATFORM = process.platform === "darwin" ? "mac" : "windows";
const DEV = process.argv.includes("--dev") || process.env.SYSTEMPOS_ENV === "dev";
const LOCAL_URL = !app.isPackaged ? (process.argv.find((a) => a.startsWith("--url=")) || "").slice(6) : "";
const ORIGIN = LOCAL_URL ? new URL(LOCAL_URL).origin : DEV ? "https://dev.systempos.app" : "https://systempos.app";
const START = `${ORIGIN}/caja`;
const CHANGE = `${ORIGIN}/caja?cambiar=1`;

/** Sólo estas páginas pueden usar el puente de impresión. */
const TRUSTED = new Set(["systempos.app", "dev.systempos.app", ...(LOCAL_URL ? [new URL(LOCAL_URL).hostname] : [])]);
/** Además se pueden abrir dentro de la app (inicio de sesión, pagos). */
const INSIDE = [/\.firebaseapp\.com$/, /(^|\.)wompi\.co$/];

const isTrusted = (url) => {
  try {
    const u = new URL(url);
    return (u.protocol === "https:" || (LOCAL_URL && u.protocol === "http:")) && TRUSTED.has(u.hostname);
  } catch {
    return false;
  }
};
const canOpenInside = (url) => {
  try {
    const u = new URL(url);
    return isTrusted(url) || (u.protocol === "https:" && INSIDE.some((re) => re.test(u.hostname)));
  } catch {
    return false;
  }
};

// Sin diálogo de impresión: window.print() va directo a la impresora predeterminada
// (respaldo para impresoras que no son ESC/POS).
app.commandLine.appendSwitch("kiosk-printing");

let win = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1366,
    height: 860,
    minWidth: 1024,
    minHeight: 640,
    title: "SystemPOS Caja",
    icon: path.join(__dirname, "build", "icon.png"),
    autoHideMenuBar: true,
    backgroundColor: "#ffffff",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
      additionalArguments: [`--systempos-version=${VERSION}`],
    },
  });
  // El sitio reconoce la app por esto: modo caja, impresión directa y sin "Continuar con Google".
  win.webContents.setUserAgent(`${win.webContents.getUserAgent()} SystemPOSApp/${VERSION} (${PLATFORM})`);

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (canOpenInside(url)) return { action: "allow" };
    shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (!canOpenInside(url) && !url.startsWith("file://")) {
      e.preventDefault();
      shell.openExternal(url);
    }
  });
  // Sin internet y sin copia guardada (primera vez): página propia con "Reintentar".
  win.webContents.on("did-fail-load", (_e, code, _desc, url, isMainFrame) => {
    if (isMainFrame && code !== -3 && isTrusted(url)) win.loadFile(path.join(__dirname, "offline.html"), { query: { url: START } });
  });

  win.loadURL(START);
}

/** Toda llamada al puente debe venir de una página de SystemPOS. */
function assertTrusted(event) {
  const url = event.senderFrame?.url ?? "";
  if (!isTrusted(url)) throw new Error("Origen no autorizado.");
}

ipcMain.handle("printers:list", async (event) => {
  assertTrusted(event);
  const list = await event.sender.getPrintersAsync();
  return list.map((p) => ({ name: p.name, displayName: p.displayName || p.name, isDefault: Boolean(p.isDefault), description: p.description || "" }));
});

ipcMain.handle("printers:raw", async (event, target, data) => {
  assertTrusted(event);
  await sendRaw(target, data instanceof Uint8Array ? data : new Uint8Array(data ?? []));
  return true;
});

/** Releases públicos con los instaladores (no caben en el repo del sitio). */
const RELEASES = "https://github.com/manueldev3/systempos-descargas/releases/download/";
/** Sólo el propio sitio, su Firebase Storage o los releases de SystemPOS. */
const isDownloadUrl = (u) =>
  isTrusted(u.href) || (u.protocol === "https:" && (u.hostname === "firebasestorage.googleapis.com" || (u.href.startsWith(RELEASES) && !u.pathname.includes(".."))));

/** Aviso de versión nueva de la app (la web se actualiza sola; esto es sólo el "cascarón"). */
async function checkUpdate() {
  try {
    const res = await net.fetch(`${ORIGIN}/descargas/${PLATFORM}.json`, { cache: "no-store" });
    if (!res.ok) return;
    const info = await res.json();
    if (typeof info.version !== "string" || !newer(info.version, VERSION)) return;
    const { response } = await dialog.showMessageBox(win, {
      type: "info",
      buttons: ["Descargar", "Más tarde"],
      defaultId: 0,
      title: "Nueva versión de SystemPOS",
      message: `Hay una nueva versión de la app (${info.version}).`,
      detail: "Tus datos y ventas no se pierden al actualizar.",
    });
    // En un Mac con Intel se baja la variante x64 (mac.json → alt).
    const raw = PLATFORM === "mac" && process.arch === "x64" && typeof info.alt?.url === "string" ? info.alt.url : info.url;
    const url = typeof raw === "string" ? new URL(raw, ORIGIN) : null;
    if (response === 0 && url && isDownloadUrl(url)) shell.openExternal(url.href);
  } catch {
    /* sin conexión: se revisa la próxima vez */
  }
}
const newer = (a, b) => {
  const pa = a.split(".").map(Number), pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  return false;
};

function buildMenu() {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: "SystemPOS",
        submenu: [
          { label: "Vender", click: () => win?.loadURL(START) },
          { label: "Cambiar negocio o caja", click: () => win?.loadURL(CHANGE) },
          { label: "Recargar", accelerator: "F5", click: () => win?.webContents.reload() },
          { type: "separator" },
          { label: "Pantalla completa", accelerator: "F11", click: () => win?.setFullScreen(!win.isFullScreen()) },
          ...(DEV || LOCAL_URL ? [{ label: "Herramientas de desarrollo", accelerator: "F12", click: () => win?.webContents.toggleDevTools() }] : []),
          { type: "separator" },
          { label: `Versión ${VERSION}${DEV ? " (dev)" : ""}`, enabled: false },
          { role: "quit", label: "Salir" },
        ],
      },
      // En Mac, copiar y pegar (⌘C / ⌘V) sólo funcionan si existe el menú Edición.
      {
        label: "Edición",
        submenu: [
          { role: "undo", label: "Deshacer" },
          { role: "redo", label: "Rehacer" },
          { type: "separator" },
          { role: "cut", label: "Cortar" },
          { role: "copy", label: "Copiar" },
          { role: "paste", label: "Pegar" },
          { role: "selectAll", label: "Seleccionar todo" },
        ],
      },
    ]),
  );
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
  app.whenReady().then(() => {
    buildMenu();
    createWindow();
    setTimeout(checkUpdate, 10_000);
  });
  app.on("window-all-closed", () => app.quit());
}
