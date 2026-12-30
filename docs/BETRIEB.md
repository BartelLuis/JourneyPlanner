# Betriebsanleitung – JourneyPlanner im Docker-Container

Diese Anleitung beschreibt Aufbau, Start, Erstkonfiguration, HTTPS-Ausbau, Updates,
Backup und Härtung des Container-Betriebs. Zielgruppe: Admin des eigenen Servers/VPS.

## Überblick

| Baustein | Wert |
|---|---|
| Image | 2-Stage-Build: `node:22-alpine` (Build) → `node:22-alpine` (Runtime) |
| Laufzeit-Prozess | `node server/index.mjs` – **keine npm-Abhängigkeiten im Server** |
| Port (im Container) | `8787` (`/healthz` für Healthchecks) |
| Daten | Volume `/data` → `users.json`, `rides/<name>.json` (Nutzer + Fahrten) |
| Benutzer im Container | `node` (UID 1000) – kein Root |
| Session-Speicher | RAM (Neustart = alle abgemeldet, Daten bleiben) |

Die einzige zustandsbehaftete Abhängigkeit ist `/data`. Der Container ist deshalb sonst
zustandslos und beliebig ersetzbar (Rollback = altes Image wieder starten).

---

## 1. Schnellstart

### Variante A: docker compose (empfohlen)

```bash
git clone https://github.com/BartelLuis/JourneyPlanner.git
cd JourneyPlanner
docker compose up -d --build
docker compose ps           # sollte nach ~15s „healthy" zeigen
```

Die App lauscht standardmäßig **nur auf 127.0.0.1:8787** (`ports: "127.0.0.1:8787:8787"`).
Von außen ist sie damit erst einmal nicht erreichbar – bewusst so (siehe Abschnitt 4).

### Variante B: docker run

```bash
docker build -t journeyplanner:latest .
docker volume create journeyplanner-data

docker run -d \
  --name journeyplanner \
  --restart unless-stopped \
  -p 127.0.0.1:8787:8787 \
  -v journeyplanner-data:/data \
  journeyplanner:latest
```

### Prüfen, ob alles läuft

```bash
curl -s http://127.0.0.1:8787/healthz     # -> {"ok":true}
docker logs journeyplanner
```

---

## 2. Erste Schritte: Login einrichten

Ohne Nutzer lehnt der Server jede Anmeldung ab. Nutzer werden **im Container** verwaltet:

```bash
# interaktiv (Passwort-Eingabe ist versteckt):
docker compose exec journeyplanner npm run user -- add luis

# skriptgesteuert (CI/Initialisierung – landet ggf. in der Shell-Historie):
docker compose exec -e JP_PASSWORD='sicheres-passwort' journeyplanner \
  npm run user -- add luis
```

Bei `docker run` heißt der Service `docker exec -it journeyplanner npm run user -- add luis`.

Weitere Befehle:

```bash
npm run user -- list             # Nutzer anzeigen
npm run user -- passwd <name>    # Passwort ändern (prüft altes Passwort)
npm run user -- remove <name>    # Nutzer entfernen (Fahrten-Datei bleibt)
```

Danach: `http://<server>/login` öffnen und anmelden. **Vor dem Internet-Betrieb einmal
einloggen und unter „Einstellungen" die Kontakt-/Impressumsangabe setzen** – die
Transitous-Richtlinie verlangt Kontaktinfo bei Browser-Apps.

---

## 3. Konfiguration (Umgebungsvariablen)

| Variable | Default | Bedeutung |
|---|---|---|
| `PORT` | `8787` | Listen-Port **im Container** |
| `HOST` | `0.0.0.0` | Bind-Adresse im Container (Port-Veröffentlichung regelt docker) |
| `DATA_DIR` | `/data` | Nutzer- & Fahrten-Dateien |
| `DIST_DIR` | `dist` | Build-Assets (im Image vorhanden) |
| `SESSION_TTL_HOURS` | `168` | Sitzungsdauer in Stunden (7 Tage) |
| `TRUST_PROXY` | `0` | `1` setzen **hinter** vertrauenswürdigem Reverse-Proxy (X-Forwarded-For/Proto auswerten) |
| `COOKIE_SECURE` | `auto` | `auto`/`true`/`false` – Secure-Flag des Session-Cookies |
| `TZ` | `Europe/Berlin` | Zeitzone des Containers (Logs) |

