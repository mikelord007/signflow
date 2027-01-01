Unicode True
RequestExecutionLevel user
ManifestSupportedOS all
SetCompressor zlib
Name "SignFlow"
OutFile "${OUT}"
!define ROOT "$LOCALAPPDATA\Programs\SignFlow"
!define ENTRY "Software\Microsoft\Windows\CurrentVersion\Uninstall\SignFlow"
InstallDir "${ROOT}"
VIProductVersion "${SF_VERSION}.0"
VIAddVersionKey /LANG=1033 "ProductName" "SignFlow"
VIAddVersionKey /LANG=1033 "FileDescription" "SignFlow per-user installer"
VIAddVersionKey /LANG=1033 "LegalCopyright" "SignFlow contributors"
VIAddVersionKey /LANG=1033 "FileVersion" "${SF_VERSION}"
VIAddVersionKey /LANG=1033 "ProductVersion" "${SF_VERSION}"
!include "MUI2.nsh"
!include "WinVer.nsh"
!include "x64.nsh"
!ifndef IsNativeARM64
  !error "Build with modern NSIS (3.11 or later) for native ARM64 detection."
!endif
!define MUI_ICON "${STAGE}\resources\app\icon.ico"
!define MUI_UNICON "${STAGE}\resources\app\icon.ico"
!define MUI_WELCOMEFINISHPAGE_BITMAP "..\..\dist\windows\wizard.bmp"
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_RIGHT
!define MUI_HEADERIMAGE_BITMAP "..\..\dist\windows\header.bmp"
!define MUI_TEXTCOLOR "1D203F"
!define MUI_INSTFILESPAGE_COLORS "1D203F F6F7FC"
!define MUI_WELCOMEPAGE_TEXT "SignFlow ${SF_VERSION} is an unsigned Windows preview.$\r$\n$\r$\nIt installs for this user. If SignFlow is running, quit it from the notification area before continuing."
!insertmacro MUI_PAGE_WELCOME
!define MUI_PAGE_CUSTOMFUNCTION_SHOW StyleProgress
!insertmacro MUI_PAGE_INSTFILES
; Run only when the interactive Finish page is accepted with the box checked.
!define MUI_FINISHPAGE_TEXT "SignFlow is installed. You can also open it from the Start menu."
!define MUI_FINISHPAGE_RUN "${ROOT}\SignFlow.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Open SignFlow now"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!define MUI_PAGE_CUSTOMFUNCTION_SHOW un.StyleProgress
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

; Keep native high contrast. Otherwise override the themed green bar only.
!macro StyleProgress PREFIX
Function ${PREFIX}StyleProgress
  System::Store S
  System::Call '*(i 12, i 0, p 0) p.r0'
  System::Call 'user32::SystemParametersInfoW(i 0x42, i 12, p r0, i 0) i.r1'
  System::Call '*$0(i, i .r2)'
  System::Free $0
  IntOp $2 $2 & 1
  ${If} $1 <> 0
  ${AndIf} $2 == 0
    StrCpy $0 $mui.InstFilesPage.ProgressBar
    System::Call 'uxtheme::SetWindowTheme(p r0, w "", w "")'
    ; PBM_SETBARCOLOR and PBM_SETBKCOLOR take COLORREF (BGR).
    SendMessage $0 0x409 0 0xBD4449
    SendMessage $0 0x2001 0 0xEADBD8
  ${EndIf}
  System::Store L
FunctionEnd
!macroend
!insertmacro StyleProgress ""
!insertmacro StyleProgress "un."

; The installer itself is x86, including under emulation. Use the native
; machine reported by Windows, never the process architecture or environment.
Var NativeArch
Function .onInit
  ${If} ${AtLeastWin10}
    ${If} ${IsNativeAMD64}
      StrCpy $NativeArch "x64"
!ifndef SF_X64_ONLY
    ${ElseIf} ${IsNativeARM64}
      StrCpy $NativeArch "arm64"
    ${ElseIf} ${IsNativeIA32}
      StrCpy $NativeArch "ia32"
!endif
    ${EndIf}
  ${EndIf}
  ${If} $NativeArch == ""
!ifdef SF_X64_ONLY
    MessageBox MB_ICONSTOP|MB_OK "This SignFlow preview requires x64 Windows 10 or 11. No files were installed." /SD IDOK
!else
    MessageBox MB_ICONSTOP|MB_OK "SignFlow requires Windows 10 or later on x64, ARM64 or x86. No files were installed." /SD IDOK
!endif
    SetErrorLevel 1
    Abort
  ${EndIf}
FunctionEnd

!macro NativeRegistry
  ${If} ${IsNativeIA32}
    SetRegView 32
  ${Else}
    SetRegView 64
  ${EndIf}
!macroend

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
  !insertmacro NativeRegistry
  !insertmacro CheckClosed
  SetOutPath "${ROOT}"
  DetailPrint "Installing SignFlow for $NativeArch"
  ${If} $NativeArch == "x64"
    File /r "${STAGE}\*"
!ifndef SF_X64_ONLY
  ${ElseIf} $NativeArch == "arm64"
    File /r "${STAGE_ARM64}\*"
  ${Else}
    File /r "${STAGE_IA32}\*"
!endif
  ${EndIf}
  WriteUninstaller "${ROOT}\Uninstall.exe"
  ; The old launcher is retained for configuration metadata and rollback.
  ; Always replace its link so upgrades use the new built-in service.
  ClearErrors
  CreateShortCut "$SMPROGRAMS\SignFlow.lnk" "${ROOT}\SignFlow.exe" "" "${ROOT}\resources\app\icon.ico"
  IfErrors 0 linkReady
  MessageBox MB_ICONSTOP|MB_OK "Could not update the Start menu shortcut. Quit SignFlow and try again." /SD IDOK
  SetErrorLevel 1
  Abort
  linkReady:
  WriteRegStr HKCU "${ENTRY}" "DisplayName" "SignFlow"
  WriteRegStr HKCU "${ENTRY}" "DisplayVersion" "${SF_VERSION}"
  WriteRegStr HKCU "${ENTRY}" "Publisher" "SignFlow"
  WriteRegStr HKCU "${ENTRY}" "InstallLocation" "${ROOT}"
  WriteRegStr HKCU "${ENTRY}" "DisplayIcon" "${ROOT}\resources\app\icon.ico"
  WriteRegStr HKCU "${ENTRY}" "UninstallString" '"${ROOT}\Uninstall.exe"'
  WriteRegDWORD HKCU "${ENTRY}" "NoModify" 1
  WriteRegDWORD HKCU "${ENTRY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  !insertmacro NativeRegistry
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
  Delete "${ROOT}\resources\app\LegacyConfig.exe"
  Delete "${ROOT}\resources\service\node.exe"
  Delete "${ROOT}\resources\service\LICENSE"
  Delete "${ROOT}\resources\service\service.mjs"
  RMDir "${ROOT}\resources\service"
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
