#!/bin/sh
# A Pi with work in it for the walks, held open: test/walk/up.sh [port 4747]. Needs Node 26 first in PATH and CHROMIUM_BIN.
# RIG_BESIDE: the other plugins of this repository to have on. RIG_BARE=1: without Studio. It stops with
# `kill $(cat $WALK/pid)`, not by a name: other sessions have test servers too.
cd "$(dirname "$0")/../.." || exit 1
export RIG_PORT="${1:-4747}" WALK="${WALK:-/tmp/pi-walk}" PI_ROAM_BROWSER_TESTS=1
export RIG_BESIDE="${RIG_BESIDE-worktrees,selection,titles,visuals,notify,next,claude-agent,dictation,limits}"
mkdir -p "$WALK"
order() { curl -s -X POST --data-binary "$2" "http://127.0.0.1:$RIG_PORT/$1"; }
if order made "" >/dev/null 2>&1; then echo "Something is on port $RIG_PORT already."; exit 1; fi
nohup node --disable-warning=ExperimentalWarning --import @earendil-works/pi-roam/v1/testing/register test/rig.ts \
	>"$WALK/rig.log" 2>&1 &
echo $! >"$WALK/pid"
for _ in $(seq 400); do grep -q "rig ready" "$WALK/rig.log" && break; sleep .5; done
grep -q "rig ready" "$WALK/rig.log" || { tail -20 "$WALK/rig.log"; exit 1; }

order made "" >"$WALK/made.json"
of() { node -p "JSON.parse(require('fs').readFileSync('$WALK/made.json', 'utf8')).$1"; }
run() { order eval "$1" >/dev/null; sleep .8; }
say() { # say <session> <words>
	order open "/at/w/$(of "$1")?app=pi.coding.app" >/dev/null
	order type "[\"[data-composer-field] [contenteditable], [data-composer-field] textarea\",\"$2\"]" >/dev/null
	sleep .4; order enter "" >/dev/null; sleep "${3:-3}"
}
menu() { # menu <session> <the menu's row>
	run "document.querySelector('[data-coding-row=\"$(of "$1")\"]').closest('[class*=_rail_line]').querySelector('[data-coding-more]').click()"
	run "[...document.querySelectorAll('[role=menuitem]')].find((e) => e.textContent === '$2').click()"
}
order size desktop >/dev/null
say region "Roll the api out to eu-south, one zone at a time."        # at work for 15 minutes
say loose "Apply my plugin changes."                                   # a card in the answer
say link "Does this fit us?" 4                                         # suggested replies
say checkout "Can you add Apple Pay to the checkout?" 2                # needs you: its last answer is left unseen
order type "[\"[data-composer-field] [contenteditable], [data-composer-field] textarea\",\"Put it above the card form.\"]" >/dev/null
sleep .4; order enter "" >/dev/null; sleep 1
say chat "The cart drawer flickers when it opens in Safari. Can you find out why?" 5   # code, a table, a quote, steps
say cleanup "Tidy up what is done." 3                                  # these three ask, so they wait in the Inbox
say webhook "Set up the webhook." 3
say region2 "Where do we begin?" 3
menu loose2 Pin
run "[...document.querySelectorAll('[data-coding-fold]')].find((e) => /handbook/.test(e.getAttribute('aria-label')))?.click()"
menu old Archive
order open "/?app=tung.tutor.app" >/dev/null; sleep 1
run "[...document.querySelectorAll('button')].find((b) => /New topic/.test(b.textContent))?.click()"
order type '["input[aria-label=\"What do you want to learn?\"]","System programming"]' >/dev/null; sleep .3
run "[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Create topic')?.click()"; sleep 1
order eval "location.pathname + location.search" >"$WALK/topic.txt"
order eval "JSON.stringify(Object.entries(localStorage).filter(([key]) => !/left-at/.test(key)))" >"$WALK/storage.json"
echo "errors: $(order errors "")"
echo "up: $(of origin), its content in $WALK"
