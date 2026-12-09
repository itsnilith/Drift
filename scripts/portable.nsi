Unicode true
!define ROOT "${__FILEDIR__}\.."
Name "Drift Portable"
OutFile "${ROOT}\target\release\bundle\portable\Drift-Portable.exe"
Icon "${ROOT}\src-tauri\icons\icon.ico"
RequestExecutionLevel user
SilentInstall silent
SetCompressor /SOLID zlib
SetOverwrite on

VIProductVersion "2.6.1.0"
VIAddVersionKey "ProductName" "Drift Portable"
VIAddVersionKey "FileDescription" "Drift portable launcher"
VIAddVersionKey "FileVersion" "2.6.1"

Section
    SetOutPath "$EXEDIR\Drift-Portable"
    File "${ROOT}\target\release\drift.exe"
    File "${ROOT}\target\release\whisper-cli.exe"
    File "${ROOT}\target\release\whisper-cli-vulkan.exe"
    SetOutPath "$EXEDIR\Drift-Portable\licenses"
    File /r "${ROOT}\target\release\licenses\*"
    SetOutPath "$EXEDIR\Drift-Portable\desktop-bridge"
    File /r "${ROOT}\desktop-bridge\runtime\*"
    System::Call 'Kernel32::SetEnvironmentVariable(t "DRIFT_DESKTOP_HOME", t "$EXEDIR\Drift-Portable\desktop-bridge")'
    Exec '"$EXEDIR\Drift-Portable\drift.exe"'
SectionEnd
