#!/bin/sh
# Einfaches DHCP-Skript für busybox udhcpc, wenn der Kindle schläft
# (das eingebaute setzt dann keine Standardroute).
case "$1" in
  bound|renew)
    ifconfig "$interface" "$ip" netmask "${subnet:-255.255.255.0}"
    while route del default dev "$interface" 2>/dev/null; do :; done
    for r in $router; do route add default gw "$r" dev "$interface"; break; done
    ziel=$(readlink -f /etc/resolv.conf 2>/dev/null); [ -n "$ziel" ] || ziel=/etc/resolv.conf
    : > "$ziel"
    for d in $dns; do echo "nameserver $d" >> "$ziel"; done
    ;;
esac
exit 0
