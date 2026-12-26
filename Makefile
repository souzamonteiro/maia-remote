.PHONY: configure install-deps server-start test desktop-start native-linux native-linux-x11 native-linux-wayland native-macos native-win render-nginx

configure:
	@test -f .env || cp .env.example .env

install-deps:
	npm --prefix server install

server-start:
	npm --prefix server start

test:
	npm --prefix server test

desktop-start:
	npm --prefix desktop install && npm --prefix desktop start

native-linux: native-linux-x11 native-linux-wayland

native-linux-x11:
	mkdir -p native/bin/linux
	g++ -O2 -std=c++17 native/linux/input_helper_x11.cpp -lX11 -lXtst -o native/bin/linux/maia-input-helper-x11

native-linux-wayland:
	mkdir -p native/bin/linux
	g++ -O2 -std=c++17 native/linux/input_helper_wayland.cpp -lei -lsystemd -o native/bin/linux/maia-input-helper-wayland

native-macos:
	mkdir -p native/bin/darwin
	clang++ -O2 -std=c++17 native/macos/input_helper.cpp -framework ApplicationServices -framework CoreGraphics -o native/bin/darwin/maia-input-helper

native-win:
	mkdir -p native/bin/win32
	x86_64-w64-mingw32-g++ -O2 -std=c++17 native/windows/input_helper.cpp -luser32 -static -o native/bin/win32/maia-input-helper.exe

render-nginx:
	node --env-file-if-exists=.env deploy/render-nginx.mjs
