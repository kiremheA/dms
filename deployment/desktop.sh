#!/bin/sh
set -eu
openbox &
(
    xdotool search --sync --onlyvisible --name 'Демонстрационный пользователь' >/dev/null
    xkbcomp -w 0 /usr/local/share/dms-keyboard.xkb "$DISPLAY"
    x11vnc -xkb -display "$DISPLAY" -localhost -forever -shared -nopw -rfbport 5900 &
    exec websockify --web /usr/share/novnc 6080 localhost:5900
) &
exec /build/dms_app
