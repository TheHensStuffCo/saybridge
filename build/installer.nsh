!macro customInstall
  Delete "$LOCALAPPDATA\saybridge-updater\installer.exe"
  RMDir "$LOCALAPPDATA\saybridge-updater"
!macroend

!macro customUnInstall
  Delete "$LOCALAPPDATA\saybridge-updater\installer.exe"
  RMDir "$LOCALAPPDATA\saybridge-updater"
  ; An update runs this uninstaller with /KEEP_APP_DATA. Keep the AI model then.
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/KEEP_APP_DATA" $R1
  ${If} ${Errors}
    Delete "$LOCALAPPDATA\Saybridge\models\Qwen3-4B-Q4_K_M.gguf"
    Delete "$LOCALAPPDATA\Saybridge\models\Qwen3-4B-Q4_K_M.gguf.part"
    RMDir "$LOCALAPPDATA\Saybridge\models"
    RMDir "$LOCALAPPDATA\Saybridge"
  ${EndIf}
!macroend
