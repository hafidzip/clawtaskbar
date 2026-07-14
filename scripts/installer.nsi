; =============================================================================
; ClawTaskbar — NSIS Installer Script
; Usage:  makensis /DAPP_VERSION=1.0.0 scripts\installer.nsi
; =============================================================================

!ifndef APP_VERSION
  !define APP_VERSION "0.0.0"
!endif

!define APP_NAME       "ClawTaskbar"
!define APP_EXE        "ClawTaskbar.exe"
!define PUBLISHER      "ClawTaskbar"
; 1. Changed to $LOCALAPPDATA
!define INSTALL_DIR    "$LOCALAPPDATA\${APP_NAME}"
!define UNINSTALL_KEY  "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_NAME}"
!define STARTUP_KEY    "Software\Microsoft\Windows\CurrentVersion\Run"

!ifndef APP_ARCH
  !define APP_ARCH     "x64"
!endif

; Output EXE lives at project root
; makensis is called from project root: makensis scripts/installer.nsi
; NSIS resolves paths relative to the .nsi file location, so !cd .. goes to project root
!cd ".."

OutFile "ClawTaskbar-v${APP_VERSION}-windows-${APP_ARCH}-setup.exe"

; ── General settings ──────────────────────────────────────────────────────────
Name              "${APP_NAME} ${APP_VERSION}"
InstallDir        "${INSTALL_DIR}"
; 4a. Switched Registry root to HKCU
InstallDirRegKey  HKCU "Software\${APP_NAME}" "InstallDir"
; 3. Lowered execution level to user (no admin rights needed for AppData)
RequestExecutionLevel user
SetCompressor     /SOLID lzma
Unicode           True

; ── Modern UI ─────────────────────────────────────────────────────────────────
!include "MUI2.nsh"

!define MUI_ABORTWARNING

; ── Installer / Uninstaller window icon (the .ico shown in the wizard title bar)
!define MUI_ICON   "icon.ico"
!define MUI_UNICON "icon.ico"

; ── Optional: header banner image (150×57 px BMP, shown top-right of each page)
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_BITMAP "icons\installer_header.bmp"
!define MUI_HEADERIMAGE_RIGHT

; ── Optional: sidebar image on Welcome & Finish pages (164×314 px BMP)
!define MUI_WELCOMEFINISHPAGE_BITMAP "icons\installer_sidebar.bmp"

; Installer pages
!insertmacro MUI_PAGE_WELCOME
; 2. REMOVED MUI_PAGE_DIRECTORY to prevent the user from changing the path
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN          "$INSTDIR\${APP_EXE}"
!define MUI_FINISHPAGE_RUN_TEXT     "Launch ${APP_NAME}"
!insertmacro MUI_PAGE_FINISH

; Uninstaller pages
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

; ── Install section ───────────────────────────────────────────────────────────
Section "Install"
  ; Set context to Current User (ensures shortcuts and AppData use user-specific folders)
  SetShellVarContext current

  SetOutPath "$INSTDIR"

  ; Copy all contents of Release/ into the install directory
  File /r "Release\*"

  ; Start Menu shortcuts
  CreateDirectory "$SMPROGRAMS\${APP_NAME}"
  CreateShortcut  "$SMPROGRAMS\${APP_NAME}\${APP_NAME}.lnk" "$INSTDIR\${APP_EXE}"
  CreateShortcut  "$SMPROGRAMS\${APP_NAME}\Uninstall ${APP_NAME}.lnk" "$INSTDIR\Uninstall.exe"

  ; Desktop shortcut
  CreateShortcut  "$DESKTOP\${APP_NAME}.lnk" "$INSTDIR\${APP_EXE}"

  ; Write uninstaller binary
  WriteUninstaller "$INSTDIR\Uninstall.exe"

  ; 4b. Register in Add/Remove Programs (HKCU instead of HKLM)
  WriteRegStr   HKCU "Software\${APP_NAME}" "InstallDir" "$INSTDIR"
  WriteRegStr   HKCU "${UNINSTALL_KEY}" "DisplayName"     "${APP_NAME}"
  WriteRegStr   HKCU "${UNINSTALL_KEY}" "DisplayVersion"  "${APP_VERSION}"
  WriteRegStr   HKCU "${UNINSTALL_KEY}" "Publisher"       "${PUBLISHER}"
  WriteRegStr   HKCU "${UNINSTALL_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr   HKCU "${UNINSTALL_KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoModify"        1
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoRepair"        1
  WriteRegStr   HKCU "${STARTUP_KEY}" "${APP_NAME}" '"$INSTDIR\${APP_EXE}"'
SectionEnd

; ── Uninstall section ─────────────────────────────────────────────────────────
Section "Uninstall"
  ; Set context to Current User for uninstallation as well
  SetShellVarContext current

  ; Remove all installed files and directories
  RMDir /r "$INSTDIR"

  ; Remove Start Menu folder
  Delete "$SMPROGRAMS\${APP_NAME}\${APP_NAME}.lnk"
  Delete "$SMPROGRAMS\${APP_NAME}\Uninstall ${APP_NAME}.lnk"
  RMDir  "$SMPROGRAMS\${APP_NAME}"

  ; Remove Desktop shortcut
  Delete "$DESKTOP\${APP_NAME}.lnk"

  ; 4c. Remove registry entries from HKCU
  DeleteRegKey HKCU "${UNINSTALL_KEY}"
  DeleteRegKey HKCU "Software\${APP_NAME}"
  DeleteRegValue HKCU "${STARTUP_KEY}" "${APP_NAME}"
SectionEnd
