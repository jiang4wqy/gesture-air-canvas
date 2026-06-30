@echo off
title 手势捕捉器
cd /d "%~dp0"

where npm >nul 2>nul
if errorlevel 1 (
    echo [错误] 未检测到 Node.js / npm
    echo 请先安装 Node.js: https://nodejs.org
    echo.
    pause
    exit /b
)

if not exist "node_modules" (
    echo 首次运行，正在安装依赖，约 1-2 分钟...
    call npm install
)

if not exist "public\models\hand_landmarker.task" (
    echo 正在下载手部识别模型，约 8MB，仅需一次...
    call npm run fetch-assets
)

for /f "tokens=5" %%a in ('netstat -ano ^| findstr /c:":5173" ^| findstr /c:"LISTENING"') do taskkill /f /pid %%a >nul 2>nul

echo.
echo 正在启动服务，浏览器将在几秒后自动打开
echo 关闭本窗口即可停止服务
echo.

start "OpenBrowser" "%~dp0_open_browser.bat"
call npm run dev -- --port 5173

pause
