#!/bin/bash
# Startet die Mobile Musikschule so, dass auch iPhone und iPad im eigenen WLAN zugreifen können.
exec bash "$(dirname "$0")/scripts/musikschule-start.sh" wlan
