#!/bin/sh
# PrinCube Studio – vzdálený tisk bez tlačítka.
# Opakovaně „mačká" tiskové tlačítko (echo 1/2 > /sys/mb/ctrl), dokud tiskárnou nepohneš.
# Ovladač drží tisk připravený jen ~0,8 s, proto se připravuje stále dokola.
#   remote_loop.sh MODE TIMEOUT     MODE = once (po 1 výtisku konec) | loop (série)
MODE="${1:-once}"; T="${2:-60}"
S=/tmp/mb_remote
mkdir -p $S
echo $$ > $S/pid
echo 0 > $S/prints
now() { cut -d. -f1 /proc/uptime; }
end=$(( $(now) + T )); echo $end > $S/end
st() { sed -n 's/.*st: \([0-9-]*\),.*/\1/p' /sys/mb/state; }
last=$(dmesg | grep 'pos_cnt' | tail -n 1)
n=0
# key 1 = jako fyzické tlačítko: načte DALŠÍ úlohu z upload/ do paměti a spustí tisk (posune pořadí úloh)
# key 2 = spustí znovu úlohu, která už je v paměti (neposouvá) → na opakované „čekání"
load=1
trap 'rm -f $S/pid $S/end; exit 0' INT TERM
while [ "$(now)" -lt "$end" ]; do
  if [ "$(st)" = "0" ]; then
    if [ $load = 1 ]; then echo 1 > /sys/mb/ctrl; load=0; else echo 2 > /sys/mb/ctrl; fi
    # počkat, až se tisk opravdu rozběhne (stav se mění se zpožděním ~0,2 s);
    # další „stisk" během tisku by ho zastavil
    w=0; while [ "$(st)" = "0" ] && [ $w -lt 15 ]; do sleep 0.1; w=$((w + 1)); done
    while [ "$(st)" != "0" ]; do sleep 0.1; done
    sleep 0.3
    l=$(dmesg | grep 'pos_cnt' | tail -n 1)
    if [ "$l" != "$last" ]; then
      last="$l"
      c="${l##*pos_cnt: }"
      if [ "${c:-0}" -gt 40 ] 2>/dev/null; then
        n=$((n + 1)); echo $n > $S/prints; load=1
        [ "$MODE" = "once" ] && break
        end=$(( $(now) + T )); echo $end > $S/end
      fi
    fi
  else
    sleep 0.1
  fi
done
rm -f $S/pid $S/end
