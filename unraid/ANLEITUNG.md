# Discoverify auf Unraid installieren

Du brauchst: Unraid, Spotify Premium (Spotify verlangt das für eigene Apps), eine Domain mit HTTPS über einen Reverse Proxy (z. B. Nginx Proxy Manager). Die Domain muss nur in deinem LAN oder über WireGuard erreichbar sein.

## 1. Einmalig auf GitHub (2 Minuten)

1. Nach dem Merge startet auf https://github.com/Phlipde/discoverify/actions automatisch der Workflow **„Docker image“**. Er baut das Image und legt es unter `ghcr.io/phlipde/discoverify` ab. (Falls dort ein Hinweis zum Aktivieren der Workflows steht: bestätigen und den Workflow per **Run workflow** starten.)
2. Wenn er fertig ist: Profil → **Packages** → `discoverify` → **Package settings** → **Change visibility** → **Public**. Sonst müsste sich Unraid erst bei GitHub anmelden.

## 2. Spotify-App anlegen

1. https://developer.spotify.com/dashboard → **Create app**.
2. Name egal, **Web API** anhaken.
3. **Redirect URI:** `https://deine-domain/redirect` (genau so, mit `/redirect`).
4. Speichern, dann unter **Settings** die **Client ID** und das **Client Secret** kopieren.
5. Unter **User Management** deine eigene Spotify-E-Mail eintragen (Apps im Development Mode funktionieren nur für eingetragene Nutzer).

## 3. Container in Unraid anlegen

1. Unraid → **Terminal** (oben rechts) und einfügen:

   ```
   wget -O /boot/config/plugins/dockerMan/templates-user/my-discoverify.xml https://raw.githubusercontent.com/Phlipde/discoverify/master/unraid/discoverify.xml
   ```

2. **Docker** → **Add Container** → bei **Template** `discoverify` auswählen.
3. Ausfüllen:
   - **Spotify Client ID** und **Spotify Client Secret** aus Schritt 2.
   - **Public URL**: deine HTTPS-Adresse, z. B. `https://discoverify.example.com` (ohne `/` am Ende). Wer die App über die LAN-IP öffnet, wird automatisch dorthin weitergeleitet, denn Spotify akzeptiert `http://192.168…` nicht als Redirect-URI.
   - **Admin Spotify user**: dein Spotify-Benutzername (steht unter spotify.com → Konto → „Benutzername“). Dieses Konto bekommt Admin-Rechte.
   - **Allowed Spotify users** (optional): leer lassen, wenn sich jeder anmelden darf (z. B. weil Cloudflare Access davor sitzt). Sonst kommagetrennte Benutzernamen. Achtung: Spotify lässt im Dev-Modus ohnehin nur Konten in die App, die du im Spotify-Dashboard unter **User Management** einträgst (max. 5).
   - **ntfy URL** (optional): z. B. `https://ntfy.sh/ein-geheimes-thema`. Dann bekommst du eine Push-Nachricht, wenn ein Update fehlschlägt oder der Spotify-Login abläuft. Telegram und Webhook stehen unter „Show more settings“.
   - **Wochenmail (optional):** `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` und `MAIL_FROM` stehen unter „Show more settings“. Ohne `SMTP_HOST` bleibt die Funktion aus. Danach unter „Filter & Playlist“ → „Weekly mail“ die Adresse eintragen und mit „Send test mail now“ ausprobieren. Die 👍/👎-Links in der Mail zeigen auf `PUBLIC_URL/api/discover-daily/mail/rate`. Weil die Seite hinter Cloudflare Access liegt, kommst du beim Antippen erst durch den Access-Login. Wenn die Links direkt funktionieren sollen, lege in Cloudflare Access eine Bypass-Regel nur für den Pfad `/api/discover-daily/mail/rate` an: Ohne gültigen, signierten Link (30 Tage gültig) passiert dort nichts, und ein bloßes Öffnen bewertet noch nichts, erst der Bestätigungs-Button.
   - **Last.fm API key** (optional): Last.fm verlangt für neue API-Keys inzwischen ein kostenpflichtiges Pro-Abo. Wird genutzt, wenn die Hauptquelle zu wenig Songs liefert.
   - **ListenBrainz** (optional, kostenlose Alternative zu Last.fm): kein Container-Setting nötig. In der App unter **Filters & Playlist → ListenBrainz** deinen ListenBrainz-Benutzernamen und optional das User-Token (steht unter listenbrainz.org/settings) eintragen und mit **Verbindung testen** prüfen. Dann liefert ListenBrainz ähnliche Songs, wenn die Hauptquelle zu wenig findet, und auf Wunsch werden deine meistgehörten Songs als Seeds genutzt. Das Token wird verschlüsselt gespeichert und nie wieder angezeigt. Jeder Nutzer hat seine eigenen Angaben.
4. **Apply**. Die Datenbank landet in `/mnt/user/appdata/discoverify`.

## 4. Reverse Proxy

Im Nginx Proxy Manager (oder SWAG): neuer Proxy Host für `deine-domain` → `http://<Unraid-IP>:8081`, SSL-Zertifikat per DNS-Challenge. Fertig.

## 5. Loslegen

`https://deine-domain` öffnen → mit Spotify anmelden → Playlist einrichten. Schon beim Einrichten wählst du, in welche Playlist die Songs kommen. Unter **Filters & Playlist** kannst du später die Playlist wechseln, Filter setzen, weitere Playlists anlegen (z. B. „Daily Chill“), das Lernen aus deinen Plays und Likes ein- oder ausschalten und das Archiv („Discover Daily Archiv“, täglich, wöchentlich oder aus) einstellen. Songs wiederholen sich standardmäßig nicht. Die Playlist wird jeden Tag um 06:00 aktualisiert (im Template unter „Show more settings“ änderbar).

## Updates

Neue Version auf `master` → GitHub baut automatisch ein neues Image. In Unraid unter **Docker** auf **Check for updates** und dann **apply update** klicken.

## Wenn etwas nicht geht

- Logs: Docker → discoverify-Icon → **Logs**.
- „redirect_uri: Not matching configuration“ / „INVALID_CLIENT: Invalid redirect URI“: Die Redirect URI bei Spotify muss exakt `https://deine-domain/redirect` sein, und **Public URL** im Container muss `https://deine-domain` sein. Nicht über die LAN-IP anmelden.
- Cloudflare „502 Bad Gateway“: Cloudflare erreicht den Container nicht.
  - **Cloudflare Tunnel:** Im Zero-Trust-Dashboard → Networks → Tunnels → Public Hostname muss der Service `http://<Unraid-IP>:8081` sein. Also `http`, nicht `https`, und nicht `localhost`, denn `localhost` ist im cloudflared-Container der Container selbst.
  - **Nginx Proxy Manager hinter Cloudflare:** Im Proxy Host muss Scheme `http`, Forward Hostname `<Unraid-IP>`, Port `8081` stehen. Cloudflare SSL/TLS-Modus auf „Full“.
  - Test im Unraid-Terminal: `curl -I http://<Unraid-IP>:8081/` muss `200` liefern.
- Leere Playlist: In den Logs nach `candidates_loaded` suchen. Steht dort `total: 0`, einen Last.fm-Key eintragen.
