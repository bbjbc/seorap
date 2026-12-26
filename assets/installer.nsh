; .md 의 "연결 프로그램" 목록에 서랍을 더한다. 지금 쓰는 기본 앱은 바꾸지 않는다.
; electron-builder 의 fileAssociations 는 기본값까지 덮어써서 쓰지 않는다.
!macro seorapDocNotify
  System::Call "shell32::SHChangeNotify(i 0x08000000, i 0x1000, i 0, i 0)"
!macroend

!macro customInstall
  WriteRegStr SHELL_CONTEXT "Software\Classes\Seorap.Markdown" "" "Markdown"
  WriteRegStr SHELL_CONTEXT "Software\Classes\Seorap.Markdown\DefaultIcon" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr SHELL_CONTEXT "Software\Classes\Seorap.Markdown\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
  WriteRegNone SHELL_CONTEXT "Software\Classes\.md\OpenWithProgids" "Seorap.Markdown"
  WriteRegNone SHELL_CONTEXT "Software\Classes\.markdown\OpenWithProgids" "Seorap.Markdown"
  !insertmacro seorapDocNotify
!macroend

!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue SHELL_CONTEXT "Software\Classes\.md\OpenWithProgids" "Seorap.Markdown"
    DeleteRegValue SHELL_CONTEXT "Software\Classes\.markdown\OpenWithProgids" "Seorap.Markdown"
    DeleteRegKey SHELL_CONTEXT "Software\Classes\Seorap.Markdown"
    !insertmacro seorapDocNotify
  ${endIf}
!macroend
