#!/bin/sh
# The tests whose name has these words, and no others: test/only.sh "phone's foot"
cd "$(dirname "$0")/.." && exec node --disable-warning=ExperimentalWarning \
	--import @earendil-works/pi-roam/v1/testing/register --test --test-timeout=45000 \
	--test-name-pattern="$1" "test/*.test.ts"
