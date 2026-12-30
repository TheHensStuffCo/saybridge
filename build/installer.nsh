!macro customInstall
  Delete "$LOCALAPPDATA\saybridge-updater\installer.exe"
  RMDir "$LOCALAPPDATA\saybridge-updater"
!macroend

!macro customUnInstall
  Delete "$LOCALAPPDATA\saybridge-updater\installer.exe"
  RMDir "$LOCALAPPDATA\saybridge-updater"
!macroend