Werte in `docker-compose.yml` unter `environment:` setzen und `docker compose up -d` neu anwenden.

---

## 4. HTTPS & Internet-Betrieb (Pflicht für WWW!)

Der Session-Cookie braucht `Secure` → die Seite muss über HTTPS ausgeliefert werden.
Standard-Workflow: Container lokal, TLS-Terminierung im Reverse-Proxy.

### 4a. Caddy (am einfachsten – Zertifikate automatisch via Let's Encrypt)

`Caddyfile` neben der `docker-compose.yml`:

```caddy
fahrten.example.com {
    reverse_proxy journeyplanner:8787
}
```

In der `docker-compose.yml` den Caddy-Service aktivieren (Kommentarzeichen entfernen),
`TRUST_PROXY=1` setzen, `ports:` des Caddy-Service auf `80/443` zeigen lassen:

```bash
docker compose up -d
```

Caddy braucht für Let's Encrypt einen Server, der aus dem Internet auf Port 80/443
erreichbar ist, und einen DNS-Eintrag `fahrten.example.com → Server-IP`.

### 4b. nginx (bestehende Installation)

```nginx
server {
    listen 443 ssl http2;
    server_name fahrten.example.com;

    # ssl_certificate / ssl_certificate_key ... (z. B. via certbot)

    location / {
        proxy_pass http://127.0.0.1:8787;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Dann in der Compose-Datei `TRUST_PROXY=1` setzen (damit Rate-Limit die echte Client-IP
sieht und das Cookie `Secure` bekommt).

### 4c. Ohne Reverse-Proxy direkt exponieren (nur für Test, nicht für Produktion)

```bash
docker run ... -p 8787:8787 -e TRUST_PROXY=0 ...
```

Ohne TLS bleibt das `Secure`-Flag aus → nur für lokale Tests geeignet.

---

## 5. Fertiges Image aus GitHub Container Registry

Jeder Push auf `main` (und jedes `v*`-Tag) baut automatisch:

```bash
docker pull ghcr.io/bartelluis/journeyplanner:latest   # Branch main
docker pull ghcr.io/bartelluis/journeyplanner:0.2.0   # Tag v0.2.0
```

Statt `build: .` in der Compose-Datei:

```yaml
services:
  journeyplanner:
    image: ghcr.io/bartelluis/journeyplanner:latest
    # ... Rest identisch
```

Architekturen: `linux/amd64` und `linux/arm64`.

> **Einmalig nach dem ersten CI-Build:** GitHub Container Registry paketiert Images
> standardmäßig als *privat*, obwohl dieses Repository öffentlich ist. Für anonymes
> `docker pull` unter *Settings → Packages → journeyplanner → Package settings →
> Change visibility → Public* umstellen (oder `docker login ghcr.io` verwenden).

---

## 6. Update / neue Version ausrollen

**Selbst gebaut (aus dem Repo):**

```bash
cd JourneyPlanner
git pull
docker compose up -d --build
```

**Aus GHCR:**

```bash
docker compose pull
docker compose up -d
```

Die Fahrten/Nutzer bleiben im Volume erhalten – ein Rollback ist simpel:

```bash
docker tag journeyplanner:latest journeyplanner:backup-vorher
git checkout <alter-stand>
docker compose up -d --build
```

---

## 7. Backup & Restore

Alle Daten liegen in `/data` (Standard: Named Volume `journeyplanner-data`).

```bash
# Backup (Stop nicht zwingend nötig, Dateien sind klein; für Sicherheit: stoppen)
docker run --rm -v journeyplanner-data:/data -v "$PWD":/backup alpine \
  tar czf /backup/journeyplanner-data-$(date +%F).tar.gz -C /data .

# Restore
docker run --rm -v journeyplanner-data:/data -v "$PWD":/backup alpine \
  sh -c "rm -rf /data/* && tar xzf /backup/journeyplanner-data-2026-12-30.tar.gz -C /data"
```

Wer lieber Dateien im Host-Dateisystem hat, kann statt des Named Volumes einen
Bind-Mount nutzen (Linux: Rechte beachten – der Container läuft als UID 1000):

```yaml
    volumes:
      - ./data:/data
