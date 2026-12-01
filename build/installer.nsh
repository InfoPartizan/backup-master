; Close only the app executable. Never /T: the installer is started by the app,
; and /T kills the whole process tree, including this installer.
;
; The previous uninstaller is what shows «Не удалось закрыть». It tries to rename
; the install folder into %TEMP% and aborts when that rename fails (other disk,
; a locked file, a false "still running" check). That happens with no
; BackupMaster.exe in Task Manager, including after a reboot. Remove the old
; program folder here and drop its uninstall registration so that uninstaller
; is never started. User data stays in %APPDATA%.

!macro bmWipeDir _dir
  StrCpy $R7 "${_dir}"
  ${If} $R7 != ""
    StrLen $R8 $R7
    ${If} $R8 > 12
      StrCpy $R9 ""
      ${StrContains} $R9 "\BackupMaster" $R7
      ${If} $R9 == ""
        ${StrContains} $R9 "\Backup Master" $R7
      ${EndIf}
      ${If} $R9 != ""
        ${If} ${FileExists} "$R7\BackupMaster.exe"
        ${OrIf} ${FileExists} "$R7\Backup Master.exe"
        ${OrIf} ${FileExists} "$R7\${UNINSTALL_FILENAME}"
          DetailPrint "Removing previous installation: $R7"
          SetOutPath $TEMP
          StrCpy $R6 0
          ${Do}
            nsExec::ExecToLog `taskkill /F /IM "BackupMaster.exe"`
            Pop $0
            nsExec::ExecToLog `taskkill /F /IM "Backup Master.exe"`
            Pop $0
            nsExec::ExecToLog `"$SYSDIR\cmd.exe" /C attrib -r -s -h "$R7\*.*" /s /d & rmdir /s /q "$R7"`
            Pop $0
            Sleep 400
            IntOp $R6 $R6 + 1
            ${IfNot} ${FileExists} "$R7\BackupMaster.exe"
            ${AndIfNot} ${FileExists} "$R7\Backup Master.exe"
            ${OrIf} $R6 >= 8
              ${ExitDo}
            ${EndIf}
          ${Loop}
          RMDir /r "$R7"
        ${EndIf}
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend

!macro customCheckAppRunning
  DetailPrint "Closing ${PRODUCT_NAME} if running..."
  nsExec::ExecToLog `taskkill /F /IM "Backup Master.exe"`
  Pop $0
  nsExec::ExecToLog `taskkill /F /IM "BackupMaster.exe"`
  Pop $0
  nsExec::ExecToLog `taskkill /F /IM "${APP_EXECUTABLE_FILENAME}"`
  Pop $0
  Sleep 400

  !ifndef BUILD_UNINSTALLER
    ReadRegStr $R8 HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
    !insertmacro bmWipeDir "$R8"
    ReadRegStr $R8 HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation
    !insertmacro bmWipeDir "$R8"
    !insertmacro bmWipeDir "$INSTDIR"

    DeleteRegKey HKCU "${UNINSTALL_REGISTRY_KEY}"
    DeleteRegKey HKCU "${INSTALL_REGISTRY_KEY}"
    DeleteRegKey HKLM "${UNINSTALL_REGISTRY_KEY}"
    DeleteRegKey HKLM "${INSTALL_REGISTRY_KEY}"
    !ifdef UNINSTALL_REGISTRY_KEY_2
      DeleteRegKey HKCU "${UNINSTALL_REGISTRY_KEY_2}"
      DeleteRegKey HKLM "${UNINSTALL_REGISTRY_KEY_2}"
    !endif
    ClearErrors
  !endif
!macroend

!macro customFinishPage
  Function StartApp
    ${if} ${isUpdated}
      StrCpy $1 "--updated"
    ${else}
      StrCpy $1 ""
    ${endif}
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
  FunctionEnd

  Function EnableAutostart
    WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${PRODUCT_NAME}" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}"'
  FunctionEnd

  !define MUI_FINISHPAGE_RUN
  !define MUI_FINISHPAGE_RUN_FUNCTION "StartApp"
  !define MUI_FINISHPAGE_RUN_TEXT "Launch ${PRODUCT_NAME}"

  !define MUI_FINISHPAGE_SHOWREADME
  !define MUI_FINISHPAGE_SHOWREADME_TEXT "Start when Windows starts"
  !define MUI_FINISHPAGE_SHOWREADME_FUNCTION EnableAutostart

  Function DeleteInstaller
    Exec 'cmd.exe /c ping 127.0.0.1 -n 4 >nul & del /f /q "$EXEPATH"'
  FunctionEnd

  !define MUI_PAGE_CUSTOMFUNCTION_LEAVE DeleteInstaller
  !insertmacro MUI_PAGE_FINISH
!macroend

!macro customUnInstall
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${PRODUCT_NAME}"
!macroend
