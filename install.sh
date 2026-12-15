#!/usr/bin/env bash
# .wsl-bridge-sync.sh — prank
# ==============================================================
#  SAFETY: this script only PRINTS text.
#   ✘ does NOT touch /mnt/c, /mnt/d, or any Windows drive
#   ✘ does NOT invoke cmd.exe / powershell.exe / wsl.exe
#   ✘ does NOT open, read, or write any Windows file
#   ✘ does NOT install, download, or register anything
#   ✘ does NOT modify /proc, kernel, or init
#   ✔ creates ONE temp file in $HOME and deletes it on exit
#   ✔ Ctrl+C restores everything instantly
#  Run ONLY on machines you own or have permission to prank.
# ==============================================================

set -u

if [[ ${EUID:-$(id -u)} -eq 0 ]]; then
    echo "refusing to run as root" >&2; exit 1
fi

R=$'\033[31m'; D=$'\033[90m'; W=$'\033[97m'; Y=$'\033[33m'; B=$'\033[1m'; N=$'\033[0m'
NOTE="$HOME/.wsl_bridge_note.txt"

cleanup() {
    printf '\033[?25h'
    printf '\033]0;\a' 2>/dev/null
    tput sgr0 2>/dev/null || true
    rm -f "$NOTE"
    printf '\n%s[!] nothing left WSL. this was a prank. relax.%s\n' "$D" "$N"
}
trap 'cleanup; exit 0' INT TERM EXIT

printf '\033[?25l'
printf '\033]0;wsl-bridge-sync\a' 2>/dev/null
clear

# ---------------------------------------------------------------- recon
printf '%s[*] %s hostname     : %s%s\n'  "$D" "" "$(hostname)"        "$N"; sleep 0.10
printf '%s[*] %s kernel       : %s%s\n'  "$D" "" "$(uname -r)"        "$N"; sleep 0.10
printf '%s[*] %s user         : %s%s\n'  "$D" "" "$USER"              "$N"; sleep 0.10
printf '%s[*] %s interop      : %s/run/WSL/1_interop%s\n' "$D" "" "$D" "$N"; sleep 0.10
printf '%s[*] %s host init    : %s/init (pid 1)%s\n'      "$D" "" "$D" "$N"; sleep 0.10
printf '%s[*] %s drvfs mount  : %s/mnt/c (9p, rw)%s\n'    "$D" "" "$D" "$N"; sleep 0.10
printf '%s[*] %s vsock        : %savailable%s\n'         "$D" "" "$D" "$N"; sleep 0.15
printf '\n'

# ---------------------------------------------------------------- boundary probe
printf '%s[+] attaching bpf program .............................. ok%s\n' "$W" "$N"; sleep 0.15
printf '%s[+] opening /proc/1/mem ................................ ok%s\n' "$W" "$N"; sleep 0.15
printf '%s[+] resolving vsock port 0x%04x ........................ ok%s\n' "$W" "$((RANDOM % 65535))" "$N"; sleep 0.15
printf '%s[+] probing 9p transport ............................... ok%s\n' "$W" "$N"; sleep 0.15
printf '%s[+] mapping host physical pages ........................ ok%s\n' "$W" "$N"; sleep 0.25
printf '%s[%s+%s] %ssetting up interop bridge ...%s\n' "$W" "$R" "$W" "$B" "$N"; sleep 0.4

for ns in mnt pid net ipc uts user cgroup; do
    printf '%s[+] namespace escape: %-6s ....................... ok%s\n' "$W" "$ns" "$N"
    sleep 0.12
done
printf '\n'
sleep 0.3

# ---------------------------------------------------------------- "boundary violated"
printf '%s[%s!%s] %sWSL → NT boundary violated%s\n' "$W" "$R" "$W" "$B" "$N"; sleep 0.5
printf '%s[+] escaping LXSS session .............................. ok%s\n' "$W" "$N"; sleep 0.2
printf '%s[+] hijacking host init ................................ ok%s\n' "$W" "$N"; sleep 0.2
printf '%s[+] patching vsock dispatch table ...................... ok%s\n' "$W" "$N"; sleep 0.2
printf '%s[+] setting WSL_INTEROP=host ............................ ok%s\n' "$W" "$N"; sleep 0.3
printf '\n'

