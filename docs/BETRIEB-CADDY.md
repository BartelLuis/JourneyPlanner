# Betriebsanleitung – JourneyPlanner mit fertigen Image + Caddy (HTTPS)

Das Rundum-sorglos-Setup: **JourneyPlanner aus GHCR** hinter einem **Caddy-Reverse-Proxy**,
der automatisch TLS-Zertifikate von Let's Encrypt besorgt und erneuert. Kein Clone, kein
Build, keine Zertifikats-Manuale. Vom leeren Server zur HTTPS-App in ~5 Minuten.

| Baustein | Beschreibung |
|---|---|
| `journeyplanner` | App aus `ghcr.io/bartelluis/journeyplanner` (wahlweise `latest` oder Version wie `:0.2.0`) |
| `caddy` | Reverse-Proxy + TLS-Terminierung, automatische Zertifikate (Let's Encrypt/ACME) |
| `journeyplanner-data` | Volume: Nutzer, Fahrten (`/data`) |
| `caddy-data` | Volume: TLS-Zertifikate & ACME-Konto (NICHT löschen!) |
| `caddy-config` | Volume: Caddy-Konfigurations-Cache |

Die App veröffentlicht **keinen eigenen Port** auf dem Host – sie ist ausschließlich
über Caddy (= über `https://deine-domain`) erreichbar.

---

## Voraussetzungen

1. Server (Linux VPS o. ä.) mit **Docker** inkl. Compose-Plugin
   (`docker compose version` muss antworten)
2. Eine **Domain**, deren DNS-A-Eintrag (ggf. + AAAA) auf die Server-IP zeigt
3. **Ports 80 und 443** von außen erreichbar (Cloud-Firewall entsprechend offen)

## 1. Dateien herunterladen

```bash
mkdir journeyplanner && cd journeyplanner

curl -o compose.yml https://raw.githubusercontent.com/BartelLuis/JourneyPlanner/main/deploy/compose.caddy.yml
curl -o Caddyfile   https://raw.githubusercontent.com/BartelLuis/JourneyPlanner/main/deploy/Caddyfile
```

## 2. Domain eintragen

In der `Caddyfile` die Zeile `fahrten.example.com {` auf die eigene Domain ändern –
entweder im Editor oder direkt:

```bash
sed -i 's/fahrten\.example\.com/fahrten.meine-domain\.de/' Caddyfile
```

## 3. Stack starten

```bash
docker compose up -d
docker compose ps      # caddy + journeyplanner sollten laufen, App „healthy"
```

Caddy holt beim ersten Aufruf automatisch ein Let's-Encrypt-Zertifikat – das dauert
ein paar Sekunden. Es gilt: HTTP wird von Caddy automatisch auf HTTPS umgeleitet.

## 4. Ersten Nutzer anlegen & anmelden

```bash
docker exec -it journeyplanner npm run user -- add luis
# Passwort zweimal eingeben (Eingabe ist versteckt)
```

Für Skripte/Initialisierung:

```bash
docker compose exec -e JP_PASSWORD='sicheres-passwort' journeyplanner npm run user -- add luis
```

## 5. Funktion prüfen

```bash
# Im Container (ohne TLS):
docker compose exec journeyplanner node -e "fetch('http://127.0.0.1:8787/healthz').then(r=>r.json()).then(console.log)"
# -> { ok: true }

# Öffentlich über TLS (vom Server oder lokal):
curl -s https://fahrten.meine-domain.de/healthz
# -> { ok: true }
```

Dann `https://fahrten.meine-domain.de/` öffnen: Login-Seite kommt, Anmeldung mit dem
neuen Nutzer, fertig. **Unter „Einstellungen“ einmal die Kontakt-/Impressumsangabe
setzen** (Transitous-Nutzungsrichtlinie für Browser-Apps).

---

## Betrieb

### Logs

```bash
docker logs -f journeyplanner         # App: Requests, Logins, Fehler
docker logs -f journeyplanner-caddy   # Caddy: TLS/ACME, Zugriffe (Access-Log aus)
```

### Aktuelle Version feststellen

```bash
docker inspect --format '{{ index .Config.Labels "org.opencontainers.image.version" }}' journeyplanner
```

### Update

```bash
docker compose pull          # neuere Images laden (App; Caddy bleibt selten aktuell)
docker compose up -d         # Container austauschen – Daten/Volume bleiben
docker image prune -f
```

Für Produktion: vorher in `compose.yml` auf eine feste Version pinnen
(z. B. `image: ghcr.io/bartelluis/journeyplanner:0.2.0`), Updates bewusst einspielen
(verfügbare Tags: GitHub-Releases/Tags bzw. GHCR-Paketseite).

### Rollback

```bash
docker compose down
# Image-Version in compose.yml zurücksetzen (z. B. :0.1.0)
docker compose up -d
```

### Backup (beide Volumes!)

```bash
# Anwendungsdaten (Nutzer + Fahrten)
docker run --rm -v journeyplanner_journeyplanner-data:/data -v "$PWD":/backup alpine \
  tar czf /backup/journeyplanner-data-$(date +%F).tar.gz -C /data .

# Zertifikate (optional, spart ACME-Challenges beim Wiederherstellen)
docker run --rm -v journeyplanner_caddy-data:/data -v "$PWD":/backup alpine \
  tar czf /backup/caddy-data-$(date +%F).tar.gz -C /data .
```

Hinweis: Der Volume-Name besteht aus Ordnername + Volumename (`Compose-Projekt-Prefix`).
Mit `docker volume ls` prüfen. Nach Restore: `docker compose restart`.

---

## Testen ohne echte Domain / ohne Rate-Limit-Risiko

Für neue Domains kann man Let's-Encrypt-Staging nutzen (unbeschränkte Zertifikats-Anfragen,
Browser zeigen aber eine Warnung): die globale Options Zeilen am Anfang der `Caddyfile`
einkommentieren, `docker compose restart caddy`. Für den Ernstfall wieder auskommentieren.

