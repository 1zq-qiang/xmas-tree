@echo off
chcp 65001 >nul
cd /d "%~dp0"
title 圣诞树 · 局域网服务（平板用）

echo.
echo ============================================================
echo   平板 / 手机和这台电脑连同一个 WiFi，然后在平板浏览器里打开：
echo.
powershell -NoProfile -Command "Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } | ForEach-Object { '      http://' + $_.IPAddress + ':8123/' }"
echo.
echo   * 触摸 / 上传照片 / 保存图片 直接可用；
echo   * 手势（摄像头）需要「安全来源」，安卓平板两种办法：
echo       A) 部署到 https 静态托管，把链接发给对方（推荐，见 使用说明.md）
echo       B) 平板 Chrome 打开 chrome://flags/#unsafely-treat-insecure-origin-as-secure
echo          把上面的 http://192.168.x.x:8123 填进去，选 Enabled，重启浏览器
echo.
echo   关掉这个窗口即停止服务。
echo ============================================================
echo.

python -m http.server 8123 --bind 0.0.0.0
pause
