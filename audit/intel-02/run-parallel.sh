#!/bin/sh
# Параллельный прогон: по процессу на персону и сид, затем сборка отчёта.
# Использование: audit/intel-02/run-parallel.sh "1,2" docs/intel-audit-02/post-fix [параллельность]
SEEDS="$1"; OUT="$2"; J="${3:-4}"
RAW="/tmp/intel-raw-$(echo "$OUT" | tr '/' '_')"
rm -rf "$RAW"; mkdir -p "$RAW"
PERSONAS="P01-target P02-milk-allergy P03-seafood-allergy P04-vegetarian P05-fasting-fish P06-no-heating P07-night-shift P08-gym-protein P09-sweet-tooth P10-sporadic-traveler P11-multi-allergy P12-older-small-appetite"
for s in $(echo "$SEEDS" | tr ',' ' '); do for p in $PERSONAS; do echo "$p $s"; done; done | \
  xargs -P "$J" -n 2 sh -c 'SIM=1 TZ=Europe/Moscow PERSONAS=$0 SEEDS=$1 RAW='"$RAW"' npx vitest run audit/intel-02 >/dev/null 2>&1 && echo "done $0 $1"'
SIM=1 TZ=Europe/Moscow MERGE="$RAW" SEEDS="$SEEDS" OUT="$OUT" npx vitest run audit/intel-02 2>&1 | tail -3
