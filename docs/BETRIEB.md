# Betriebsanleitung – JourneyPlanner im Docker-Container

Anleitung für den Betrieb mit Docker – wahlweise **mit dem fertigen Image aus der GitHub
Container Registry** (kein Clone, kein Build) oder **selbst gebaut** aus dem Quellcode.
Enthalten: Erstkonfiguration, HTTPS-Ausbau, Updates, Backup, Härtung, Troubleshooting.
Zielgruppe: Admin des eigenen Servers/VPS.

## Überblick

| Baustein | Wert |
|---|---|
| Runtime-Image | `node:22-alpine`, 2-Stage-Build, **keine npm-Abhängigkeiten im Server** |
| Laufzeit-Prozess | `node server/index.mjs` |
| Port (im Container) | `8787` (`/healthz` für Healthchecks) |
| Daten | Volume `/data` → `users.json`, `rides/<name>.json` (Nutzer + Fahrten) |
| Benutzer im Container | `node` (UID 1000) – kein Root |
| Session-Speicher | RAM (Neustart meldet alle ab – Daten unberührt) |
| Architekturen | `linux/amd64` und `linux/arm64` (Raspberry Pi/Homelab) |

Die einzige zustandsbehaftete Abhängigkeit ist `/data`. Der Container ist sonst
zustandslos und beliebig ersetzbar (Rollback = altes Image wieder starten).

---

## 1. Schnellstart

### Variante A – fertiges Image aus GHCR (empfohlen, kein Build nötig)

Auf dem Server wird **nichts vom Repository gebraucht**. Nur einen Ordner anlegen,
die fertige Compose-Datei herunterladen, starten. Wer gleich HTTPS inklusive haben
will, nimmt stattdessen das Komplett-Set aus [`BETRIEB-CADDY.md`](BETRIEB-CADDY.md)
(App + Caddy in einem Stack):

```bash
mkdir journeyplanner && cd journeyplanner

# Compose-Datei für den reinen Image-Betrieb herunterladen:
curl -O https://raw.githubusercontent.com/BartelLuis/JourneyPlanner/main/compose.image.yml

docker compose -f compose.image.yml up -d
docker compose -f compose.image.yml ps     # nach ~15 s: „healthy"
```

Randnotiz: `latest` zeigt immer auf den Stand von `main`. Wer feste Versionen will,
setzt `image: ghcr.io/bartelluis/journeyplanner:0.2.0` (Details in Abschnitt 5).

Ohne Compose, direkt mit `docker run`:

```bash
docker volume create journeyplanner-data

docker run -d \
  --name journeyplanner \
  --restart unless-stopped \
  -p 127.0.0.1:8787:8787 \
  -v journeyplanner-data:/data \
  ghcr.io/bartelluis/journeyplanner:latest
```

### Variante B – selbst bauen (aus dem Quellcode)

```bash
git clone https://github.com/BartelLuis/JourneyPlanner.git
cd JourneyPlanner
docker compose up -d --build
docker compose ps           # sollte nach ~15 s „healthy" zeigen
```

Geeignet, wenn du den Code ändern oder die App offline/lokal entwickeln willst.
Container-Name und Volume sind in beiden Varianten identisch – alle folgenden
Befehle funktionieren gleich.

### Prüfen, ob alles läuft (beide Varianten)

```bash
curl -s http://127.0.0.1:8787/healthz     # -> {"ok":true}
docker logs journeyplanner
```

---

## 2. Erste Schritte: Login einrichten

Ohne Nutzer lehnt der Server jede Anmeldung ab. Nutzer werden **im laufenden
Container** verwaltet – Änderungen sind sofort wirksam (kein Neustart nötig):

```bash
# interaktiv (Passwort-Eingabe ist versteckt):
docker exec -it journeyplanner npm run user -- add luis

# skriptgesteuert (CI/Initialisierung – landet ggf. in der Shell-Historie):
docker exec -e JP_PASSWORD='sicheres-passwort' journeyplanner \
  npm run user -- add luis
```

Bei Variante A mit Compose geht beides auch über den Servicenamen:
`docker compose -f compose.image.yml exec journeyplanner npm run user -- add luis`.

Weitere Befehle:

```bash
npm run user -- list             # Nutzer anzeigen
npm run user -- passwd <name>    # Passwort ändern (prüft altes Passwort)
npm run user -- remove <name>    # Nutzer entfernen (Fahrten-Datei bleibt)
```

Danach: `http://<server>/login` öffnen und anmelden. **Vor dem Internet-Betrieb einmal
einloggen und unter „Einstellungen“ die Kontakt-/Impressumsangabe setzen** – die
Transitous-Richtlinie verlangt Kontaktinfo bei Browser-Apps.

---

## 3. Konfiguration (Umgebungsvariablen)

