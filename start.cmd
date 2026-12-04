@echo off
setlocal
cd /d "%~dp0"

if not exist "node_modules" (
  echo [bugreplay] installing dependencies...
  call npm install
  if errorlevel 1 goto :fail
)

echo [bugreplay] starting server and dashboard...
call npm run dev
goto :eof

:fail
echo [bugreplay] startup failed
exit /b 1
