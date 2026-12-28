Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
exePath = dir & "\roger-agent.exe"
cfgPath = dir & "\agent_config.json"

If Not fso.FileExists(exePath) Then
  MsgBox "Nie znaleziono pliku roger-agent.exe w katalogu: " & dir, 16, "Roger RUD-2 Agent"
  WScript.Quit 1
End If

Set WshShell = CreateObject("WScript.Shell")
WshShell.CurrentDirectory = dir
WshShell.Run """" & exePath & """ --config """ & cfgPath & """", 0, False
