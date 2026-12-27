.PHONY: configure install-deps server-start test desktop-start desktop-build-linux native-linux native-linux-x11 native-linux-wayland native-macos native-win install-server render-nginx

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

desktop-build-linux: native-linux
	npm --prefix desktop install && npm --prefix desktop run build:linux

native-linux: native-linux-x11 native-linux-wayland

native-linux-x11:
	mkdir -p bin/linux
	g++ -O2 -std=c++17 native/linux/input_helper_x11.cpp -lX11 -lXtst -o bin/linux/maia-input-helper-x11
	strip bin/linux/maia-input-helper-x11
	chmod 0755 bin/linux/maia-input-helper-x11

native-linux-wayland:
	mkdir -p bin/linux
	g++ -O2 -std=c++17 native/linux/input_helper_wayland.cpp -lei -lsystemd -o bin/linux/maia-input-helper-wayland
	strip bin/linux/maia-input-helper-wayland
	chmod 0755 bin/linux/maia-input-helper-wayland

native-macos:
	mkdir -p bin/darwin
	clang++ -O2 -std=c++17 native/macos/input_helper.cpp -framework ApplicationServices -framework CoreGraphics -o bin/darwin/maia-input-helper
	strip bin/darwin/maia-input-helper
	chmod 0755 bin/darwin/maia-input-helper

native-win:
	mkdir -p bin/win32
	x86_64-w64-mingw32-g++ -O2 -std=c++17 native/windows/input_helper.cpp -luser32 -static -o bin/win32/maia-input-helper.exe
	strip bin/win32/maia-input-helper.exe

install-server:
	sudo bash deploy/install.sh

render-nginx:
	node --env-file-if-exists=.env deploy/render-nginx.mjs
