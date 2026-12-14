#!/bin/bash
# Прогон персон аудита по сидам параллельно (4 группы), затем объединение и оценка.
# Использование: audit/beta/run-seeds.sh 1 2 3 4   (результат в $WORK, по умолчанию /tmp/beta)
WORK=${WORK:-/tmp/beta}
cd "$(dirname "$0")/../.."
for seed in "$@"; do
  for g in "B1,B2" "B3,B4" "B5,B6" "B7,B8"; do
    out=$WORK/raw/s$seed/${g/,/_}
    [ -f $out/days-seed$seed.json ] && continue
    mkdir -p $out
    (SIM=1 TZ=Europe/Moscow OUT=$out SEED=$seed PERSONAS=$g VARIANTS=${VARIANTS:-new,established,legacy} npx vitest run audit/beta/run > $out/log.txt 2>&1) &
  done
  wait
  python3 audit/beta/merge.py $WORK $seed
  M=$WORK/merged/s$seed
  python3 audit/beta/evaluate.py $M/days-seed$seed.json $M/plans-seed$seed.json $M/history-seed$seed.json ${PROBES:-$WORK/probes/probes.json} $WORK/eval$seed
done
