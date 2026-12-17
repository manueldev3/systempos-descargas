# SystemPOS · descargas

Instaladores de **SystemPOS Caja**, la app del cajero de [systempos.app](https://systempos.app) para Windows y Mac.

Descárgala desde **Mi cuenta** en systempos.app o desde la sección [Releases](https://github.com/manueldev3/systempos-descargas/releases/latest):

| Sistema | Archivo |
|---|---|
| Windows 10 u 11 (64 bits) | `SystemPOS-Setup-<versión>.exe` |
| Mac con chip Apple (M1 o más nuevo) | `SystemPOS-<versión>-mac-arm64.zip` |
| Mac con Intel | `SystemPOS-<versión>-mac-x64.zip` |

**Primera vez:**
- **Windows:** si aparece «Editor desconocido», elige *Más información → Ejecutar de todas formas*.
- **Mac:** abre el .zip y arrastra SystemPOS a Aplicaciones. Si macOS no la deja abrir, ve a *Ajustes del Sistema → Privacidad y seguridad → Abrir igualmente*.

## Cómo se publica una versión
`escritorio/` es una copia de `apps/escritorio` del repositorio del sitio, que es la fuente.
1. Copia los cambios aquí y sube la versión en `escritorio/package.json`.
2. Haz push a `main`. La acción **Publicar instaladores** compila en Linux: el .exe con NSIS y los .zip de Mac con firma ad-hoc.
3. La acción crea el release `vX.Y.Z` con los tres archivos y `SHA256SUMS.txt`.
4. En el sitio, actualiza `public/descargas/windows.json` y `mac.json`.

---
Hecho con ❤️ por [Manuel Fernández](https://manueldeveloper.com)
