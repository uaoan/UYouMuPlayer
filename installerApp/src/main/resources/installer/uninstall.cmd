@echo off
setlocal enabledelayedexpansion
title 卸载优幕

if /i "%~1"=="--run" goto run

rem 从临时目录启动自身，避免删除正在运行的批处理文件失败
copy /y "%~f0" "%TEMP%\youmu-uninstall.cmd" >nul 2>&1
start "" /min cmd /c "%TEMP%\youmu-uninstall.cmd" --run
exit /b 0

:run
taskkill /f /im "优幕.exe" /t >nul 2>&1
timeout /t 3 /nobreak >nul

del /f /q "%USERPROFILE%\Desktop\优幕.lnk" >nul 2>&1
rd /s /q "%APPDATA%\Microsoft\Windows\Start Menu\Programs\优幕" >nul 2>&1
reg delete "HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\优幕" /f >nul 2>&1

cd /d "%TEMP%"
rd /s /q "{DIR}"
exit /b 0
