#!/bin/bash
# Check the repository packages or a downloaded DMG/ZIP passed as an argument.
set -eu
origin=$PWD
root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root/desktop/dist"
failed=0
check_package() {
    local file="$1" name expected actual
    name=$(basename "$file")
    expected=$(awk -v name="macos/$name" 'substr($0,67)==name {print $1}' SHA256SUMS.txt)
    printf '\n%s\n' "$name"
    if [[ -z "$expected" || ! -f "$file" ]]; then
        echo 'Arquivo ausente ou versão desconhecida.'
        return 1
    fi
    if head -c 128 "$file" | grep -q '^version https://git-lfs.github.com/spec/v1'; then
        echo 'Ponteiro Git LFS. Falta baixar o pacote completo.'
        echo "https://media.githubusercontent.com/media/souzamonteiro/maia-remote/main/desktop/dist/macos/${name// /%20}"
        return 1
    fi
    actual=$(shasum -a 256 "$file" | cut -d' ' -f1)
    if [[ "$actual" != "$expected" ]]; then
        echo 'SHA-256 diferente do esperado. Não abra este arquivo.'
        return 1
    fi
    echo 'SHA-256 correto.'
    case "$file" in
        *.dmg) hdiutil verify "$file" || return 1 ;;
        *.zip) unzip -tq "$file" || return 1 ;;
    esac
}
if [[ $# == 0 ]]; then
    set -- "$PWD"/macos/*.dmg "$PWD"/macos/*.zip
fi
for file in "$@"; do
    [[ "$file" == /* ]] || file="$origin/$file"
    check_package "$file" || failed=1
done
if [[ "$failed" == 0 ]]; then
    echo 'Pacotes íntegros. A autorização do macOS é uma verificação separada.'
fi
app='/Applications/Maia Remote.app'
if [[ -d "$app" ]]; then
    echo "Verificando assinatura de $app"
    codesign --verify --deep --strict --verbose=2 "$app" || failed=1
    spctl --assess --type execute --verbose=4 "$app" || failed=1
fi
exit "$failed"