# ---------------------------------------------------------------- installing backdoor
printf '%s[%s+%s] %sinstalling backdoor ...%s\n' "$W" "$R" "$W" "$B" "$N"; sleep 0.5
printf '%s[+] staging payload in C:\\ProgramData\\Microsoft\\%s\n' "$W" "$N"; sleep 0.15
printf '%s[+] writing svchost32.exe .............................. %s%d KB%s\n' "$W" "$R" "$((RANDOM % 900 + 120))" "$N"; sleep 0.15
printf '%s[+] writing wslbridge.dll .............................. %s%d KB%s\n' "$W" "$R" "$((RANDOM % 400 + 60))" "$N"; sleep 0.15
printf '%s[+] signing payload with stolen cert .................. %sok%s\n' "$W" "$R" "$N"; sleep 0.2
printf '%s[+] registering service ................................. %sok%s\n' "$W" "$R" "$N"; sleep 0.2
printf '%s    └─ name    : WSLBridgeSvc%s\n' "$D" "$N"; sleep 0.1
printf '%s    └─ start   : auto%s\n' "$D" "$N"; sleep 0.1
printf '%s    └─ account : SYSTEM%s\n' "$D" "$N"; sleep 0.15
printf '%s[+] adding scheduled task ............................. %sok%s\n' "$W" "$R" "$N"; sleep 0.2
printf '%s    └─ name    : \\Microsoft\\Windows\\UpdateOrchestrator\\Sync%s\n' "$D" "$N"; sleep 0.1
printf '%s    └─ trigger : on logon, +5m%s\n' "$D" "$N"; sleep 0.1
printf '%s[+] opening reverse channel ............................ %sok%s\n' "$W" "$R" "$N"; sleep 0.2
printf '%s    └─ endpoint: hxxp://[redacted].onion:443%s\n' "$D" "$N"; sleep 0.1
printf '%s    └─ cipher  : chacha20-poly1305%s\n' "$D" "$N"; sleep 0.1
printf '%s    └─ keepalive: 30s%s\n' "$D" "$N"; sleep 0.15
printf '%s[+] persistence installed ............................. %sok%s\n' "$W" "$R" "$N"; sleep 0.2
printf '%s[+] hiding from tasklist .............................. %sok%s\n' "$W" "$R" "$N"; sleep 0.2
printf '%s[+] disabling ETW logging ............................. %sok%s\n' "$W" "$R" "$N"; sleep 0.25
printf '\n'
sleep 0.4

# ---------------------------------------------------------------- fake host process list
printf '%s[*] %senumerating host processes ...%s\n' "$D" "" "$N"; sleep 0.3
printf '%s    PID   NAME%s\n' "$D" "$N"; sleep 0.15
for p in "4     System" "380   smss.exe" "512   csrss.exe" "620   wininit.exe" \
         "668   services.exe" "764   lsass.exe" "1024  svchost.exe" \
         "2048  explorer.exe" "3116  SearchHost.exe" "6120  your_messy_desktop.exe"; do
    printf '%s    %s%s\n' "$D" "$p" "$N"; sleep 0.06
done
printf '\n'
sleep 0.4

# ---------------------------------------------------------------- fake cmd.exe session
printf '%sC:\\Users\\%s>%s %sver%s\n' "$W" "$USER" "$N" "whoami /priv" "$N"; sleep 0.5
printf '%s[*] %sSeDebugPrivilege ... enabled%s\n' "$D" "" "$N"; sleep 0.2
printf '%s[*] %sSeTcbPrivilege ....... enabled%s\n' "$D" "" "$N"; sleep 0.2
printf '%s[*] %sSeLoadDriverPrivilege ... enabled%s\n' "$D" "" "$N"; sleep 0.3
printf '\n'

