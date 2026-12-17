; Instalador de SystemPOS Caja para Windows (NSIS).
; Se compila en Linux o Windows con `makensis` (ver scripts/build-installers.sh):
; no necesita Wine. Instala por usuario (sin permisos de administrador) en
; %LOCALAPPDATA%\Programs\SystemPOS, con accesos directos y desinstalador.
; Los datos de la app (sesión, caja elegida, impresoras) viven en %APPDATA% y
; no se tocan al actualizar ni al desinstalar.

Unicode true
SetCompressor /SOLID lzma
RequestExecutionLevel user

!ifndef VERSION
  !error "Falta -DVERSION=x.y.z"
!endif
!ifndef SRC
  !error "Falta -DSRC=<carpeta win-unpacked>"
!endif
!ifndef OUT
  !define OUT "SystemPOS-Setup-${VERSION}.exe"
!endif
!ifndef ICON
  !define ICON "..\build\icon.ico"
!endif

!define APP "SystemPOS"
!define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP}"

Name "SystemPOS Caja"
OutFile "${OUT}"
InstallDir "$LOCALAPPDATA\Programs\${APP}"
InstallDirRegKey HKCU "Software\${APP}" "InstallDir"
BrandingText "SystemPOS ${VERSION}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=1034 "ProductName" "SystemPOS"
VIAddVersionKey /LANG=1034 "FileDescription" "Instalador de SystemPOS Caja"
VIAddVersionKey /LANG=1034 "CompanyName" "SystemPOS"
VIAddVersionKey /LANG=1034 "LegalCopyright" "SystemPOS"
VIAddVersionKey /LANG=1034 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=1034 "ProductVersion" "${VERSION}"

!include "MUI2.nsh"
!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\${APP}.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Abrir SystemPOS Caja"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Spanish"

Section "SystemPOS Caja" SecMain
  ; Si la app está abierta, se cierra para poder reemplazar los archivos.
  nsExec::Exec 'taskkill /IM "${APP}.exe" /F'
  Sleep 800
  ; Actualización: se borra la versión anterior sólo si la carpeta es de SystemPOS.
  IfFileExists "$INSTDIR\${APP}.exe" 0 +2
    RMDir /r "$INSTDIR"
  SetOutPath "$INSTDIR"
  File /r "${SRC}\*.*"
  File "/oname=icon.ico" "${ICON}"
  WriteUninstaller "$INSTDIR\Desinstalar SystemPOS.exe"

  CreateShortCut "$DESKTOP\${APP}.lnk" "$INSTDIR\${APP}.exe" "" "$INSTDIR\${APP}.exe" 0
  CreateShortCut "$SMPROGRAMS\${APP}.lnk" "$INSTDIR\${APP}.exe" "" "$INSTDIR\${APP}.exe" 0

  WriteRegStr HKCU "Software\${APP}" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayName" "SystemPOS Caja"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINST_KEY}" "Publisher" "SystemPOS"
  WriteRegStr HKCU "${UNINST_KEY}" "URLInfoAbout" "https://systempos.app"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayIcon" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "${UNINST_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINST_KEY}" "UninstallString" '"$INSTDIR\Desinstalar SystemPOS.exe"'
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /IM "${APP}.exe" /F'
  Sleep 800
  Delete "$DESKTOP\${APP}.lnk"
  Delete "$SMPROGRAMS\${APP}.lnk"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "${UNINST_KEY}"
  DeleteRegKey HKCU "Software\${APP}"
SectionEnd
