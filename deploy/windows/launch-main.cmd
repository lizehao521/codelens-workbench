@echo off
setlocal
rem CodeLens main service launcher (absolute paths, CRLF)
cd /d "C:\Users\Admin\Desktop\codelens-workbench\server" || exit /b 5
"C:\Users\Admin\.tools\node\node.exe" --disable-warning=ExperimentalWarning "C:\Users\Admin\Desktop\codelens-workbench\server\dist\app.js" >> "C:\Users\Admin\Desktop\codelens-workbench\codelens.log" 2>&1
