; 指纹浏览器工作台 —— 安装器自定义脚本
; 需求（文档 4.5）：升级保留用户数据；卸载时询问是否删除数据。

!macro customInit
  ; 安装前若检测到旧版本，提示用户数据会保留
  ReadRegStr $0 HKCU "Software\FingerprintStudio" "InstallDir"
  ${If} $0 != ""
    DetailPrint "检测到已安装版本（$0），升级安装将保留环境配置与浏览器数据。"
  ${EndIf}
!macroend

!macro customInstall
  WriteRegStr HKCU "Software\FingerprintStudio" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "Software\FingerprintStudio" "Version" "${VERSION}"
!macroend

!macro customUnInstall
  ; 用户数据默认保留：卸载只在用户明确选择时删除
  ${IfNot} ${isUpdated}
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 \
      "是否同时删除全部用户数据？$\r$\n$\r$\n包含：环境指纹配置、各环境的 Cookie/缓存、已下载的内核。$\r$\n选择“否”将保留数据，便于以后重新安装继续使用。" \
      IDNO keepUserData
    RMDir /r "$APPDATA\FingerprintStudio"
    keepUserData:
  ${EndIf}
  DeleteRegKey HKCU "Software\FingerprintStudio"
!macroend
