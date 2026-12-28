Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
agentPy = dir & "\roger_agent.py"
If Not fso.FileExists(agentPy) Then
  agentPy = fso.GetParentFolderName(dir) & "\roger_agent.py"
End If
pyw = dir & "\.venv\Scripts\pythonw.exe"
If Not fso.FileExists(pyw) Then
  MsgBox "Najpierw uruchom start_agent.bat, aby przygotowac lokalne srodowisko .venv.", 48, "Roger RUD-2 Agent"
  WScript.Quit 1
End If
Set WshShell = CreateObject("WScript.Shell")
WshShell.CurrentDirectory = dir
WshShell.Run """" & pyw & """ """ & agentPy & """ --config """ & dir & "\agent_config.json""", 0, False
