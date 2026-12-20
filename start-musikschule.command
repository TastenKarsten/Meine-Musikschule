#!/bin/bash
# Startet die Mobile Musikschule nur auf diesem Mac und öffnet sie im Browser.
exec bash "$(dirname "$0")/scripts/musikschule-start.sh" lokal