| Variable | Default | Bedeutung |
|---|---|---|
| `PORT` | `8787` | Listen-Port **im Container** |
| `HOST` | `0.0.0.0` | Bind-Adresse im Container (Erreichbarkeit regelt docker) |
| `DATA_DIR` | `/data` | Nutzer- & Fahrten-Dateien |
| `DIST_DIR` | `dist` | Build-Assets (im Image vorhanden) |
| `SESSION_TTL_HOURS` | `168` | Sitzungsdauer in Stunden (7 Tage) |
| `TRUST_PROXY` | `0` | `1` setzen **hinter** vertrauenswürdigem Reverse-Proxy (X-Forwarded-For/Proto auswerten) |
| `COOKIE_SECURE` | `auto` | `auto`/`true`/`false` – Secure-Flag des Session-Cookies |
| `TZ` | `Europe/Berlin` | Zeitzone des Containers (Logs) |

Werte in der Compose-Datei unter `environment:` setzen und neu anwenden:

```bash
docker compose -f compose.image.yml up -d   # Variante A (wendet geänderte Werte an)
docker compose up -d                        # Variante B
```

---

## 4. HTTPS & Internet-Betrieb (Pflicht für WWW!)

Der Session-Cookie braucht `Secure` → die Seite muss über HTTPS ausgeliefert werden.
Standard-Workflow: Container bleibt auf `127.0.0.1` gebunden, TLS-Terminierung im
Reverse-Proxy. Für beide Start-Varianten identisch.

### 4a. Caddy (am einfachsten – Zertifikate automatisch via Let's Encrypt)

**Fertiges Komplett-Set (App-Image + Caddy inkl. TLS)** liegt unter `deploy/`:
`deploy/compose.caddy.yml` + `deploy/Caddyfile` – Schritt-für-Schritt-Anleitung:
[`BETRIEB-CADDY.md`](BETRIEB-CADDY.md).

Für ein eigenes Compose-Setup (z. B. selbst gebaute Variante) den in der
`docker-compose.yml` vorbereiteten Caddy-Service aktivieren (Kommentarzeichen entfernen),
`TRUST_PROXY=1` setzen und eine `Caddyfile` neben der Compose-Datei anlegen:

```caddy
fahrten.example.com {
    encode zstd gzip
    reverse_proxy journeyplanner:8787
}
```

Caddy braucht für Let's Encrypt einen Server, der aus dem Internet auf Port 80/443
erreichbar ist, und einen DNS-Eintrag `fahrten.example.com → Server-IP`.

### 4b. nginx (bestehende Installation auf dem Host)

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

Dann `TRUST_PROXY=1` setzen (damit Rate-Limit die echte Client-IP sieht und das
Cookie `Secure` bekommt).

### 4c. Ohne Reverse-Proxy direkt exponieren (nur Test, nicht Produktion)

```bash
docker run ... -p 8787:8787 -e TRUST_PROXY=0 ...
```

Ohne TLS bleibt das `Secure`-Flag aus → nur für lokale Tests geeignet.

---

## 5. Betrieb mit dem fertigen Image (GHCR) – vertieft

Jeder Push auf `main` und jedes `v*`-Tag baut automatisch Images und veröffentlicht
sie unter `ghcr.io/bartelluis/journeyplanner` – anonym pullbar, `linux/amd64` +
`linux/arm64`.

| Tag | Bedeutung | Empfehlung |
|---|---|---|
| `latest` | Stand des `main`-Branches | Tests, Playground |
| `0.2.0` / `0.2` | Release mit versionsgetaggtem Quellstand (`git tag v0.2.0`) | **Produktion (pinnen!)** |
| `{branch}` | beliebiger Branch-Build | Experimente |

### 5a. Installation komplett ohne Repository

Einzig notwendige Datei ist `compose.image.yml` (siehe Schnellstart Variante A).
Alternativ genügt auch dieses Minimal-Setup:

```bash
mkdir journeyplanner && cd journeyplanner
cat > compose.yaml <<'EOF'
services:
  journeyplanner:
    image: ghcr.io/bartelluis/journeyplanner:latest   # für Produktion: Versionspinner wie 0.2.0
    container_name: journeyplanner
    restart: unless-stopped
    ports: ["127.0.0.1:8787:8787"]
    environment:
      - TRUST_PROXY=0
    volumes:
      - journeyplanner-data:/data
    healthcheck:
      test: ["CMD", "node", "-e", "fetch('http://127.0.0.1:8787/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
      interval: 30s
      timeout: 5s
      retries: 3
      start_period: 15s
volumes:
  journeyplanner-data:
EOF
docker compose up -d
```

### 5b. Aktuelle installierte Version prüfen

```bash
docker inspect --format '{{ index .Config.Labels "org.opencontainers.image.version" }}' journeyplanner
# -> z. B. 0.2.0  (latest-Branch-Builds melden hier den Branch/Commit-Stand)
docker inspect --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}' journeyplanner
# -> Commit-SHA des Builds
```

Neue Releases/Tags findest du unter
`https://github.com/BartelLuis/JourneyPlanner/tags` bzw. auf der GHCR-Paketseite.

