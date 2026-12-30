# JourneyPlanner – Zugfahrten-Tracker für Deutschland

Web-App zum **Tracken von Zugfahrten** in Deutschland mit Schwerpunkt **Norddeutschland**
(Schleswig-Holstein, Hamburg, Bremen, Niedersachsen, Mecklenburg-Vorpommern).

Alle Fahrplandaten und Echtzeit-Informationen kommen aus einer **kostenlosen API ohne API-Key**:
dem [Transitous](https://transitous.org)-Projekt (MOTIS-2-API), basierend auf offenen GTFS-/GTFS-RT-Daten.
Karten- und Stationsdaten stammen aus [OpenStreetMap](https://www.openstreetmap.org/copyright).

Die App besteht aus einem SPA-Frontend **und einem produktionsreifen Node-Server**
(`server/`, keine externen Abhängigkeiten) mit **Login**, **serverseitiger Fahrten-Speicherung pro
Nutzer** und gehärteten HTTP-Defaults – bereit für den Betrieb im Internet (hinter HTTPS-Reverse-Proxy).

## Features

- **Login & Nutzerverwaltung** (scrypt-Passwort-Hashes, HttpOnly-Session-Cookies, Rate-Limiting, CLI für Users)
- **Bahnhofssuche** – Norddeutschland aus mitgeliefertem Katalog (1.250+ Stationen), ganz Deutschland live
- **Abfahrts-/Ankunftstafeln** mit Echtzeit-Verspätungen, Gleisen und Ausfällen – inkl.
  Zeitsprung („Tafel ab …") und Blättern in frühere/spätere Fahrten
- **Zuglauf-Ansicht** – Einstieg/Ausstieg wählen und **Fahrt merken** (Distanz, Verspätung, Notiz)
- **Reiseplaner** (A nach B) – jede Verbindung direkt trackbar
- **Live-Karte** (Leaflet): fahrende Züge im Ausschnitt, interpolierte Positionen, Farbcodes
- **Fahrten-Verwaltung** – serverseitig pro Nutzer gespeichert, Export/Import (JSON), manuelle Nachträge
- **Statistiken** – **km pro Monat & Jahr**, Fahrten pro Monat, Pünktlichkeit, Ø Verspätung, Top-Linien/-Bahnhöfe

## Schnellstart (Lokal)

```bash
npm install
npm run build              # Build nach dist/
npm run user -- add <name> # ersten Nutzer anlegen (interaktiv, versteckte Eingabe)
npm start                  # http://127.0.0.1:8787
```

Umgebungsvariablen (optional, siehe `.env.example` – mit `node --env-file=.env server/index.mjs` laden):
`PORT`, `HOST`, `DATA_DIR`, `DIST_DIR`, `SESSION_TTL_HOURS`, `TRUST_PROXY`, `COOKIE_SECURE`.

### Entwicklung

```bash
npm run dev        # startet Server (8787) + Vite (5173) parallel; /api,/login,/logout sind proxied
npm run dev:client # nur Frontend (ohne Server/Backend-API)
```

### Qualitätssicherung

```bash
npm test         # 84 Tests: Server (HTTP/Auth/Validierung), Statistik, Geo, Encoding-Umlaut-Hygiene
npm run lint     # ESLint (src, tests, server, scripts)
npm run typecheck
```

## Docker (empfohlen für den WWW-Betrieb)

**Nur mit dem fertigen Image betreiben (kein Clone/Build):**

```bash
mkdir journeyplanner && cd journeyplanner
curl -O https://raw.githubusercontent.com/BartelLuis/JourneyPlanner/main/compose.image.yml
docker compose -f compose.image.yml up -d
docker compose -f compose.image.yml exec journeyplanner npm run user -- add <name>
```

**Selbst bauen & starten:**

```bash
docker compose up -d --build                                   # baut & startet
docker compose ps                                              # sollte „healthy“ zeigen
docker compose exec journeyplanner npm run user -- add <name>  # ersten Nutzer anlegen
curl http://127.0.0.1:8787/healthz                             # -> {"ok":true}
```

- Vorlagen: [`docker-compose.yml`](docker-compose.yml) (Build) bzw. [`compose.image.yml`](compose.image.yml) (reine Image-Instanz), jeweils mit Healthcheck, Volume (`/data`) und Caddy-TLS-Beispiel
- **HTTPS-Komplett-Set** (fertiges Image + Caddy-Reverse-Proxy, ohne Clone/Build): [`deploy/compose.caddy.yml`](deploy/compose.caddy.yml) + [`deploy/Caddyfile`](deploy/Caddyfile), Anleitung [`docs/BETRIEB-CADDY.md`](docs/BETRIEB-CADDY.md)
- **Vollständige Betriebsanleitung** (Ersteinrichtung, Image-Updates & Rollback mit Versionstags, HTTPS via Caddy/nginx, Backup/Restore, Container-Härtung, Troubleshooting): [`docs/BETRIEB.md`](docs/BETRIEB.md)
- Fertige Images: `ghcr.io/bartelluis/journeyplanner` (`latest` = `main`, Versionspinner wie `:0.2.0` aus Release-Tags; `linux/amd64` & `linux/arm64`)
- Image-Eigenschaften: 2-Stage-Build auf `node:22-alpine` (Build nativ via `$BUILDPLATFORM`), Lauf als Non-Root (UID 1000), `/healthz`-Healthcheck, Persistenz nur in `/data`

## Deployment ohne Docker (HTTPS & systemd)

1. **Build**: `npm run build`
2. **Nutzer anlegen**: `npm run user -- add <name>` (oder skriptgesteuert: `JP_PASSWORD='...' npm run user -- add <name>`)
3. **Starten**: `npm start` (Empfehlung: Host `127.0.0.1` belassen und einen Reverse-Proxy vorschalten)
4. **HTTPS ist Pflicht** für den Cookie-Schutz (`Secure`-Flag). Beispiel **Caddy**:

   ```
   fahrten.example.com {
     reverse_proxy 127.0.0.1:8787
   }
   ```

   Beispiel **nginx** (TLS z. B. via certbot):

   ```nginx
   server {
     listen 443 ssl http2;
     server_name fahrten.example.com;
     location / {
       proxy_pass http://127.0.0.1:8787;
       proxy_set_header Host $host;
       proxy_set_header X-Forwarded-For $remote_addr;   # nur wenn TRUST_PROXY=1
       proxy_set_header X-Forwarded-Proto $scheme;      # nur wenn TRUST_PROXY=1
     }
   }
   ```

5. Hinter Proxy: env `TRUST_PROXY=1` setzen (damit Rate-Limit die echte Client-IP sieht und das
   Cookie `Secure` gesetzt wird; `COOKIE_SECURE=true` erzwingt es alternativ).
6. **systemd-Unit** (optional):

   ```ini
   [Service]
   WorkingDirectory=/srv/journeyplanner
   ExecStart=/usr/bin/node server/index.mjs
   Environment=TRUST_PROXY=1
   Restart=always
   [Install]
   WantedBy=multi-user.target
   ```

**Backup**: nur `data/` sichern (`users.json`, `rides/<name>.json`). Sitzungen liegen im RAM
(Neustart meldet alle ab – kein Zustandsverlust bei den Daten).

## Härtung (eingebaut)

- **Auth**: scrypt-Hashes (16-Byte-Salt, timing-safe Vergleich), opake 256-Bit-Session-Tokens
  (serverseitig nur als SHA-256-Hash abgelegt), gleitende TTL, HttpOnly/`SameSite=Lax`-Cookie,
  `Secure` bei HTTPS
- **Brute-Force-Schutz**: Login-Rate-Limit (10 Versuche / 15 Min) pro IP **und** pro Nutzername,
  generische Fehlermeldungen (keine Nutzer-Enumeration), Pseudoverify bei unbekannten Nutzern
- **HTTP-Header**: CSP (`default-src 'self'`, kein Inline-JS), `X-Frame-Options: DENY`,
  `nosniff`, `Referrer-Policy`, `Cross-Origin-*-Policy`, `Permissions-Policy`, HSTS bei HTTPS
- **API-Härtung**: JSON-Body-Limits (256 KB bzw. 1 MB beim Listen-Import), Content-Type-Prüfung,
  Origin-Check für alle schreibenden Requests (CSRF), Whitelist-Validierung jedes Ride-Feldes,
  Obergrenzen (5.000 Fahrten), Traversal-sicheres Ausliefern von `dist/`
- **Noise-Arm**: keine externen npm-Abhängigkeiten im Server → minimale Angriffsfläche;
  `npm audit` ist sauber
- Bekannte Abwägungen: `style-src 'unsafe-inline'` (Leaflet/React setzen Inline-Styles) und
  `connect-src https:` (frei konfigurierbarer MOTIS-Endpunkt) – dokumentiert und bewusst.

## Datengenerierung (Nord-Katalog)

Gebündelt in `src/data/` (via `npm run generate:data` neu erzeugbar):
Bundesland-Grenzen via **Overpass/OSM**, alle Schienenverkehrshaltestellen via MOTIS `map/stops`,
gefiltert mit echten Grenzpolygonen und dedupliziert. In der App unter „Bahnhöfe“ per Klick
aktualisierbar (Cache im localStorage).

## Datenquellen & Nutzungshinweise

- **API**: `https://api.transitous.org/api` – [MOTIS 2](https://transitous.org/api/).
  Transitous ist ein freies Community-Projekt. Die [Nutzungsrichtlinie](https://transitous.org/api/)
  verlangt u. a. Open Source, keine kommerzielle Nutzung, sparsame Abfragen (Auto-Refresh abschaltbar)
  und in Browser-Apps eine **Kontaktangabe** – trage deshalb unter „Einstellungen → Kontakt" z. B.
  deine Repo-URL ein.
- **Attribute** (im Footer sichtbar): Transitous/[Datenquellen](https://transitous.org/sources/),
  OpenStreetMap-Mitwirkende, Kartenkacheln: ÖPNVKarte/OSM (kostenlos, ohne API-Key).

## Lizenz

[MIT](LICENSE) · Fahrplandaten © jeweilige GTFS-Anbieter via Transitous · Kartendaten © OpenStreetMap-Mitwirkende