Lokaler Aufruf ohne Domain: `docker compose exec journeyplanner curl`-Ersatz wie in
Abschnitt 5 (healthz über den Container).

---

## Troubleshooting

| Problem | Lösung |
|---|---|
| `docker compose up -d` ok, aber https lädt nicht | Ports 80/443 in der Cloud-Firewall öffnen; DNS mit `dig fahrten.meine-domain.de` prüfen |
| Zertifikat bleibt aus / Zertifikatsfehler | `docker logs journeyplanner-caddy` – ACME-Fehler stehen dort mit Grund (HTTP-Challenge blockiert, DNS falsch, Rate-Limit). Bei Rate-Limit: Staging-Mode (siehe oben) |
| Anmeldung leitet immer wieder zur Login-Seite | Prüfen, ob compose.yml `TRUST_PROXY=1` gesetzt hat (Secure-Cookie wird sonst nicht erkannt) |
| Seite da, aber Züge laden nicht | Transitous-API von außen erreichbar? `docker compose exec journeyplanner node -e "fetch('https://api.transitous.org/api/v1/health').then(r=>console.log(r.status))"` |
| App `unhealthy` | `docker logs journeyplanner`; Volume prüfen; nach Umbau: `docker compose ps` |
| Port 80/443 schon belegt (anderer Webserver) | Statt `ports`-Mapping Caddy an den bestehenden Webserver anbinden bzw. Ports anpassen; Alternativ: Betrieb nach docs/BETRIEB.md hinter bestehendem nginx |
| Nach `docker compose down` Zertifikate weg? | Nein – sie liegen im Volume `caddy-data`. Niemals `docker volume rm` auf `caddy-data` ausführen |

---

## Kurz-Checkliste

1. DNS zeigt auf den Server, Ports 80/443 offen
2. `compose.yml` + `Caddyfile` heruntergeladen, Domain eingetragen
3. `docker compose up -d` → beide Container laufen, App `healthy`
4. Nutzer angelegt, HTTPS-Login funktioniert
5. Kontakt-Info in den Einstellungen gesetzt
6. Versionspinner gesetzt + Backup der beiden Volumes eingerichtet