### 5c. Update auf einen neuen Stand (Container-Betrieb)

```bash
docker compose -f compose.image.yml pull      # neues Image laden (oder gezielter Tag)
docker compose -f compose.image.yml up -d     # Container austauschen (Daten bleiben)
docker image prune -f                          # alte Layer aufräumen (optional)
```

Bei `docker run`-Betrieb: `docker pull …`, dann Container stoppen/entfernen und mit
demselben `-v` (Volume!) neu starten.

Wichtig: Die Nutzer- und Fahrtdaten liegen im Volume `journeyplanner-data` – ein
Update berührt sie nicht.

### 5d. Rollback

```bash
docker compose -f compose.image.yml down
# in compose.image.yml die Image-Zeile auf die Vorversion drehen, z. B.:
#   image: ghcr.io/bartelluis/journeyplanner:0.1.0
docker compose -f compose.image.yml up -d
```

Das alte Image bleibt lokal vorhanden; `docker image ls` zeigt, was verfügbar ist.
Sicherer: **vor** jedem Update den bisherigen Stand notieren:

```bash
docker inspect --format '{{.Config.Image}}' journeyplanner   # z. B. ghcr.io/...:0.2.0
```

### 5e. Sollte `docker pull` je mit „denied“ abgelehnt werden

Packages erben bei öffentlichen Repositories normalerweise die Sichtbarkeit. Falls
dein Pull trotzdem abgelehnt wird: *github.com → Profil → Packages → journeyplanner →
Package settings → Change visibility → Public* (oder `docker login ghcr.io`).

---

## 6. Update beim selbst gebauten Container (Variante B)

```bash
cd JourneyPlanner
git pull
docker compose up -d --build
```

Rollback:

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
- **Port-Publishing**: `-p 127.0.0.1:8787:8787` beibehalten oder Host-Firewall nutzen
  (Docker umgeht ansonsten ufw/iptables-Regeln für veröffentlichte Ports teilweise –
  deshalb besser nur auf Loopback binden und über den Proxy gehen).
- **Version pinnen**: Für Produktion `image: …:0.2.0` statt `latest`, Updates bewusst
  einspielen (Abschnitt 5c). Tools wie Watchtower sind bequem, rollen aber auch
  ungeprüfte Stände aus – bewusst abwägen.
- **Rate-Limiting ist aktiv**: Login 10 Versuche/15 Min pro IP+Nutzername, global
  300 Requests/10 s pro IP. Bei vielen Nutzern hinter einem Proxy `TRUST_PROXY=1`
  nicht vergessen, sonst zählt der Proxy als eine einzige IP.
- **Base-Image aktuell halten**: bei Variante B gelegentlich `docker pull node:22-alpine`
  + Rebuild; bei Variante A genügt das regelmäßige `docker compose pull` – unsere
  Images werden bei jedem Release neu gebaut.

---

## 10. Troubleshooting

| Problem | Ursache/Lösung |
|---|---|
| Container startet, aber `unhealthy` | `docker logs` prüfen; meist falsches `DIST_DIR` oder Port-Konflikt |
| Login funktioniert nicht / Cookie weg | Hinter Proxy ohne TLS: `COOKIE_SECURE=true` **nicht ohne HTTPS setzen**; mit TLS + `TRUST_PROXY=1` funktioniert es automatisch |
| Rate-Limit greift sofort für alle | `TRUST_PROXY=1` fehlt → alle Requests kommen über die Proxy-IP rein |
| „Permission denied“ beim Bind-Mount | `chown -R 1000:1000 ./data` (Container-UID) |
| Nutzer-CLI hängt bei Passwort-Abfrage | `docker exec` ohne `-it` → interaktive Abfrage geht nicht; stattdessen `JP_PASSWORD=...` nutzen |
| Healthcheck schlägt nach Start fehl | `start_period` erhöhen; `/healthz` manuell curlen |
| `docker pull` wird mit „denied“ beantwortet | Paket-Sichtbarkeit prüfen (Abschnitt 5e) oder `docker login ghcr.io` |
| Passwort vergessen | Notfall: im Volume `data/users.json` umbenennen (`data/users.json.bak`), Nutzer neu anlegen; Fahrten liegen getrennt in `rides/`. Alternativ Admin setzt per `npm run user -- passwd <name>` (benötigt altes Passwort – sonst Notfallweg). |

---

## Kurz-Checkliste für den Livegang

1. Variante A oder B gestartet → `healthy`
2. Nutzer angelegt (Abschnitt 2)
3. DNS + Reverse-Proxy mit TLS (Abschnitt 4) → `https://fahrten.example.com`
4. `TRUST_PROXY=1` gesetzt, App neu gestartet
5. Login getestet, Einstellungen → Kontakt-Info gesetzt
6. Image auf eine feste Version gepinnt (Abschnitt 5) + Backup eingerichtet (Abschnitt 7)
