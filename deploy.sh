#!/bin/bash
# Nasazení PrinCube Studio do tiskárny (/root/mb_ser/v2 → http://<ip>/v2/)
#   ./deploy.sh [ip]          sestaví a nahraje appku + CGI úložiště projektů
#   ./deploy.sh [ip] --wifi   navíc znovu nasadí vlastního Wi-Fi klienta ze zálohy v ~/princube_backup
#                             (S80mb + wpa_client.conf + radvd_usb0.conf – NEJSOU součástí repozitáře)
#   ./deploy.sh [ip] --nobuild  bez npm run build
set -euo pipefail
cd "$(dirname "$0")"

# IP tiskárny: argument > PRINTER_IP (.env.local) > 192.168.44.1 (hotspot tiskárny)
[ -f .env.local ] && . ./.env.local
IP="${PRINTER_IP:-192.168.44.1}"
WIFI=0; BUILD=1
for a in "$@"; do
  case "$a" in
    --wifi) WIFI=1 ;;
    --nobuild) BUILD=0 ;;
    *) IP="$a" ;;
  esac
done
BASE="http://$IP"
BK="$HOME/princube_backup"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

say() { printf '\033[1;34m▸ %s\033[0m\n' "$*"; }
die() { printf '\033[1;31m✗ %s\033[0m\n' "$*"; exit 1; }

# eval přes stock CGI (jednořádkový příkaz), vrací výstup za oddělovačem
ev() { curl -s -m 60 -G "$BASE/cgi-bin/cmd" --data-urlencode cmd=eval --data-urlencode "val=$1" | sed '1,/^----------------$/d'; }

# nahrání souboru přes /cgi-bin/upload po 128 KB (→ /root/mb_ser/upload/<name>)
up() {
  local file="$1" name="$2" size pos=0 chunk="$TMP/chunk"
  size=$(stat -c %s "$file")
  while [ "$pos" -lt "$size" ] || [ "$size" -eq 0 -a "$pos" -eq 0 ]; do
    dd if="$file" of="$chunk" bs=131072 skip=$((pos / 131072)) count=1 status=none
    local r="" try
    for try in 1 2 3 4 5; do
      r=$(curl -s -m 30 -F "pos=$pos" -F "file=@$chunk;filename=$name" "$BASE/cgi-bin/upload" || true)
      echo "$r" | grep -q '"ok"' && break
      sleep 2
    done
    echo "$r" | grep -q '"ok"' || die "upload $name @$pos: $r"
    pos=$((pos + 131072))
    if [ "$size" -eq 0 ]; then break; fi
  done
}

say "Tiskárna $BASE"
curl -s -m 5 "$BASE/cgi-bin/cmd?cmd=get_info" | grep -q '"mb: ' || die "Tiskárna na $BASE neodpovídá"

if [ "$BUILD" = 1 ]; then
  say "Sestavuji"
  npx tsc
  npx vite build >/dev/null
fi
[ -f dist/index.html ] || die "Chybí dist/ (spusť bez --nobuild)"

# záloha projektů uložených v tiskárně
if curl -s -m 5 "$BASE/cgi-bin/prj?cmd=ping" | grep -q '"ok"'; then
  say "Zálohuji projekty z tiskárny → $BK/projekty/"
  mkdir -p "$BK/projekty"
  curl -sf -m 5 -o "$BK/projekty/_studio.json" "$BASE/prj/_studio.json" || true
  for id in $(curl -s -m 10 "$BASE/cgi-bin/prj?cmd=list" | grep -o '"id": *"[^"]*"' | sed 's/.*"\([^"]*\)"$/\1/'); do
    curl -s -m 30 -o "$BK/projekty/$id.json" "$BASE/prj/$id.json" || true
    curl -s -m 10 -o "$BK/projekty/$id.png" "$BASE/prj/$id.png" || true
  done
fi

say "Balím appku"
tar -C dist -cf "$TMP/v2.tar" --owner=0 --group=0 .
say "Nahrávám ($(du -h "$TMP/v2.tar" | cut -f1))"
up "$TMP/v2.tar" v2.tar
up cgi/prj prj.cgi
up cgi/remote remote.cgi
up cgi/remote_loop.sh remote_loop.sh

say "Instaluji"
out=$(ev "cd /root/mb_ser && rm -rf v2.new && mkdir v2.new && tar xf upload/v2.tar -C v2.new && rm -rf v2 && mv v2.new v2 && tr -d '\r' < upload/prj.cgi > cgi-bin/prj && chmod 755 cgi-bin/prj && mkdir -p prj && tr -d '\r' < upload/remote.cgi > cgi-bin/remote && chmod 755 cgi-bin/remote && tr -d '\r' < upload/remote_loop.sh > /root/mb_etc/remote_loop.sh && chmod 755 /root/mb_etc/remote_loop.sh && rm -f upload/v2.tar upload/prj.cgi upload/remote.cgi upload/remote_loop.sh && (grep -q woff2 httpd.conf || echo .woff2:font/woff2 >> httpd.conf) && (grep -q "^.ttf" httpd.conf || echo .ttf:font/ttf >> httpd.conf) && (grep -q '^.css' httpd.conf || echo .css:text/css >> httpd.conf) ; sync; ls v2 | wc -l; echo INSTALL_OK")
echo "$out" | grep -q INSTALL_OK || die "Instalace selhala: $out"

if [ "$WIFI" = 1 ]; then
  say "Wi-Fi klient z $BK"
  for f in S80mb wpa_client.conf radvd_usb0.conf; do [ -f "$BK/$f" ] || die "Chybí $BK/$f"; up "$BK/$f" "$f"; done
  want=$(md5sum "$BK/S80mb" | cut -d' ' -f1)
  out=$(ev "cd /root/mb_etc && [ \"\$(md5sum /root/mb_ser/upload/S80mb | cut -d' ' -f1)\" = $want ] && sh -n /root/mb_ser/upload/S80mb && ([ -f S80mb.orig ] || cp -p S80mb S80mb.orig) && cp /root/mb_ser/upload/S80mb S80mb.tmp && chmod 755 S80mb.tmp && mv S80mb.tmp S80mb && cp /root/mb_ser/upload/wpa_client.conf wpa_client.conf && cp /root/mb_ser/upload/radvd_usb0.conf radvd_usb0.conf && touch /root/mb_conf/wifi_client && rm -f /root/mb_ser/upload/S80mb /root/mb_ser/upload/wpa_client.conf /root/mb_ser/upload/radvd_usb0.conf && sync && echo WIFI_OK")
  echo "$out" | grep -q WIFI_OK || die "Wi-Fi instalace selhala: $out"
  echo "  Wi-Fi klient nainstalován – projeví se po restartu tiskárny."
fi

say "Ověřuji"
curl -s -m 5 "$BASE/v2/" | grep -q '<title>PrinCube Studio</title>' || die "/v2/ nevrací appku"
curl -s -m 5 "$BASE/cgi-bin/prj?cmd=ping" | grep -q '"ok"' || die "CGI prj neodpovídá"
curl -s -m 5 "$BASE/cgi-bin/remote?cmd=status" | grep -q '"armed"' || die "CGI remote neodpovídá"
printf '\033[1;32m✓ Hotovo: %s/v2/\033[0m\n' "$BASE"
