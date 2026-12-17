/**
 * Compila los instaladores de SystemPOS Caja DESDE LINUX (también sirve en Mac
 * o Windows), sin Wine ni hdiutil:
 *
 *   Windows → dist/SystemPOS-Setup-<v>.exe
 *     1. electron-builder arma dist/win-unpacked (sin editar el .exe).
 *     2. resedit pone el ícono y los datos de SystemPOS en SystemPOS.exe.
 *     3. makensis (NSIS nativo) arma el instalador con installer/windows.nsi.
 *   Mac → dist/SystemPOS-<v>-mac-arm64.zip y dist/SystemPOS-<v>-mac-x64.zip
 *     1. @electron/packager arma SystemPOS.app para cada arquitectura.
 *     2. rcodesign la firma "ad-hoc" (sin certificado). Los Mac con chip Apple
 *        no abren apps sin ninguna firma.
 *     3. zip -y (conserva los enlaces simbólicos de los frameworks).
 *     Un .dmg sólo se puede crear en un Mac (npm run dist:mac).
 *
 * Requisitos: npm install (en apps/escritorio), makensis, zip y rcodesign
 * (apple-codesign) en el PATH o en la variable RCODESIGN.
 *
 *   node installer/build.mjs            → Windows y Mac
 *   node installer/build.mjs win|mac    → sólo uno
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as ResEdit from "resedit";
import * as PE from "pe-library";
import png2icons from "png2icons";
import { packager } from "@electron/packager";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.join(ROOT, "dist");
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const VERSION = pkg.version;
const PNG = fs.readFileSync(path.join(ROOT, "build", "icon.png"));
const only = process.argv[2];
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: "inherit", cwd: ROOT, ...opts });
fs.mkdirSync(DIST, { recursive: true });

function buildWindows() {
  const unpacked = path.join(DIST, "win-unpacked");
  fs.rmSync(unpacked, { recursive: true, force: true });
  run("npx", ["electron-builder", "--win", "dir", "--x64", "-c.win.signAndEditExecutable=false"]);

  const ico = png2icons.createICO(PNG, png2icons.BICUBIC, 0, false, true);
  const icoPath = path.join(DIST, "icon.ico");
  fs.writeFileSync(icoPath, ico);

  const exePath = path.join(unpacked, `${pkg.productName}.exe`);
  const exe = PE.NtExecutable.from(fs.readFileSync(exePath));
  const res = PE.NtExecutableResource.from(exe);
  const [group] = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, group?.id ?? 1, group?.lang ?? 1033, ResEdit.Data.IconFile.from(ico).icons.map((i) => i.data));
  const [vi] = ResEdit.Resource.VersionInfo.fromEntries(res.entries);
  const [a, b, c] = VERSION.split(".").map(Number);
  vi.setFileVersion(a, b, c, 0, 1033);
  vi.setProductVersion(a, b, c, 0, 1033);
  const langs = vi.getAllLanguagesForStringValues();
  for (const l of langs.length ? langs : [{ lang: 1033, codepage: 1200 }]) {
    vi.setStringValues(l, { FileDescription: "SystemPOS Caja", ProductName: "SystemPOS", CompanyName: "SystemPOS", LegalCopyright: "SystemPOS", InternalName: "SystemPOS", OriginalFilename: "SystemPOS.exe", FileVersion: VERSION, ProductVersion: VERSION });
  }
  vi.outputToResourceEntries(res.entries);
  res.outputResource(exe);
  fs.writeFileSync(exePath, Buffer.from(exe.generate()));

  const out = path.join(DIST, `SystemPOS-Setup-${VERSION}.exe`);
  run("makensis", ["-V2", `-DVERSION=${VERSION}`, `-DSRC=${unpacked}`, `-DICON=${icoPath}`, `-DOUT=${out}`, path.join(ROOT, "installer", "windows.nsi")]);
  console.log("✓", out);
}

async function buildMac() {
  const outDir = path.join(DIST, "mac");
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  const icns = path.join(outDir, "icon.icns");
  fs.writeFileSync(icns, png2icons.createICNS(PNG, png2icons.BICUBIC, 0));
  const keep = new Set(["", "/package.json", ...pkg.build.files.map((f) => `/${f}`), "/build"]);
  const apps = await packager({
    dir: ROOT, out: outDir, overwrite: true, platform: "darwin", arch: ["arm64", "x64"],
    name: pkg.productName, executableName: pkg.productName, appBundleId: pkg.build.appId,
    appCategoryType: "public.app-category.business", appVersion: VERSION, buildVersion: VERSION, appCopyright: "SystemPOS",
    icon: icns, asar: true, electronVersion: pkg.devDependencies.electron, prune: false,
    ignore: (p) => !keep.has(p),
    extendInfo: { CFBundleDisplayName: "SystemPOS", NSHumanReadableCopyright: "SystemPOS" },
  });
  const rcodesign = process.env.RCODESIGN || "rcodesign";
  for (const dir of apps) {
    const arch = dir.endsWith("arm64") ? "arm64" : "x64";
    const app = path.join(dir, `${pkg.productName}.app`);
    run(rcodesign, ["sign", app]);
    const zip = path.join(DIST, `SystemPOS-${VERSION}-mac-${arch}.zip`);
    fs.rmSync(zip, { force: true });
    run("zip", ["-qry", "-9", zip, `${pkg.productName}.app`], { cwd: dir });
    console.log("✓", zip);
  }
}

if (!only || only === "win") buildWindows();
if (!only || only === "mac") await buildMac();
