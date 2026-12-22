@echo off
chcp 65001 >nul
cd /d "%~dp0"

if not exist "vendor\mediapipe\gesture_recognizer.task" (
    echo [警告] 未找到本地手势模型 vendor\mediapipe\gesture_recognizer.task
    echo         手势将不可用，鼠标/键盘操作正常。
)

echo.
echo   圣诞树已启动： http://127.0.0.1:8123/
echo   - 关闭这个黑窗口即停止服务
echo   - 摄像头需要 localhost 或 https，别用 file:// 直接打开 index.html
echo.

start "" /min powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 2; Start-Process 'http://127.0.0.1:8123/'"
python -m http.server 8123 --bind 127.0.0.1
pause
