#!/bin/bash
D=/private/tmp/claude-501/s/999290110641/scratchpad/chronology/fogos
UA="Mozilla/5.0 (research-client)"
for spec in 2026-01-28:10 2026-01-28:20 2026-01-28:30 2026-01-28:40 2026-01-28:50 2026-01-28:60 2026-01-28:70 2026-01-28:80 2026-01-28:90 2026-01-28:93 2026-01-27:1 2026-01-29:1 2026-01-30:1 2026-02-05:1 2026-02-11:1; do
  day=${spec%%:*}; p=${spec##*:}
  for try in 1 2 3; do
    code=$(curl -s -A "$UA" -m 40 "https://api.fogos.pt/v2/incidents/search?day=$day&all=1&page=$p" -o "$D/${day}_p$p.json" -w "%{http_code}")
    echo "$day p$p try$try $code"
    [ "$code" = "200" ] && break
    sleep 75
  done
  sleep 65
done
echo DONE
