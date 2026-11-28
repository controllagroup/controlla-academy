Option Explicit
Dim shell, files, folder, cmd, result
Set shell = CreateObject("WScript.Shell")
Set files = CreateObject("Scripting.FileSystemObject")
folder = files.GetParentFolderName(WScript.ScriptFullName)

result = shell.Run("cmd.exe /c node -e ""if(Number(process.versions.node.split('.')[0]) < 24) process.exit(1)""", 0, True)
If result <> 0 Then
  MsgBox "Instale o Node.js 24 ou superior neste servidor e abra este arquivo novamente.", vbExclamation, "Controlla Academy"
  WScript.Quit 1
End If

cmd = "cmd.exe /c cd /d " & Chr(34) & folder & Chr(34) & " && node admin-tool\server.mjs"
shell.Run cmd, 0, False
WScript.Sleep 1200
shell.Run "http://127.0.0.1:43121/", 1, False