```

```bash
mkdir -p ./data && sudo chown -R 1000:1000 ./data
```

Das Nutzer-Passwort aus einem Backup bleibt nach dem Restore gültig (Hash liegt in users.json).

---

## 8. Monitoring & Logs

```bash
docker ps                       # Health-Spalte: (healthy)/(unhealthy)
docker logs -f journeyplanner   # Login-Versuche (ohne Passwörter), Requests, Fehler
docker inspect --format '{{json .State.Health}}' journeyplanner
```

Externe Monitore (Uptime-Kuma, Checkmk, …) können `http://server:8787/healthz`
pollen (liefert `200 {"ok":true}`, ohne Session).

---

## 9. Containerspezifische Härtung (optional, aber empfohlen)

- **Non-Root**: Image läuft als UID 1000 (`node`) – fertig eingebaut.
- **Read-only Root-FS** in der Compose-Datei:
  ```yaml
      read_only: true
      tmpfs:
        - /tmp
  ```
  (Die App schreibt nur nach `/data`.)
- **Ressourcenlimits**: `mem_limit: 256m`, `cpus: 0.5` – der Server ist schlank,
  mehr braucht er nicht.
- **Port-Publishing**: `-p 127.0.0.1:8787:8787` beibehalten oder Funktionen der
  Host-Firewall nutzen (Docker umgeht ansonsten ufw/iptables-Regeln für published Ports
  teilweise – deshalb besser nur auf Loopback binden und über Proxy gehen).
- **Kein automatisches `docker exec` mit Root**: Container führt standardmäßig
  nur `node` aus; Wartungs-Kommandos aus Abschnitt 2 sind bewusst simpel gehalten.
- **Rate-Limiting ist aktiv**: Login 10 Versuche/15 Min pro IP+Nutzername, global
  300 Requests/10 s pro IP. Bei vielen Nutzern hinter einem Proxy `TRUST_PROXY=1`
  nicht vergessen, sonst zählt der Proxy als eine einzige IP.
- **Base-Image aktuell halten**: gelegentlich `docker pull node:22-alpine` +
  Rebuild, oder Watchtower o. ä. verwenden (bewusst abwägen – automatische Updates
  sind bequem, können aber auch ungeprüfte Versionen ausrollen).

---

## 10. Troubleshooting

| Problem | Ursache/Lösung |
|---|---|
| Container startet, aber `unhealthy` | `docker logs` prüfen; meist falsches `DIST_DIR` oder Port-Konflikt |
| Login funktioniert nicht / Cookie weg | Hinter Proxy ohne TLS: `COOKIE_SECURE=true` erzwingt Secure **nicht setzen ohne HTTPS**; mit TLS + `TRUST_PROXY=1` sollte es automatisch funktionieren |
| Rate-Limit greift sofort für alle | `TRUST_PROXY=1` fehlt → alle Requests kommen über die Proxy-IP rein |
| „Permission denied“ beim Bind-Mount | `chown -R 1000:1000 ./data` (Container-UID) |
| Nutzer-CLI hängt bei Passwort-Abfrage | `docker exec` ohne `-it` → interaktive Abfrage geht nicht; stattdessen `JP_PASSWORD=...` nutzen |
| Healthcheck schlägt nach Node-Start fehl | `start_period` erhöhen; `/healthz` manuell curlen |
| Passwort weg/vergessen | `docker compose exec -e JP_PASSWORD_OLD=<neu> ...` – nein: altes Passwort ist Pflicht. Notfall: `data/users.json` umbenennen (`mv … users.json.bak`) → Nutzer neu anlegen; Fahrten liegen getrennt in `rides/`. |

---

## Kurz-Checkliste für den Livegang

1. `docker compose up -d --build` → `healthy`
2. Nutzer angelegt (Abschnitt 2)
3. DNS + Reverse-Proxy mit TLS (Abschnitt 4) → `https://fahrten.example.com`
4. `TRUST_PROXY=1` gesetzt, App neu gestartet
5. Login getestet, Einstellungen → Kontakt-Info gesetzt
6. `data`-Backup eingerichtet (Abschnitt 7)
