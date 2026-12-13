Set WshShell = CreateObject("WScript.Shell")
WshShell.CurrentDirectory = "C:\Users\Ahmet\Desktop\mulakat-asistani"
WshShell.Run "cmd /c npx electron .", 0, False
