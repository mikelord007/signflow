Unicode True
RequestExecutionLevel user
SetCompressor zlib
Name "SignFlow"
OutFile "${OUT}"
!define ROOT "$LOCALAPPDATA\Programs\SignFlow"
!define ENTRY "Software\Microsoft\Windows\CurrentVersion\Uninstall\SignFlow"
InstallDir "${ROOT}"
VIProductVersion "0.5.1.0"
VIAddVersionKey /LANG=1033 "ProductName" "SignFlow"
VIAddVersionKey /LANG=1033 "FileDescription" "SignFlow per-user installer"
VIAddVersionKey /LANG=1033 "LegalCopyright" "SignFlow contributors"
VIAddVersionKey /LANG=1033 "FileVersion" "0.5.1"
VIAddVersionKey /LANG=1033 "ProductVersion" "0.5.1"
!include "MUI2.nsh"
!define MUI_ICON "${STAGE}\resources\app\icon.ico"
!define MUI_UNICON "${STAGE}\resources\app\icon.ico"
!define MUI_WELCOMEPAGE_TEXT "SignFlow 0.5.1 is an unsigned Windows preview.$\r$\n$\r$\nIt installs for this user. If SignFlow is running, quit it from the notification area before continuing."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
; Start always uses the existing shortcut, including the private local launcher.
!define MUI_FINISHPAGE_TEXT "Open SignFlow from the Start menu."
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

!macro CheckClosed
  IfFileExists "${ROOT}\SignFlow.exe" 0 done
  FileOpen $0 "${ROOT}\SignFlow.exe" a
  IfErrors busy
  FileClose $0
  Goto done
  busy:
    MessageBox MB_ICONEXCLAMATION|MB_OK "Quit SignFlow from the notification area, then try again." /SD IDOK
    Abort
  done:
!macroend
Section "SignFlow"
  SetShellVarContext current
  SetRegView 64
  !insertmacro CheckClosed
  SetOutPath "${ROOT}"
  File /r "${STAGE}\*"
  WriteUninstaller "${ROOT}\Uninstall.exe"
  ; Preserve an existing local broker shortcut when upgrading in place.
  IfFileExists "${ROOT}\SignFlowLauncher.exe" 0 createLink
  IfFileExists "$SMPROGRAMS\SignFlow.lnk" linkReady
  createLink:
  CreateShortCut "$SMPROGRAMS\SignFlow.lnk" "${ROOT}\SignFlow.exe" "" "${ROOT}\resources\app\icon.ico"
  linkReady:
  WriteRegStr HKCU "${ENTRY}" "DisplayName" "SignFlow"
  WriteRegStr HKCU "${ENTRY}" "DisplayVersion" "0.5.1"
  WriteRegStr HKCU "${ENTRY}" "Publisher" "SignFlow"
  WriteRegStr HKCU "${ENTRY}" "InstallLocation" "${ROOT}"
  WriteRegStr HKCU "${ENTRY}" "DisplayIcon" "${ROOT}\resources\app\icon.ico"
  WriteRegStr HKCU "${ENTRY}" "UninstallString" '"${ROOT}\Uninstall.exe"'
  WriteRegDWORD HKCU "${ENTRY}" "NoModify" 1
  WriteRegDWORD HKCU "${ENTRY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  SetRegView 64
  !insertmacro CheckClosed
  Delete "$SMPROGRAMS\SignFlow.lnk"
  DeleteRegKey HKCU "${ENTRY}"
  Delete "${ROOT}\resources\app\*.js"
  Delete "${ROOT}\resources\app\*.cjs"
  Delete "${ROOT}\resources\app\*.css"
  Delete "${ROOT}\resources\app\*.svg"
  Delete "${ROOT}\resources\app\*.png"
  Delete "${ROOT}\resources\app\*.txt"
  Delete "${ROOT}\resources\app\*.woff2"
  Delete "${ROOT}\resources\app\index.html"
  Delete "${ROOT}\resources\app\package.json"
  Delete "${ROOT}\resources\app\SignFlowTarget.exe"
  Delete "${ROOT}\resources\app\SignFlowCaps.exe"
  Delete "${ROOT}\resources\app\icon.ico"
  RMDir "${ROOT}\resources\app"
  RMDir "${ROOT}\resources"
  Delete "${ROOT}\locales\*.pak"
  RMDir "${ROOT}\locales"
  Delete "${ROOT}\vk_swiftshader.dll"
  Delete "${ROOT}\SignFlow.exe"
  Delete "${ROOT}\SignFlowLauncher.exe"
  Delete "${ROOT}\resources.pak"
  Delete "${ROOT}\version"
  Delete "${ROOT}\chrome_200_percent.pak"
  Delete "${ROOT}\v8_context_snapshot.bin"
  Delete "${ROOT}\libEGL.dll"
  Delete "${ROOT}\d3dcompiler_47.dll"
  Delete "${ROOT}\libGLESv2.dll"
  Delete "${ROOT}\LICENSES.chromium.html"
  Delete "${ROOT}\vulkan-1.dll"
  Delete "${ROOT}\LICENSE"
  Delete "${ROOT}\ffmpeg.dll"
  Delete "${ROOT}\snapshot_blob.bin"
  Delete "${ROOT}\icudtl.dat"
  Delete "${ROOT}\chrome_100_percent.pak"
  Delete "${ROOT}\vk_swiftshader_icd.json"
  Delete "${ROOT}\Uninstall.exe"
  RMDir "${ROOT}"
SectionEnd
