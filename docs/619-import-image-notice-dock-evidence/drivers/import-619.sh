#!/bin/zsh
# Runs the 617 import driver for a fresh work, then stops it right after the save so the queue stays mostly pending.
export PATH=/Users/dt_flys/.nvm/versions/node/v24.18.0/bin:$PATH
T=$HOME/shakeink-test-roots
LABEL=$1
export LOTM_IMAGES=1 LOTM_TARGETS=character LOTM_VERIFY=1 LOTM_APP_ROOT=$T/iiq-617 LOTM_SOURCES_DIR=$T/iiq-617-sources LOTM_WORKS_DIR=$T/iiq-617-works \
 LOTM_WIZARD_WORK=LOTM-619-$LABEL LOTM_EVIDENCE_LABEL=$LABEL LOTM_WIZARD_ROOT=$T/iiq-617-evidence/import-runs LOTM_BASELINE=$T/worldline-570/baseline \
 LOTM_ELECTRON_RUNTIME=$T/runtime/LotmVerification.app/Contents/MacOS/Electron
cd /Users/dt_flys/Projects/shakeink-desktop
node $T/iiq-617-evidence/drivers/run-import-617.mjs > $T/iiq-617-evidence/import-$LABEL.log 2>&1 &
PID=$!
EV=$T/iiq-617-evidence/import-runs/evidence/$LABEL/events.jsonl
for i in $(seq 1 1800); do
 if ! kill -0 $PID 2>/dev/null; then echo "driver exited"; break; fi
 if [ -f $T/iiq-617-evidence/import-runs/evidence/$LABEL/completed.json ]; then sleep 2; echo "completed.json written"; break; fi
 sleep 1
done
kill $PID 2>/dev/null; sleep 2; kill -9 $PID 2>/dev/null
pkill -f "LotmVerification.app/Contents/MacOS/Electron" ; sleep 3; pkill -9 -f "LotmVerification.app/Contents/MacOS/Electron"
ls $T/iiq-617-evidence/import-runs/evidence/$LABEL/ | head -40
tail -3 $EV