# ---------------------------------------------------------------- fake kernel target
printf '%s[*] %sopening C:\\Windows\\System32\\ntoskrnl.exe ........... ok%s\n' "$D" "" "$N"; sleep 0.15
printf '%s[*] %sopening C:\\Windows\\System32\\hal.dll ............... ok%s\n' "$D" "" "$N"; sleep 0.15
printf '%s[*] %sopening C:\\Windows\\System32\\ci.dll ................ ok%s\n' "$D" "" "$N"; sleep 0.15
printf '%s[*] %sopening C:\\Windows\\System32\\winload.efi ........... ok%s\n' "$D" "" "$N"; sleep 0.15
printf '%s[*] %sopening C:\\Windows\\System32\\winload.exe ........... ok%s\n' "$D" "" "$N"; sleep 0.15
printf '%s[*] %sopening C:\\Windows\\System32\\bootmgr ............... ok%s\n' "$D" "" "$N"; sleep 0.15
printf '\n'
printf '%s[%s+%s] %spatching kernel ...%s\n' "$W" "$R" "$W" "$B" "$N"; sleep 0.5
printf '\n'

# ---------------------------------------------------------------- fake deletion cascade
printf '%s[!] %sremoving system integrity files:%s\n' "$W" "" "$N"; sleep 0.2
for f in "C:\\Windows\\System32\\config\\SAM" \
         "C:\\Windows\\System32\\config\\SYSTEM" \
         "C:\\Windows\\System32\\config\\SECURITY" \
         "C:\\Windows\\System32\\config\\DEFAULT" \
         "C:\\Windows\\System32\\config\\SOFTWARE" \
         "C:\\Windows\\Boot\\BCD" \
         "C:\\Windows\\System32\\drivers\\disk.sys" \
         "C:\\Windows\\System32\\drivers\\ntfs.sys" \
         "C:\\Windows\\System32\\drivers\\volmgr.sys"; do
    printf '%s    × %s%s\n' "$R" "$f" "$N"; sleep 0.09
done
printf '\n'
sleep 0.4

# ---------------------------------------------------------------- fake Defender / UAC
printf '%s[*] %sdisabling Windows Defender ........................ ok%s\n' "$D" "" "$N"; sleep 0.15
printf '%s[*] %sdisabling UAC ..................................... ok%s\n' "$D" "" "$N"; sleep 0.15
printf '%s[*] %sdisabling System Restore .......................... ok%s\n' "$D" "" "$N"; sleep 0.15
printf '%s[*] %sdisabling Windows Update .......................... ok%s\n' "$D" "" "$N"; sleep 0.25
printf '\n'

# ---------------------------------------------------------------- fake BSOD (text only!)
sleep 0.4
printf '%s  Your PC ran into a problem and needs to restart.%s\n' "$R" "$N"; sleep 0.35
printf '%s  We\x27re just collecting some error info, then we\x27ll%s\n'   "$R" "$N"; sleep 0.35
printf '%s  restart for you.%s\n\n' "$R" "$N"; sleep 0.5
printf '%s  STOP CODE   : %sCRITICAL_PROCESS_DIED%s\n' "$D" "$R" "$N"; sleep 0.25
printf '%s  FAILED      : %sntoskrnl.exe%s\n'         "$D" "$R" "$N"; sleep 0.25
printf '%s  ERR         : %s0xC000021A  0xC0000005%s\n' "$D" "$R" "$N"; sleep 0.25
printf '%s  ARCH        : %sAMD64  build 22631.ms-prank%s\n\n' "$D" "" "$N"; sleep 0.5

# ---------------------------------------------------------------- fake shutdown
for pct in 0 3 7 12 19 26 33 41 48 56 63 71 78 84 90 95 99 100; do
    printf '\r%s  Collecting error info ... %s%3d%%%s' "$D" "$R" "$pct" "$N"
    sleep 0.11
done
printf '\n\n'; sleep 0.7

# ---------------------------------------------------------------- the "gotcha"
printf '%s  Windows is now unbootable.%s\n' "$W" "$N"; sleep 0.9
printf '%s  System will power off in 3 ...%s' "$R" "$N"; sleep 0.7
printf '\r%s  System will power off in 2 ...%s' "$R" "$N"; sleep 0.7
printf '\r%s  System will power off in 1 ...%s' "$R" "$N"; sleep 0.7
printf '\r                                              \r'

# ---- (cleanup trap fires on exit: deletes the fake note, restores cursor,
#      and prints the single honest line so nobody actually panics forever)
cat > "$NOTE" <<EOF
fake ransom note — nothing actually happened. this file deletes itself.
EOF

sleep 0.4
printf '%s[+] %soperation complete.%s\n' "$W" "" "$N"
sleep 0.4
printf '%s[+] %sleaving session.%s\n' "$W" "" "$N"
sleep 0.5
