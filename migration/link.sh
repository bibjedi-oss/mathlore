#!/bin/bash
set -euo pipefail
umask 077
[[ $(id -u) == 0 && $(hostname -s) == cv8479445 && $(pwd) == /opt/mathlore/migration ]] || { echo 'Wrong server or directory'; exit 1; }
d=/root/.archi-7d84
a=/root/.ssh/authorized_keys
[[ ! -L /root/.ssh && ! -L "$a" ]] || exit 1
mkdir -p /root/.ssh
mkdir "$d" || { echo 'One-time setup already used'; exit 1; }
now=$(date +%s)
end=$((now+7200))
expiry=$(date -u -d "@$end" +%Y%m%d%H%M%SZ)
echo "$end" > "$d/end"
cat > "$d/run" <<'RUN'
#!/bin/bash
set -eu
left=$(( $(cat /root/.archi-7d84/end) - $(date +%s) ))
(( left > 0 && left <= 7200 )) || exit 1
cd /opt/mathlore/migration
exec timeout -k 2 "$left" /bin/bash -c "${SSH_ORIGINAL_COMMAND:?No command supplied}"
RUN
chmod 700 "$d/run"
systemd-run --quiet --unit=archi-expire-7d84 --on-active=2h /usr/bin/sed -i '/ archi-migration-7d84$/d' "$a"
printf '\nrestrict,expiry-time="%s",command="/root/.archi-7d84/run" ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIDuG/Q0iOWmGpTYxqfqcE1O9KEdtwxbyc2vGr/db0eay archi-migration-7d84\n' "$expiry" >> "$a"
echo "SSH READY until $expiry (UTC)"
ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
