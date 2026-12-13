#!/bin/sh
set -eu
openbox &
x11vnc -display "$DISPLAY" -localhost -forever -shared -nopw -rfbport 5900 &
(
    xdotool search --sync --onlyvisible --name 'Демонстрационный пользователь' >/dev/null
    exec websockify --web /usr/share/novnc 6080 localhost:5900
) &
exec /build/dms_app
