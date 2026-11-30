#!/usr/bin/env bash
# Úplná záloha za běhu: konzistentní snímek SQLite databáze (classmate-….db) a archiv všech ostatních souborů z datové složky
# (klíče a .secret, nahrávky, obrázky a přílohy poznámek, VAPID a FCM klíče; classmate-files-….tar.gz). Obnova potřebuje oboje.
# Použití: ./scripts/backup.sh [cílová-složka]. Soubor compose lze změnit proměnnou COMPOSE_FILE (výchozí docker-compose.lan.yml, jinak docker-compose.yml),
# BACKUP_FILES=0 vynechá archiv souborů.
# Doporučení: spouštět z cronu denně a kopírovat mimo server, viz DEPLOY.md.
set -euo pipefail
cd "$(dirname "$0")/.."
COMPOSE_FILE="${COMPOSE_FILE:-$( [ -f docker-compose.lan.yml ] && echo docker-compose.lan.yml || echo docker-compose.yml )}"
# BACKUP_REMOTE a BACKUP_PING_URL jdou nastavit i v .env (cron .env nečte)
for v in BACKUP_REMOTE BACKUP_PING_URL; do
  if [ -z "${!v:-}" ] && [ -f .env ]; then x="$(grep -E "^$v=" .env | tail -n1 | cut -d= -f2- || true)"; [ -n "$x" ] && export "$v=$x"; fi
done
DC="docker compose -f $COMPOSE_FILE"
DEST="${1:-./backups}"
mkdir -p "$DEST"
STAMP="$(date +%Y%m%d-%H%M%S)"
$DC exec -T app node -e "
const D=require('better-sqlite3');
new D('/data/classmate.db',{readonly:true}).backup('/tmp/backup.db').then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1)})"
# kontrola, že je hotový snímek v pořádku (ne jen živá databáze), ještě než se zkopíruje
CHECK="$($DC exec -T app node -e "
const D=require('better-sqlite3');const d=new D('/tmp/backup.db',{readonly:true});console.log('integrity:',d.pragma('integrity_check',{simple:true}))" 2>&1 || true)"
case "$CHECK" in
  *"integrity: ok"*) ;;
  *) echo "Pozor: kontrola zálohy databáze nevyšla (${CHECK:-bez výstupu}), záloha může být poškozená." >&2; $DC exec -T app rm -f /tmp/backup.db >/dev/null 2>&1 || true; exit 1 ;;
esac
# „docker compose cp“ občas vrací nenulový kód, i když soubor zkopíroval, proto se kontroluje výsledek
$DC cp app:/tmp/backup.db "$DEST/classmate-$STAMP.db" || echo "docker compose cp skončil kódem $? (kontroluji soubor)" >&2
[ -s "$DEST/classmate-$STAMP.db" ] || { echo "Záloha se nezkopírovala." >&2; exit 1; }
$DC exec -T app rm -f /tmp/backup.db >/dev/null 2>&1 || true
# ostatní soubory (klíče, nahrávky, obrázky, přílohy) bez živé databáze, kterou nahrazuje snímek výše
FILES=""
if [ "${BACKUP_FILES:-${BACKUP_IMAGES:-1}}" != "0" ]; then
  FILES="$DEST/classmate-files-$STAMP.tar.gz"
  $DC exec -T app tar -C /data --exclude=./classmate.db --exclude=./classmate.db-wal --exclude=./classmate.db-shm -cf - . | gzip > "$FILES"
  # archiv se musí dát přečíst, jinak se záloha nepovažuje za hotovou
  if ! gzip -t "$FILES" 2>/dev/null || ! tar -tzf "$FILES" >/dev/null 2>&1; then echo "Archiv souborů je poškozený nebo prázdný." >&2; rm -f "$FILES"; exit 1; fi
  chmod 600 "$FILES"
fi
# ponech posledních 30 záloh
ls -1t "$DEST"/classmate-2*.db 2>/dev/null | tail -n +31 | xargs -r rm -- || true
ls -1t "$DEST"/classmate-files-*.tar.gz "$DEST"/classmate-images-*.tar.gz 2>/dev/null | tail -n +31 | xargs -r rm -- || true
echo "Záloha: $DEST/classmate-$STAMP.db${FILES:+ a $FILES}"
# Záloha jen na stejném stroji nestačí. BACKUP_REMOTE (cíl rclone, např. "b2crypt:classmate" nebo "gdrive-crypt:classmate") ji nahraje mimo server;
# kopii vždy šifruj (rclone crypt), v databázi jsou jména, známky a zprávy žáků a v archivu klíče. Bez rclone se krok přeskočí.
if [ -n "${BACKUP_REMOTE:-}" ]; then
  if command -v rclone >/dev/null 2>&1; then
    if rclone copyto "$DEST/classmate-$STAMP.db" "$BACKUP_REMOTE/classmate-$STAMP.db" --quiet \
      && { [ -z "$FILES" ] || rclone copyto "$FILES" "$BACKUP_REMOTE/classmate-files-$STAMP.tar.gz" --quiet; }; then
      echo "Nahráno do $BACKUP_REMOTE"
    else
      echo "Nahrání do $BACKUP_REMOTE selhalo." >&2
      [ -n "${BACKUP_PING_URL:-}" ] && curl -fsS -m 10 "${BACKUP_PING_URL%/}/fail" >/dev/null 2>&1
      exit 1
    fi
    # vzdálených záloh drž posledních 30 od každého druhu
    rclone lsf "$BACKUP_REMOTE" --files-only 2>/dev/null | grep '^classmate-2.*\.db$' | sort -r | tail -n +31 | while read -r f; do rclone deletefile "$BACKUP_REMOTE/$f" --quiet || true; done
    rclone lsf "$BACKUP_REMOTE" --files-only 2>/dev/null | grep '^classmate-files-.*\.tar\.gz$' | sort -r | tail -n +31 | while read -r f; do rclone deletefile "$BACKUP_REMOTE/$f" --quiet || true; done
  else
    echo "BACKUP_REMOTE je nastavené, ale rclone není nainstalovaný (apt install rclone)." >&2
  fi
fi
# Hlídání: BACKUP_PING_URL (Healthchecks.io, Uptime Kuma push) se zavolá až po skutečném dokončení zálohy; když zálohy přestanou chodit, přijde upozornění.
[ -n "${BACKUP_PING_URL:-}" ] && curl -fsS -m 10 "$BACKUP_PING_URL" >/dev/null 2>&1 || true
