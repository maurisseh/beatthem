# Beat the M — Dokumentation

Technische Gesamtdokumentation des Projekts: Ausgangslage, Architektur, Datenmodell,
API-Referenz, Betrieb und aktueller Entwicklungsstand.

---

## 🔖 SESSION-ÜBERGABE — das hier zuerst lesen (auch am Anfang eines neuen Chats)

Dieser Block wird am Ende jeder Arbeits-Session aktualisiert. Er ist dafür da,
dass ein neuer Claude-Chat (oder du selbst) in 10 Sekunden weiß, woran gerade
gearbeitet wird — ohne den Rest der Doku lesen zu müssen.

**Zuletzt aktualisiert:** nach **Chat 4: öffentliche Zuschauerseite**; davor **Chat 3: Spy-Master-Chat-Voting**; davor **Charakter-Creator + Bewerbung /mitmachen**; davor **Chat 2 des Twitch-Plans: Quiz – Antworten im Chat** (Plan: `claude/plan-twitch-chat-interaktion.md` im Project);
davor: Chat 1 (Twitch-Chat-Anbindung, Chat-Liga, Chat im Overlay), Spieler-Datenbank + Season-Leaderboard, Sound-Fragen im Quiz

**Funktioniert gerade:**
- ✅ **ÖFFENTLICHE ZUSCHAUERSEITE (neu, Chat 4 des Twitch-Plans):** Adressen (in `serveStatic` per `ALIAS`): **`/`** = neue Startseite `public/start.html`
  (+ `public/site/start.js/.css`: Logo/Titel, Untertitel, **„Nächste Show“ mit Countdown** Tage/Std/Min/Sek nach Server-Uhr, bis 4 h nach Beginn „Die Show läuft gerade!“,
  „Wiederkehrend“-Text, Knöpfe Twitch/Kandidat werden/Leaderboard, **Charakter-Parade** (6 zufällige Figuren, hüpfen, Klick = neue), Top 3 Kandidaten + Top 3 Chat-Liga
  der laufenden Season, „So spielst du im Chat mit“), **`/leaderboard`**, **`/spiele`** (`spiele.html`: Quiz, Spy Master, Beichten + wie der Chat mitspielt; Titelbilder =
  Kachelbilder aus der Regie, falls hochgeladen), **`/mitmachen`**, **`/impressum`**, **`/datenschutz`** (Texte mit Feldern aus den Einstellungen, `public/site/legal.js`;
  Datenschutz beschreibt genau: Server-Logs/Hosting, keine Tracker/Cookies, Schriften lokal, Twitch-Chat + Chat-Liga (Art. 6 1 f), Bewerbungen (Einwilligung), Rechte).
  **Die Regie (frühere Startseite) liegt jetzt unter `/studio`** (`public/studio.html`, früher `index.html`; `/index.html` führt auch dorthin); alle „Regie“-Links in
  Admin, Quiz-Moderator, Spy-Live-Steuerung und Beichten zeigen auf `/studio`. Admin bleibt `/admin.html`.
  **Gemeinsam für öffentliche Seiten:** `public/site/site.js` setzt oben eine Navigation (Start · Leaderboard · Spiele · Mitmachen, Logo aus der Show) und unten die
  Fußzeile (© Jahr, Impressum, Datenschutz, Social-Links) ein und stellt `JackpotSite.get()` bereit; `public/site/site.css` (Bausteine `.pg`, `.pg-card`, `.grad`, `.btn-row`).
  **Keine Google-Fonts mehr auf öffentlichen Seiten** (Start, Leaderboard, Mitmachen, Spiele, Impressum, Datenschutz) – `home.css` lädt Inter Display 600/700/800 lokal,
  sonst Systemschrift. (Overlay/Moderator laden weiter Google-Fonts – nicht öffentlich.)
  **Server-Modul `server-site.js`:** `<DATA_DIR>/site.json` = `{ nextShow (ISO), showTitle, tagline, schedule, links{twitch,tiktok,youtube,instagram,discord}, impressum{name,street,
  city,country,email,phone,extra}, privacyContact }`; `GET /api/site` öffentlich, `POST /api/site {payload}` mit Login. **Admin → neuer Tab „🌐 Website“** (`#site`,
  `public/admin/site.js`): Termin (datetime-local, „Termin entfernen“), Wiederkehrend-Text, Showname, Untertitel, Links, Impressum-Felder mit Status „✓ vollständig“.
  **Deploy (Render, vom Nutzer zu erledigen):** Web-Service auf Starter-Instanz, Disk 1 GB unter `/var/data`, Env `DATA_DIR=/var/data`, `MOD_PASSWORD`, Region Frankfurt;
  Domain `jackpot-maurisseh.com` in Render unter „Custom Domains“ eintragen und beim Domain-Anbieter die angezeigten DNS-Einträge setzen.
- ✅ **SPY MASTER: CHAT-VOTING (neu, Chat 3 des Twitch-Plans):** Server-Modul **`server-chatspy.js`** (in server.js: `require`, `chatspy.init(...)` nach chatquiz,
  `chatspy.onAction(action, state, spyBefore{phase,round})` im `/api/action`-Handler, `chatspy.resetGame()` bei Show laden/neu, Route `/api/chatspy`, SSE-Startereignis `chatspy`).
  **Karten jetzt 1–6 nummeriert** (links 1–3, rechts 4–6) – im Overlay (`spy-overlay.js`: Rückseite + „#4“) und in der Live-Steuerung (`seduction/moderator.js`, auch „Letzter Tipp“).
  Der Chat schreibt **`!1` … `!6`** (auch „! 6“; „!7“, „hallo !2“ zählen nicht) = „diese Karte lügt“; nur die **erste Stimme** pro Twitch-ID; Streamer/gesperrte/Test ignoriert.
  **Fenster:** startet, sobald alle 6 Karten offen sind (Phase `flip` → `play`) + Stream-Verzögerung; endet beim **ersten Buzzer** (`SPY_BUZZ`) bzw. „Runde auflösen“
  bzw. Knopf „Voting schließen“ + Verzögerung. **Ausgewertet erst bei `roundEnd`** (vorher sieht niemand die Verteilung): richtig = gewählte Karte ist eine der beiden Lügen
  → **5 Pkt**, die ersten 3 richtigen zusätzlich **+3/+2/+1**. Alle Runden eines Spy-Spiels = EIN Chat-Liga-Ergebnis „Spy Master · Chat“. Neues Chat-Spiel bei `SPY_RESET`,
  `SPY_START_ROUND` aus der Lobby, Show laden/neu, Knopf. Wird eine Runde neu gestartet, verfallen deren alte Stimmen. Zustand `<DATA_DIR>/twitch/chatspy.json`.
  **Overlay** (`public/games/chat/chatspy-overlay.js/.css`, `ChatSpyOverlay.mount/attach/render`): Mitte unten über der Facecam `#csPanel` „● CHAT-VOTING · Welche Karte lügt?
  !1–!6 · 23 Stimmen“ → „Voting geschlossen“ → „9 von 23 richtig“ + Top 3; nach der Auflösung auf **jeder Karte ein Prozent-Balken** (`.cs-pct`, Lügen rot); beim
  **Endstand** links „💬 Chat-Champions“, rechts „🕵️ Lügen-Detektoren“ (bester Lügen-Detektor, schnellste richtige Stimme, Teilnehmer) – Chat-Box wird dann ausgeblendet.
  **Live-Steuerung Spy Master:** schwebendes Feld „🗳 Chat-Voting“ unten rechts (`public/games/chat/chatspy-moderator.js`; einklappbar): Status, Verteilung je Karte,
  „⏹ Voting schließen“, „🚫 Nicht werten“, an/aus, „Neues Chat-Spiel“. **Admin → Twitch-Chat → Chat-Spiele:** Schalter „Spy Master: Chat-Voting“ (`games.spy.enabled`).
  **API:** `GET /api/chatspy` (Login), `POST /api/chatspy {type: CLOSE|VOID_ROUND {round?, void}|NEW_GAME}`; SSE `chatspy`: `{ on, now, round:{round,phase:'open'|'closed'|'done',
  count, cutAt, delayMs, dist[6], pct[6], lies[], correct, top[]}, game:{rounds, participants, top5, best, fastest, ended} }`. Quiz-Chat ignoriert „!…“ → keine Überschneidung.
- ✅ **CHARAKTER-CREATOR (PIXEL) + BEWERBUNG „ICH WILL TEILNEHMER WERDEN“ (neu, Testversion ohne Twitch-Login; Plan `claude/plan-charakter-creator.md`):**
  **Baukasten** in `public/creator/`: `catalog.js` (UMD – Browser `window.JackpotCatalog` UND Server `require`: Hauttöne 8, Haarfarben 12, Augenfarben 7, Frisuren 12,
  Augen 6, Brauen 5, Münder 6, Extras 6 (Rouge, Sommersprossen, Bart, Schnurrbart, Pflaster, Narbe), Slots `head|top|bottom|shoes|charm`, **Items** mit
  `rarity start|common|rare|epic|legendary`, `source start|shop|reward`, `price` (Platzhalter für den Shop), `sanitize(ch, owned, unlockAll)`, `randomCharacter()`),
  `render.js` (`JackpotRender`: Raster 64×64, Figur 48×64 bei x 8, alles pixelweise in einen Puffer, danach **automatische dunkle Kontur** um die Silhouette;
  Reihenfolge Haare hinten → Körper → Hose → Schuhe → Oberteil → Kette → Gesicht → Brille → Haare vorn → Kopfbedeckung → Katze → Kontur → Aura;
  `draw(canvas, ch)`, `drawCrop(canvas, ch, CROPS.head|body|feet|full)`, `toDataURL(ch, 8)` = PNG 512×512 transparent), `creator-ui.js` (`JackpotCreator.mount(el,
  { character, owned, unlockAll, onChange })` → `get()`, `set()`, `png()`; Tabs Gesicht/Haare/Outfit, Vorschaubild je Option = aktuelle Figur mit dieser Änderung,
  🎲 Zufall, Nummer 001–999), `creator.css` (alles unter `.jc`). **Start-Outfit für alle:** grüne Trainingsjacke mit weißen Streifen + **Spielernummer**, Trainingshose,
  weiße Slipper. **Gesperrt (🔒 „bald im Shop“ / „nur als Gewinn“):** Cap, Beanie, Stirnband, Fedora, Kopfhörer, Jackpot-Krone; T-Shirt, Hoodie, Lederjacke, Anzug,
  Jackpot-Shirt; Jeans, Shorts, Cargo, Rock; Sneaker, Boots, Goldene Sneaker; Sonnenbrille, Brille, Goldkette, Katze, Gewinner-Aura. Admin-Schalter „alle Items
  freischalten (Test)“ (`roster.creator.unlockAll`, öffentlich `GET /api/creator`). Profile haben `character` + `inventory` (gekaufte/gewonnene Item-IDs, Start-Items
  nie drin) – der Server prüft jeden Charakter mit `CATALOG.sanitize` (gesperrte Items fallen auf das Start-Outfit zurück).
  **Öffentliche Seite `/mitmachen`** (`public/mitmachen.html` + `public/mitmachen/mitmachen.js/.css`, Server leitet `/mitmachen` um): Schritt 1 Charakter
  (Entwurf im Browser gemerkt), 2 Bewerbung (Twitch-Name Pflicht, Discord, „Warum?“ 10–600 Zeichen, Zustimmung, unsichtbares Honeypot-Feld), 3 Fertig mit Animation.
  `POST /api/apply` (Größenlimit 700 KB, max. 5 pro IP/Stunde, max. 300 offene, gleiche Person ersetzt ihre offene Bewerbung) → `roster.applications[{ id, ts, twitch,
  twitchLogin, discord, text, character, status:new|accepted|rejected, playerId }]`, Bild in `<DATA_DIR>/roster/applications/<id>.png` (nur mit Login: `/media/app/<id>?t=`).
  **Admin → Spieler & Seasons:** Karte „📝 Bewerbungen“ ganz oben (Bild, Twitch-Link, Discord, Text; **Annehmen** → Profil mit Twitch-Name, Charakter, Avatar-PNG,
  ggf. Twitch-ID aus der Chatter-Liste – gibt es schon ein Profil mit dem Twitch-Namen, wird es aktualisiert; Ablehnen / wieder öffnen / Löschen; „auch erledigte“;
  Link kopieren). Jedes Profil: **„🎨 Charakter“** öffnet den Baukasten im Dialog (Admin darf alle Items), „Als Avatar speichern“ → `PLAYER_CHARACTER {id, character, png}`
  (Avatar + Show-Spieler werden aktualisiert). Export/Import der Datenbank enthält Bewerbungen inkl. Bild. Leaderboard hat den Link „🎮 Kandidat werden“.
  Neue Roster-Aktionen: `PLAYER_CHARACTER`, `CREATOR_SETTINGS {unlockAll}`, `APP_ACCEPT {id}`, `APP_REJECT {id, undo?}`, `APP_DELETE {id}`.
  **Später:** Shop/Punkte-Währung + `inventory` füllen (Items als Gewinn), Twitch-Login statt Namenseingabe (Chat 5), Avatar-Ausschnitt (Brustbild) für kleine Anzeigen.
- ✅ **CHAT-BOX: EIGENE OBS-QUELLE, „GANZ UNTEN“, KASTEN-STIL (neu, kleine Ergänzung zu Chat 1):** **`/chat.html`** = nur der Twitch-Chat als eigene Browserquelle
  (durchsichtig, füllt die Quelle, neueste Nachricht unten), Optionen per Adresse `?style=box|bubbles&size=s|m|l&max=3–30&fade=<s>` (fehlende Werte = Admin-Einstellung);
  im Admin (Tab Twitch-Chat, Karte „Chat als eigene OBS-Quelle“) zusammenklicken + „Adresse kopieren“ (Auswahl nur im Browser gemerkt, `localStorage.jackpotObsChat`).
  `ChatOverlay.mount(el, { standalone:true, style, size, max, fadeSec })`. Im Haupt-Overlay neue Ecken **`blb`/`brb` = ganz unten links/rechts** (24 px vom Rand,
  deckt bei 3–4 Spielern den äußeren Avatar teilweise ab; `bl`/`br` bleiben „über den Avataren“) und neue Einstellung **`overlay.style: 'bubbles'|'box'`**
  (Kasten = ein gemeinsamer Glas-Kasten mit Trennlinien, Klasse `cb-box`). Mini-Bühne im Admin hat jetzt 6 Ecken.
- ✅ **QUIZ: ANTWORTEN IM CHAT (neu, Chat 2 des Twitch-Plans):** Server-Modul **`server-chatquiz.js`** (in server.js: `require`, `chatquiz.init(DATA_DIR, { twitch, roster, getState, broadcast })`
  nach `twitch.init`, `chatquiz.onAction(action, state, winnerBefore)` im `/api/action`-Handler, `chatquiz.resetGame()` bei Show laden/neu, Route `/api/chatquiz`,
  SSE-Startereignis `chatquiz`). **Ablauf:** `OPEN_QUESTION` um T startet eine Runde (nur wenn „Quiz: Antworten im Chat“ an ist und die Frage eine Antwort hat).
  Gezählt wird von **T + Stream-Verzögerung** (`delaySec`, Standard 3 s) bis **+ Fenster** (`games.quiz.windowSec`, Standard 15 s); Aufdecken (`TOGGLE_ANSWER`) oder
  Schließen um C beendet das Fenster bei C + Verzögerung. Pro Twitch-ID zählt nur die **erste** Nachricht im Fenster; ignoriert: `!befehle`, der Streamer (Badge
  broadcaster), gesperrte Chatter, Testnachrichten, Nachrichten vor dem Ankommen der Frage. **Antwortprüfung** tolerant: Groß/Klein, Umlaute (ä = ae = a), ß, Akzente,
  Satzzeichen, Leerzeichen („Spider-Man“ = „spiderman“), führende Artikel (der/die/das/ein/the …), Tippfehler (Damerau-Levenshtein: ≤3 Zeichen 0, ≤5 → 1, ≤10 → 2,
  sonst 3; reine Zahlen exakt), mehrere Lösungen mit `/`, Klammerzusätze optional („Paris (Frankreich)“ → „Paris“). **Punkte:** 1. richtige 10, 2. 7, 3. 5, weitere 3, falsch 0.
  **Wertung:** alle Runden eines Quiz-Spiels = EIN Chat-Liga-Ergebnis „Quiz · Chat“ (`roster.upsertChatResult`, nach jeder Runde aktualisiert, Teilnehmer mit 0 Pkt zählen
  als Spiel). Neues Chat-Spiel: „Alle Bretter zurücksetzen“, `FULL_RESET`/`IMPORT_STATE`, Show laden/neu, Knopf „neues Chat-Spiel“ im Moderator, oder automatisch bei der
  ersten Frage nach einer Gewinner-Animation. Spielstand (`history[{qId,label,void,res[]}]`) in `<DATA_DIR>/twitch/chatquiz.json` (übersteht Neustarts; eine gerade
  laufende Runde nicht). Bereits gewertete Fragen starten beim erneuten Öffnen kein neues Fenster.
  **Overlay** (`public/games/chat/chatquiz-overlay.js/.css`, `ChatQuizOverlay.mount/attach/render`): oben rechts `#cqPanel` „💬 Chat · noch 12 s“ + Balken (letzte 5 s rot)
  + „17 Antworten“ – der Countdown läuft im Overlay ab T (Overlay kommt ja genauso verzögert beim Zuschauer an), danach „⏳ Auswertung …“, dann **Top 3 mit Zeit + Punkten**
  („+ N weitere richtig“). Brett-Name oben rechts wird solange ausgeblendet, Chat-Box „oben rechts“ rutscht nach unten. **Spielende** (Gewinner-Animation): `#cqEnd`
  links unten „💬 Chat-Champions“ (Top 5) + rechts unten „📊 Chat-Rekorde“ (schnellste Antwort, meiste richtige, Teilnehmer) – neben der Facecam.
  **Moderator** (`public/games/chat/chatquiz-moderator.js/.css`, `ChatQuizMod`): Zeile über dem Brett (Chat-Quiz an/aus, Chat verbunden?, Zuschauer/Runden,
  „neues Chat-Spiel“); bei offener Frage Bereich mit Countdown (inkl. „Zuschauer sehen die Frage in x s“), danach **alle Antworten mit Text, Zeit, ✔/✘, Punkten**
  + gewertete Lösungen; Knöpfe „⏹ Fenster jetzt schließen“, „↻ Neu starten“, „🚫 Nicht werten“/„Wieder werten“. **Admin → Twitch-Chat → Karte „Chat-Spiele“:**
  Quiz an/aus, Antwortfenster (5–120 s), Stream-Verzögerung (0–30 s, 0,5er Schritte). Config in `twitch.json`: `delaySec`, `games.quiz { enabled, windowSec }`.
  **API:** `GET /api/chatquiz` (Login, mit Antworttexten), `POST /api/chatquiz {type: RESTART|STOP|VOID_ROUND {qId?, void}|NEW_GAME}`; SSE `chatquiz` (öffentlich, ohne Texte):
  `{ on, now, round:{id,qId,phase:'open'|'done'|'off',openedAt,windowMs,delayMs,cutAt,count,correct,top[],void}, game:{rounds,participants,top5,fastest,mostCorrect,ended} }`.
  **FAIRNESS (wichtig, neu):** Der **öffentliche** State (`/api/state` ohne Login, SSE ohne Token – also Overlay in OBS) enthält **keine Fragen/Antworten ungeöffneter
  Fragen** mehr (`publicJeopardy()` in server.js: nur die offene Frage, deren Antwort erst bei `showAnswer`, `mediaName` nie). `/media/q/<id>` liefert Bild/Sound öffentlich
  nur für die gerade offene Frage, sonst Login (Header oder `?t=<token>`). Moderator-Seiten bekommen alles: `connectLiveState` in client.js schickt den Token mit
  (`/api/state` Header, `/api/events?t=<token>` → `res._mod`), `questionImageUrl()` hängt `&t=<token>` an. `broadcastState()` schickt je Client die passende Fassung.
  **Getestet** (Mini-IRC + Browser): zu frühe Antworten ignoriert, zweite Antwort/Befehle/Streamer ignoriert, Tippfehler/Alternativen, 10/7/5/3, frühes Aufdecken,
  Nicht werten, Chat-Liga-Buchung, Neustart, öffentlicher State ohne Lösungen (403 auf ungeöffnete Medien), Overlay/Moderator/Admin ohne JS-Fehler.
- ✅ **TWITCH-CHAT-ANBINDUNG + CHAT-LIGA + CHAT IM OVERLAY (neu, Chat 1 des Twitch-Plans):**
  **Server-Modul `server-twitch.js`** liest den Chat **anonym** (kein Login, kein API-Key, keine Abhängigkeit): Node-`tls` → `irc.chat.twitch.tv:6697`,
  Nick `justinfan<Zahl>`, `CAP REQ :twitch.tv/tags twitch.tv/commands`, `JOIN #kanal`; „verbunden“ erst nach `ROOMSTATE`. **Auto-Reconnect** mit Backoff
  1 s → 2 s → 4 s … max. 30 s, eigener `PING` alle 2 Min. (keine Antwort in 20 s → neu verbinden), Twitch-`RECONNECT` wird befolgt. Status:
  `off|connecting|joining|connected|waiting|error`. Nachrichten: `{ id, ts, userId, login, name, color, text, me, parts[{t}|{e,n}], badges, mod, sub, vip, broadcaster }`
  (Emotes als Teile, `/me` erkannt). `CLEARMSG`/`CLEARCHAT` (Mod löscht/Timeout/Ban) entfernt die Nachrichten auch im Overlay.
  **Einstellungen in eigener Datei `<DATA_DIR>/twitch/twitch.json`** (nicht im Show-State): `{ channel, enabled, overlay:{ show, corner:'tl'|'tr'|'bl'|'br', max 3–12, fadeSec, size:'s'|'m'|'l' } }`.
  Env `TWITCH_CHANNEL` = Startwert, falls noch kein Kanal gespeichert; `TWITCH_IRC_HOST/PORT/TLS=0` nur zum Testen mit eigenem IRC-Server.
  **Weitergabe:** ins Overlay per SSE auf derselben Leitung `/api/events` als **eigene Ereignisse** `event: twitch` (Einstellungen + Status; beim Verbinden mit
  `recent` = letzte 50 Nachrichten) und `event: chat` (`{op:'add',msg}` / `{op:'del',ids}` / `{op:'clear',userId?}`) → alte Seiten (nur `onmessage`) merken nichts.
  `broadcastEvent(name, data)` in server.js. **Für die Spiele (Chat 2/3): `twitch.subscribe(fn)`** → `fn(msg)` für jede Nachricht eines NICHT gesperrten Chatters
  (Testnachrichten gehen nicht an Spiele). Wichtig: `twitch.init()` steht in server.js direkt vor `server.listen` (braucht `sseClients`).
  **Spieler-Datenbank (`server-roster.js`):** neu `chatters[{ id:<Twitch-User-ID>, login, name, color, firstSeen, lastSeen, msgs, banned, bot }]`,
  Profile haben `twitchId` + `twitchLogin` (eine Twitch-ID gehört höchstens zu einem Profil), Ergebnisse der Chat-Liga: `league:'chat'`, `entries[{ twitchId, name, points, place }]`
  (Kandidaten-Ergebnisse ohne `league`). Jede Chat-Nachricht → `roster.touchChatter()` (Chatter anlegen/aktualisieren, gesammelt gespeichert max. alle 5 s,
  `roster.flush()` bei SIGTERM/SIGINT). Wurde ein Profil vorab nur mit dem **Twitch-Namen** verknüpft, wird die **Twitch-ID beim ersten Chatten automatisch ergänzt**.
  Bekannte Bots (Nightbot, StreamElements, Streamlabs, Moobot, Fossabot …, Liste `KNOWN_BOTS`) werden beim ersten Auftauchen **automatisch gesperrt**.
  Gesperrte: nicht im Overlay, nicht an Spiele, zählen nicht in der Chat-Liga. **Chat-Punkte buchen (für Chat 2/3): `roster.addChatResult({ game, label, entries:[{twitchId, name, points}] })`**
  (Plätze werden berechnet, gesperrte fallen raus, Season = aktuelle). Chat-Liga-Wertung: Punkte, Spiele, Runden-Siege (Platz 1 mit > 0 Pkt), Name/Farbe/Avatar
  kommen vom verknüpften Kandidaten-Profil, sonst vom Chatter. Kandidaten-Wertung ignoriert Chat-Ergebnisse komplett.
  **Overlay:** Modul `public/games/chat/chat-overlay.js/.css` (alles unter `#chatbox`, `ChatOverlay.mount(stage)` + `ChatOverlay.attach(es)` in overlay.js – `connectLiveState`
  gibt die EventSource zurück). Glas-Blasen mit Twitch-Farbe (dunkle Farben werden aufgehellt), Emotes von `static-cdn.jtvnw.net` (offline: Text statt Bild),
  Badges 🎙/🛡/💎, max. 3 Zeilen pro Nachricht, Kopf „● Chat · kanal“. Ecken: oben links (24/24), oben rechts (unter dem Brett-Namen, top 104),
  unten links/rechts (Unterkante y 776 = über den Avataren, wächst nach oben). Breite s/m/l = 340/400/460 px; `avoidCam()` begrenzt die Breite so, dass die Box
  **nie in die Facecam** (Stage.HOST_INNER + 60 px) ragt. Leer = unsichtbar; „Ausblenden nach“ lässt Nachrichten verschwinden; bei Gewinner-Animation ausgeblendet.
  Die Box liegt in den Ecken **über dem Rand des Quizbretts** (das Brett füllt die ganze Breite) – darum gibt es Größe/Anzahl/Ausblenden.
  **Admin → neuer Tab „💬 Twitch-Chat“** (`#twitch`, eigener Bereich `public/admin/twitch.js/.css`, nutzt die `.rs-*`-Optik aus roster.css; admin.js hat jetzt eine
  `PANELS`-Liste für Bereiche ohne iframe): Kanal (auch als Link einfügbar), Status live, „Chat mitlesen“ an/aus, „Neu verbinden“; Chat im Overlay (an/aus,
  Ecke per Mini-Bühne mit Facecam-Platz, Größe, Anzahl, Ausblenden, „Testnachricht“, „Box leeren“); Live-Chat (letzte 30, „sperren“ per Hover);
  Chatter-Liste (Filter alle/mit Punkten/mit Profil/gesperrt, Suche, Nachrichten, zuletzt, Chat-Punkte Season/gesamt, **Profil verknüpfen** per Auswahl, „＋ Profil“,
  „± Pkt.“, sperren/entsperren, löschen = Chatter + alle seine Chat-Punkte weg). **Tab „Spieler & Seasons“:** jedes Profil hat ein Feld **„Twitch-Name“**
  (✓ verbunden / ⏳ wartet auf Chat); Chat-Ergebnisse stehen mit Badge „💬 Chat-Liga“ in „Gewertete Spiele“ (Nicht werten / Löschen wie gehabt).
  **`/leaderboard.html`:** Umschalter **🎤 Kandidaten | 💬 Chat-Liga** (Adresse `#s0` / `#s0/chat`, Kurzform `#chat`), Chat-Liga in Lila, „+N weitere“ bei langen
  Ergebnissen, 🎤 = Zuschauer ist auch Kandidat. Profil zeigt **beides** („🎤 Als Kandidat“ + „💬 Chat-Liga“, Twitch-Link); reine Zuschauer: `#s0/chat/c/<twitchId>`.
  **API:** öffentlich `GET /api/twitch` (Einstellungen, Status, letzte Nachrichten), `GET /api/leaderboard?season=&league=chat`, `GET /api/leaderboard/chatter/<twitchId>`
  (verknüpft → liefert das Kandidaten-Profil); mit Login `POST /api/twitch {type: CONFIG|RECONNECT|TEST|CLEAR, payload}`, `GET /api/roster/chatters`,
  `POST /api/roster` neu: `PLAYER_TWITCH {id, login}` · `CHATTER_LINK {twitchId, rosterId|null}` · `CHATTER_TO_PROFILE {twitchId}` · `CHATTER_BAN {twitchId, banned}` ·
  `CHATTER_DELETE {twitchId}` · `CHAT_POINTS {twitchId, points, note}`. Export/Import der Spieler-Datenbank enthält Chatter + Twitch-Verknüpfungen.
  **Getestet:** mit eigenem Mini-IRC-Server (Klartext + TLS): Verbinden, Tags/Emotes/`/me`, Bot-Sperre, CLEARMSG, Abbruch → automatische Neuverbindung,
  Chat-Liga/Profile/Sperren/Löschen, Overlay in allen 4 Ecken (Facecam frei), Ausblenden, Admin + Leaderboard ohne JS-Fehler. **Nicht getestet:** echter Twitch-Server
  (Testumgebung ohne Internet) → beim ersten Stream im Admin auf „● Verbunden“ achten.
- ✅ **SPIELER-DATENBANK + SEASON-LEADERBOARD (neu):** feste Spielerprofile, die in jede Show geholt werden; Punkte gehen am Spielende
  **automatisch** ins Profil und ins Leaderboard der laufenden Season (Start: „Season 0“). Server-Modul **`server-roster.js`** (server.js braucht nur
  ein paar Zeilen: `require`, `roster.init(DATA_DIR)`, `roster.handleRequest(...)` vor den Medien-Routen, `snapshot`/`afterAction` im `/api/action`-Handler,
  `clearActive()` bei Show laden/neu). **Eigene Datei, nicht im Show-State:** `<DATA_DIR>/roster/roster.json` + Avatare als Dateien in
  `<DATA_DIR>/roster/avatars/<id>.png` → wird nie von „Neue Show“, Show laden oder Backup-Import überschrieben. **Braucht auf Render eine Disk**
  (Starter-Instanz + Disk unter `/var/data`, `DATA_DIR=/var/data`); ohne `DATA_DIR` zeigt der Admin eine Warnung, Export/Import als Sicherung.
  Datenmodell: `seasons[{id:'s0',name,startedAt,endedAt}]`, `currentSeasonId`, `players[{id,name,color,avatarExt,avatarVer,createdAt,archived}]`,
  `results[{id,ts,seasonId,game:'quiz'|'spy'|'manual',label,note?,showName,entries[{rosterId|null,name,points,place}],void}]`, `active{game→resultId}`.
  Show-Spieler bekommen `players[].rosterId`; ihr `avatar` ist dann die URL `/media/roster/<id>?v=<avatarVer>` (Profiländerungen werden in die Show
  übernommen, nicht umgekehrt). **Wertung:** `GAMES` in server-roster.js – je Spiel `ended(state)`, `fresh(state)`, `newGame(action)`, `scores(state)`.
  Quiz = `winnerShown` (Gewinner-Animation, auto oder Knopf), Spy = `phase === 'final'`. Neues Ergebnis nur beim Übergang „läuft → beendet“ und nur,
  wenn mind. ein Profil-Spieler dabei ist; solange das Spiel beendet bleibt, werden Punktkorrekturen ins selbe Ergebnis übernommen („läuft mit“);
  neues Spiel = alle Punkte 0 / „Alle Bretter zurücksetzen“ / `SPY_RESET`. Gäste (ohne Profil) stehen im Ergebnis, zählen aber nicht.
  Gezählt werden die **Rohpunkte** des Spiels (Quiz ~100–1000er, Spy ~1–10er) + Siege (Platz 1, Gleichstand = alle Ersten).
  **Admin → Tab „🏆 Spieler & Seasons“** (`#spieler`, eigener Bereich ohne iframe: `public/admin/roster.js/.css`): Season umbenennen / „Neue Season
  starten“ (alte bleibt abrufbar), Show-Spieler mit Profil verknüpfen oder als Profil anlegen, Profile (Name, Farbe, Avatar-Upload 512 px, Pixel-Art scharf,
  In Show holen/entfernen, Archivieren, Löschen), gewertete Spiele (Nicht werten / Löschen), Bonus/Korrektur-Punkte, Export/Import der Datenbank (JSON mit Avataren).
  **Moderator → Tab „Spieler“:** Auswahl „🏆 Aus Spieler-Datenbank holen …“, Badge „✓ Profil“ / „Gast“, „+ Gast (ohne Profil)“.
  **Öffentliche Seite `/leaderboard.html`** (ohne Login, `public/leaderboard/`): Season-Umschalter, Podest Top 3, Rangliste, letzte Spiele, Klick = Profil
  (Gesamt, je Season Platz/Punkte, Verlauf); Adresse `#s0` / `#s0/p/<id>`; aktualisiert sich live. Link auf der Startseite.
  **API:** öffentlich `GET /api/leaderboard?season=<id>`, `GET /api/leaderboard/player/<id>`, `GET /media/roster/<id>`; mit Login `GET /api/roster`,
  `GET /api/roster/export`, `POST /api/roster {type,payload}` mit `PLAYER_ADD|PLAYER_UPDATE|PLAYER_ARCHIVE|PLAYER_DELETE|ADD_TO_SHOW|REMOVE_FROM_SHOW|
  LINK_SHOW_PLAYER|CREATE_FROM_SHOW|RESULT_VOID|RESULT_DELETE|MANUAL_POINTS|SEASON_NEW|SEASON_RENAME|IMPORT`.
  **Noch nicht:** Avatar-Baukasten der Quiz Arena (Avatare kommen weiter als PNG-Upload), Leaderboard-Einblendung im Overlay, Gewichtung Quiz vs. Spy.
- ✅ **SOUND-FRAGEN IM QUIZ (neu):** Eine Frage hat jetzt **entweder Bild oder Sound** (`mediaType: 'none'|'image'|'audio'`, Datei als dataURL
  in `mediaData`, wird wie Bilder über `GET /media/q/<id>?v=<mediaVer>` mit echtem Audio-Typ ausgeliefert, nie per SSE, aber im Backup).
  **Moderator, Tab „Fragen & Kategorien“:** pro Frage „🔊 Sound“ (mp3/m4a/wav/ogg/aac, max. 2 MB, ab 20 s Rückfrage; wird nicht umgewandelt),
  ▶ Vorhören (nur lokal), ✕ entfernen; je Kategorie **„🔊 Sound-Stapel“** (mehrere Dateien → je eine Frage, Antwort = Dateiname, Fragetext per Abfrage,
  Standard „Was hörst du?“). **Text-Import:** Pool heißt „Bilder/Sounds hinzufügen“, 3. Wert darf ein Sound-Dateiname sein; „Als Text laden“ schreibt
  Sound-Namen mit (`sound-K1F1` als Platzhalter). **Live (Tab „Spielbrett“, offene Frage):** „▶ Im Stream abspielen“ / „↻ Nochmal“ (`SOUND_PLAY {qId}`,
  spielt immer von vorn), „⏹ Stopp“ (`SOUND_STOP`), „🎧 Vorhören“. State `games.jeopardy.sound = { qId, ts, playing }`; Frage öffnen/schließen/werten
  stoppt den Ton (`clearQuestionRound`). **Abspielen nur im Overlay** (`SoundPlayer` in `client.js`): spielt nur neue Starts (`ts`), Starts älter als 4 s
  werden beim Neuladen nicht nachgespielt; Lautsprecher + Equalizer (`soundVisualHtml()`, CSS-Block „SOUND-FRAGEN“ am Ende von `style.css`) animiert nur,
  solange der Ton wirklich läuft. 16:9-Overlay spielt immer, **9:16-Overlay nur mit `?sound=1`** (sonst doppelter Ton). **OBS:** in der Browserquelle
  „Audio über OBS steuern“ anhaken (Hinweis steht in Einstellungen → Links für OBS). Normale Browser blockieren Autoplay – zum Testen OBS nehmen.
  Server: `mediaTypeOf()`/`mediaAllowed()` (max. ~3 MB dataURL), `EDIT_QUESTION_MEDIA` + `IMPORT_BOARD` erkennen Audio an `data:audio/…`,
  Spielende-Prüfung zählt Sound-Fragen mit.
- ✅ **ADMIN-SEITE, TEIL 1 (neu):** `/admin.html` = zentrale Seite, um die Show **vor** dem Stream vorzubereiten
  (Dateien `public/admin.html`, `public/admin/admin.js`, `public/admin/admin.css`; baut auf `home/home.css` auf → gleicher Liquid-Glass-Look,
  Inter Display, Violett/Pink, Farben + Logo kommen aus `settings`). Erreichbar über Startseite (Knopf „⚙ Admin · Show vorbereiten“ unten),
  Quiz-Moderator-Kopf („Admin ↗“, öffnet `#quiz`), Spy-Admin und Beichten-Moderator (Links „⚙ Admin“). Tabs mit Adresse `#show|#quiz|#beichten|#spy`:
  **Show** = Spieler + Einstellungen (Logo, Farben, Hintergrund, Facecam, Glow, Spielende, OBS-Links, **Backup Export/Import**) — gemeinsame Sachen
  nur hier; **Quiz** = Fragen & Kategorien (Bretter, Text-Import, Bilder); **Beichten** = die 50 Texte; **Spy Master** = Spieler + Aussagen + Einstellungen.
  **Keine Editoren neu gebaut:** die bestehenden Seiten werden per `<iframe>` eingebettet und mit `?embed=<bereich>` geladen. `public/admin/embed.js`
  (steht im `<head>` von `moderator.html`, `games/beichten/moderator.html`, `games/seduction/admin.html`) setzt dann `html.embedded[data-embed=…]`,
  lädt `admin/embed.css` (blendet Live-Teile aus: Moderator-Kopf + Tab „Spielbrett“, Beichten-Blätterknöpfe/„Im Viewer zeigen“, Spy-Link zur Live-Steuerung)
  und lässt Links das ganze Fenster wechseln. **Ohne `?embed` (oder außerhalb eines iframes) ändert sich an den Seiten nichts.**
  Show + Quiz teilen sich **einen** eingebetteten Moderator (`embedSection('show'|'quiz')` schaltet um) → Auto-Backup/Wiederherstellung läuft nur
  einmal. Login = `modToken` (Admin schreibt denselben Token auch in `beichten_auth_token`); läuft die Sitzung ab, meldet die eingebettete Seite das per
  `postMessage({type:'jackpot-auth-lost'})` und die Admin-Seite zeigt ihren Login. Gespeichert wird wie bisher automatisch über `/api/action`;
  **Server, State und Backup-Format sind unverändert** (`server.js` wurde in diesem Schritt nicht angefasst). Live-Steuerung bleibt auf den Moderator-Seiten.
  Handy: Tabs wischbar, Spieler-Zeilen brechen um.
  **Teil 2 = nächster Chat:** Tab „Spiele anlegen“ (an/aus, Reihenfolge, Name, Untertitel, Kachelbild → Startseite + Spielauswahl im Overlay holen ihre Kacheln
  aus dieser Liste statt fest 3). Plan: neue Liste im State (z. B. `show.games[{id, type, enabled, title, subtitle, image…}]`), einmalige Übernahme aus
  `home.tiles`, `server-home.js` (`takePendingSwitch`/`SHOW_PICK`) + `home.js` + `lobby-overlay.js` auf die Liste umstellen, Tab in `admin.js` ergänzen
  (eigener Bereich, kein iframe). Die Kachelbilder werden bis dahin weiter auf der Startseite („Bilder bearbeiten“) gepflegt.
- ✅ **SHOW-REGIE: INTRO + SPIELAUSWAHL IM OVERLAY (neu):** neuer Overlay-Modus `activeGame === 'lobby'` in `/overlay.html`
  (Modul `public/games/lobby/lobby-overlay.js/.css`, alles unter `#lobby`, reine CSS-Animationen). State `lobby: { phase, ts, pick, played }`,
  phase `intro` (Logo bzw. Schriftzug „Jackpot“ fliegt groß rein, Lichtring, „Willkommen zur Spielshow“, wandert an den Logo-Platz oben Mitte,
  dann fliegen die 3 Kacheln ein) | `select` (nur Kacheln, nach einem Spiel) | `picked` (gewählte Kachel hebt ab, fliegt in die Mitte, Zoom +
  Lichtblitz; die anderen fallen weg). **Server wechselt nach 2,9 s (`PICK_MS`) automatisch ins Spiel** (quiz→`jeopardy`, spy→`spy`);
  Beichten hat noch keinen Platz im Haupt-Overlay → Kachel bleibt groß stehen. Actions `SHOW_INTRO` (setzt „gespielt“ zurück), `SHOW_LOBBY`,
  `SHOW_PICK {id}`; `SET_ACTIVE_GAME {game:'lobby'}` = `SHOW_LOBBY`. Logik in `server-home.js` (`takePendingSwitch()`, im `/api/action`-Handler
  per `setTimeout` ausgeführt; wird abgebrochen, wenn inzwischen umentschieden wurde). OBS-Neuladen spielt nichts doppelt ab (`skip-anim` über
  `lobby.ts` + `serverNow`). Facecam-Loch bleibt frei, Avatare sind in der Lobby ausgeblendet, „✓ Gespielt“-Badge auf Kacheln.
  **Steuerung:** Startseite `/` = Regiepult (Live-Anzeige „Overlay zeigt“, Knöpfe „Show starten (Intro)“ / „Spielauswahl zeigen“, Kachel-Klick =
  `SHOW_PICK` + öffnet nach 0,9 s die Steuerung, ⚙ = nur Steuerung öffnen, Badges „● Live“/„✓ Gespielt“). Zurück: Quiz-Moderator (Dropdown-Option
  „Spielauswahl“ + Knopf „🎰 Zur Spielauswahl“ + Link „Regie“), Spy-Live-Steuerung (Umschalter-Knopf „🎰 Spielauswahl“), Beichten-Moderator (Links).
  Das 9:16-Overlay kennt die Lobby noch nicht (zeigt weiter das Quiz).
- ✅ **SHOW HEISST JETZT „JACKPOT“ + QUIZBRETT IM APPLE-LOOK:** Titel/Startseite/Moderator-Kopf = „Jackpot“
  (Standard `logoText: 'JACKPOT'`, `meta.name: 'Jackpot'`; das Jackpot-Logo wird wie bisher in den Moderator-Einstellungen als PNG hochgeladen →
  erscheint im Overlay oben Mitte und auf der Startseite). **Schrift Quizbrett:** Inter Display (SF-Pro-ähnlich), **lokal** in `public/fonts/`
  (SemiBold/Bold/ExtraBold als .woff, Latin-Subset, OFL-Lizenz liegt bei), Variable `--font-quiz`; keine erzwungenen Großbuchstaben mehr
  (Kategorien, „Runde 1“, „300 Punkte“, „Gewinner“ in Groß/Klein). Spy Master nutzt weiter `--font-display` (Outfit) und ist unverändert.
  **Design Quizbrett** (neuer Block am Ende von `style.css`, „QUIZBRETT — Jackpot-Look“): Kacheln = dunkles Glas (`--q-base`) mit Farbschimmer,
  Zahl in `<span class="cell-val">` mit Verlauf Weiß→Akzent (Größe bis 58 px), Kategorien = leuchtender Verlauf `--category-rgb`→`--category2-rgb`,
  Frage-Karte mit Verlaufs-Lichtkante, Antwort als weiße Pille. `client.js` berechnet `--category2-rgb`/`--primary2-rgb` per Farbton-Drehung
  (`hueShiftTriplet`). **Neue Standardfarben:** Brett `#6D5BFF` (Violett), Akzent/Glow `#FF4D8D` (Pink). Migration: Spielstände/Backups mit den
  alten Standardfarben (#0b1f6b / #f5c518) werden einmalig umgestellt, eigene Farben bleiben; Marker `settings.paletteV = 2`. Server liefert `.woff`.
- ✅ **STARTSEITE / SPIELAUSWAHL:** `/` bzw. `/index.html` (vorher führte `/` zum Moderator) mit `public/home/home.css` + `home.js`,
  Server-Teil als eigenes Modul `server-home.js` (in server.js: `require`, `defaultState().home`, `home.ensureHome(merged)` am Ende von
  `deepMergeDefaults`, `home.applyHomeAction()` ganz oben in `applyAction`, `key === 'home'` im `slimReplacer`, Route `GET /media/home/<id>?v=<imageVer>`).
  3 Hochkant-Kacheln (2:3, Liquid Glass, Maus-Neigung + Glanzpunkt): Quiz → `/moderator.html`, Beichten → `/games/beichten/moderator.html`,
  Spy Master → `/games/seduction/moderator.html`. „Bilder bearbeiten“: Upload (auch Drag & Drop, im Browser auf max. 900×1350 verkleinert, JPEG;
  PNG mit Transparenz bleibt PNG), Entfernen, Ausschnitt (`focusY`), eigener Titel (leer = Standard; Spy nimmt sonst den Spy-Admin-Titel,
  wenn ≠ „SPY MASTER“). Login = derselbe `modToken` wie Moderator/Spy. State `home.tiles[{id,title,image,imageVer,focusY}]`
  (`id`: quiz|beichten|spy); Bilder nie per SSE, aber im Backup (`?full=1`) enthalten. Actions `HOME_SET_TILE_IMAGE {id,image}` (`image:''` = entfernen),
  `HOME_SET_TILE {id,title?,focusY?}`. Handy: Kacheln untereinander (3:4). Ohne Bild: Farbwelt + Icon je Spiel.
- ✅ **LIQUID-GLASS-DESIGN:** `public/style.css` komplett neu (Milchglas-Verläufe, Lichtkanten, große Rundungen, Schrift Outfit/Inter/JetBrains Mono,
  Variable `--font-display`). Farben kommen jetzt auch als RGB-Tripel (`--primary-rgb/--secondary-rgb/--category-rgb`, gesetzt in `applyThemeColors`),
  damit halbtransparente Flächen ohne `color-mix()` funktionieren (ältere OBS-Browser). Transparenter OBS-Hintergrund → Glas wird mit Verläufen/Schatten
  „gefälscht“, `backdrop-filter` wirkt nur über Hintergrundbildern. Cam-Platz (Facecam-Fenster) bleibt immer unverändert und transparent.
  Quizbrett 16:9 + 9:16: Fragetext passt sich automatisch an (`fitText()` in client.js; mobil weiterhin Stufen), **Timer ist jetzt ein Ring**
  (`paintTimer()`, CSS-Var `--p`). Spy Master: neues Agenten-Glas-Layout, Karten 230×372, große Schrift mit `fitText` (20–48 px), Neon Orange vs. Türkis
  (`spy-overlay.css`, RGB-Variablen `--c1-rgb/--c2-rgb/--pc-rgb`). Moderator/Admin-Seiten erben das neue Stylesheet.
  **Nächste Roadmap-Punkte (je ein eigener Chat):** ~~allgemeine Admin-Seite mit Tabs je Spiel~~ (Teil 1 erledigt)
  + Tab „Spiele anlegen“ (Teil 2), ~~Sound-Fragen im Quiz~~ (erledigt), Beichten in den Overlay-Umschalter, 9:16-Variante von Spy Master.
- ✅ **Automatisches Umschalten des Overlays:** `/overlay.html` zeigt je nach `state.activeGame` das Quizbrett (`jeopardy`)
  oder Spy Master (`spy`). Umschalter: Dropdown „Overlay zeigt“ im Haupt-Moderator-Kopf und Schalter in der Spy-Live-Steuerung;
  `SPY_START_ROUND` stellt automatisch auf Spy Master. Im OBS reicht also EINE Browser-Quelle (`/overlay.html`).
  Spy-Overlay ist ein Modul (`games/seduction/spy-overlay.js/.css`, alles unter `#spy` gekapselt); `/games/seduction/overlay.html`
  zeigt weiterhin nur Spy Master. **Admin neu:** Schritte 1 Spieler / 2 Aussagen (Runden-Tabs, je Spieler Wahrheit 1, Wahrheit 2, Lüge,
  Auto-Speichern); die Karten-Position der Lüge wird zufällig gewählt (`SPY_SET_ENTRY`, `SPY_SHUFFLE`). Beichten ist noch nicht im Umschalter.
- ✅ **SPY MASTER** (Social-Seduction-Game, „2 Wahrheiten + 1 Lüge“, Best of 3), Modul in `public/games/seduction/`
  (Ordnername bleibt, Spielname ist im Admin änderbar): **Admin** `/games/seduction/admin.html` (Spieler, Agenten-Charakter,
  Nummer, pro Spieler 3 Runden × 3 Karten, eine als Lüge markieren), **Live-Steuerung** `/games/seduction/moderator.html`,
  **Overlay** `/games/seduction/overlay.html` (1920×1080, Agenten-Look, Orange = links, Teal = rechts, Logo + Facecam wie Hauptspiel).
  Ablauf: Karten erscheinen verdeckt („Wahrheit 1/2/3“, Hochformat 5:7, Flip-Animation) → Moderator deckt alle 6 auf →
  Spiel läuft (Spieler 1 fragt zuerst, Starter wechselt je Runde; „Frage gestellt“ = nächster Spieler) → Buzzer (zwei rote Punkte,
  Spiel pausiert, Sound) → Moderator klickt die genannte Karte des Gegners → Stempel WAHR/LÜGE + Punkte. Punkte pro richtigem Tipp =
  Höchstpunkte (10) − eigene bereits gestellte Fragen; Standard 5 Fragen/Spieler/Runde. Falscher Tipp: Karte zeigt „WAHR“, optional
  Minuspunkte; sind 2 Wahrheiten entlarvt, wird die Lüge automatisch aufgelöst. Sind beide Lügen gefunden → Runde endet, „Runde auflösen“
  deckt alles auf. Nach Runde 3: Endstand mit Sieger. **Geheimnisschutz:** die Lösung (Lüge-Flags, nicht aufgedeckte Texte) steht nie im
  öffentlichen State; Moderator/Admin holen sie über `GET /api/spy` (Login). `GET /api/state?full=1` braucht jetzt ebenfalls Login.
  State `games.seduction` (version 2): `leftId, rightId, numbers, facts{playerId:[3 Runden][3 Karten{text,lie}]}, settings, phase
  (lobby|flip|play|roundEnd|final), round, flipped, verdict, starter, turn, asked, found, scores, buzz, last`.
  Actions: `SPY_SET_TITLE, SPY_SET_PLAYERS, SPY_SET_NUMBER, SPY_SET_CARD, SPY_SET_LIE, SPY_SET_SETTINGS, SPY_START_ROUND, SPY_FLIP,
  SPY_NEXT_TURN, SPY_SET_TURN, SPY_ADJUST_ASKED, SPY_BUZZ, SPY_CANCEL_BUZZ, SPY_GUESS, SPY_END_ROUND, SPY_NEXT_ROUND,
  SPY_ADJUST_SCORE, SPY_RESET`. Noch offen: 9:16-Variante, Zuschauer-Abstimmung.
- ✅ **Persistenz gegen Render-Neustarts:** Der Moderator-Browser legt automatisch (8 s nach jeder
  Änderung) ein Voll-Backup in IndexedDB ab. Startet der Server leer (`meta.fresh = true`), spielt der
  Browser es beim nächsten Öffnen der Moderator-Seite selbst zurück (grünes Banner). Logins sind
  HMAC-signierte Tokens (30 Tage) und überleben Neustarts. `DATA_DIR` (Env) erlaubt eine Render-Disk,
  `/api/health` ist für einen Uptime-Ping gedacht, SSE hat einen Heartbeat.
- ✅ **Automatische Reihenfolge:** Beim Öffnen der ersten Frage ist Spieler 1 dran; nach jeder
  abgeschlossenen Frage (`ANSWER_CORRECT` / `END_QUESTION`) rückt `activePlayerId` zum nächsten Spieler
  der Liste. Manuelles Umschalten bleibt möglich („Dran“-Leiste).
- ✅ **ANTWORT RICHTIG / FALSCH** statt ±Punkte: Richtig = Punkte an den Spieler, der dran ist, Frage
  abgehakt + geschlossen, nächster Spieler. Falsch = optional **halbe** Punktzahl als Minuspunkte (200er → −100, gerundet; Einstellung `wrongPenalty`),
  Spieler wird in `jeopardy.triedIds` vermerkt, danach „→ Spielername“ (Klau) oder „Niemand – Frage beenden“.
- ✅ **Fragen-Timer** (`jeopardy.timer`): Dauer einstellbar, Start/Pause/Weiter/Ausblenden im Moderator,
  Anzeige in beiden Overlays (16:9 + 9:16), per Server-Zeitstempel synchron (`serverNow` im State).
- ✅ Server (`server.js`) mit modularem State-Schema, inkl. `players[].avatar`,
  `activePlayerId` und Action `SET_ACTIVE_PLAYER`
- ✅ **Neues Overlay-Layout im Hauptspiel** (`overlay.html`/`overlay.js` nutzen
  jetzt `shared/stage.js`): Logo als PNG oben Mitte, Jeopardy-Board im
  Spielinhalt-Bereich, bei offener Frage ist **nur die Frage** zu sehen (Board
  komplett ausgeblendet, kein Weichzeichner), **Spieler-Avatare unten** (statt Spieler-Facecams, max. 4),
  **eigene Facecam-Umrandung unten Mitte** (bündig am unteren Rand, transparent
  auch mit Hintergrundbild), aktiver Spieler **blinkt** in seiner Farbe
- ✅ Moderator: Logo-Upload + Facecam-Schalter (Einstellungen), Avatar-Upload
  pro Spieler (Tab „Spieler“), „Wer ist dran?“-Leiste im Tab „Spielbrett“
- ✅ **Facecam-Rahmen** dick (16 px) mit runden Innenecken; die Webcam wird in OBS
  auf den Innenbereich gelegt: **x 720, y 794, 480 × 270** (bei 1920 × 1080)
- ✅ Spielernamen im Avatar-Schild mittig, Punktestand darunter
- ✅ **Kategorie-Kopfzeilen**: größere Schrift (Overlay misst pro Kategorie und passt sie ein, kein Umbruch
  mitten im Wort) und **eigene einstellbare Farbe** (`settings.categoryColor`, leer = wie Brett-Farbe)
- ✅ **Facecam-Kontur einstellbar**: Farbe (`camFrameColor`, leer = Akzentfarbe) und Dicke (`camFrameWidth`, 4–30 px)
  in den Einstellungen; die Kamera-Innenfläche bleibt immer gleich, die Kontur wächst nach außen (gilt auch im 9:16-Overlay)
- ✅ **9:16-Handy-Overlay** (`public/overlay-mobile.html` + `overlay-mobile.js`, 1080 × 1920, für TikTok-Clips):
  oben Facecam (Kamera-Innenbereich x 40, y 76, 1000 × 620), darunter **durchgehend das Logo**, Mitte Frage
  (Text/Bild/Antwort, Schrift passt sich der Länge an; ohne Frage: Brettname), unten **nur der Spieler, der dran
  ist** (Icon blinkt + Name; niemand dran = unten leer); `?scores=1` zeigt zusätzlich den Punktestand;
  schlichte Gewinner-Ansicht mit Konfetti (Logo bleibt sichtbar). Nutzt denselben State wie das Haupt-Overlay.
- ✅ **Mehrere Bretter** (statt fester Runde 1/2): anlegen, benennen, löschen, live schalten
  (Header-Auswahl); Kategorienanzahl (1–8) und Punktwerte/Zeilen (1–8) pro Brett einstellbar
- ✅ **Text-Import**: ganzes Brett per Text füllen (`K1:F1: "Frage" , "Antwort"`), inkl. Export als Text
- ✅ **Bilder bei Fragen** (z. B. Flaggen): pro Frage, per Text-Import mit Bilder-Pool oder per
  „Bilder-Stapel“ je Kategorie; Overlay zeigt das Bild in der Frage-Karte
- ✅ Abgehakte Fragen: deckendes Grau mit Diagonalstrichen, Zahl durchgestrichen
- ✅ **Gewinner-Animation** (Strahlen, Konfetti, großer Avatar): startet automatisch,
  sobald **jede befüllte Frage (Text oder Bild) aller Bretter** abgehakt und die letzte geschlossen ist
  — leere Fragen/Bretter zählen nicht (abschaltbar: Einstellungen → „Spielende“); manuell per Knopf im Tab „Spielbrett“
  (`SHOW_WINNER`/`HIDE_WINNER`). Bei Gleichstand werden alle Punktbesten gezeigt.
- ✅ **Beichten** (`public/games/beichten/`): `moderator.html` (50 Beichten
  eintragen), `overlay.html` (Klick = aufdecken, Pfeile/Tasten = blättern);
  eigenes Login mit eigenem Token-Key (`beichten_auth_token`)
- ✅ Login/Auth, Farben, Glow-Effekt, Export/Import-Backup

**Bekannt offen / unvollständig:**
- 🚧 Layout weicht vom früheren Plan ab: Moderator-Cam sitzt **unten Mitte**
  (nicht oben links), es gibt **keinen** Active-Player-Badge oben rechts
  (Ersatz: Blinken des Avatars). `player.side` und `settings.logoText`/
  `showFacecams` werden nicht mehr verwendet.
- 🚧 Quiz-Arena-Anbindung: Avatare werden aktuell per PNG-Upload eingefügt;
  automatischer Import aus der Quiz Arena braucht deren Export-/API-Format
- 🚧 `games/jeopardy/` und `games/emoji/` leer (Jeopardy-Code liegt noch in
  `public/overlay.js`/`moderator.js`), Emoji-Rätsel hat nur State, keine UI
- 🚧 Beichten-Seiten laufen noch außerhalb der Stage-Shell (eigene Seiten)
- ⬜ Soundboard-UI, Mehrfach-Show-UI, restliche Spiele, Tastatur-Shortcuts

**Nächster konkreter Schritt (Vorschlag):**
→ **Chat 5 des Twitch-Plans: Twitch-Login & Zuschauer-Accounts** (braucht die fertige Domain + eine App auf dev.twitch.tv mit Redirect
`https://jackpot-maurisseh.com/auth/twitch/callback`, Client-ID/Secret als Env-Variablen). Danach: Item-Shop mit Punkten.
Weiter offen (eigene Chats): **Admin-Seite Teil 2: Tab „Spiele anlegen“** (oder, falls gewünscht: Quiz-Arena-Avatar-Baukasten an die Spieler-Datenbank anbinden) (Plan siehe Punkt „Admin-Seite, Teil 1“ oben). Danach: Beichten in den Overlay-Umschalter,
9:16-Variante von Spy Master, Quiz-Arena-Anbindung, Emoji-Rätsel-Oberfläche.

**So startest du damit einen neuen Chat:**
> "Hier ist der aktuelle Stand von Beat the M (ZIP/Doku im Anhang oder im
> Project). Mach jetzt weiter mit dem nächsten Schritt aus der
> SESSION-ÜBERGABE in DOKUMENTATION.md — nur dieser eine Punkt, sonst nichts."

---

**Stand dieser Dokumentation:** unmittelbar nach dem Beginn der Umstellung von
„einzelnes Jeopardy-Tool" auf „modulare Gameshow-Plattform". Der Umbau ist
**nicht abgeschlossen** — Details dazu im Abschnitt [10. Aktueller Status](#10-aktueller-status--wichtig-zuerst-lesen).

---

## Inhaltsverzeichnis

1. [Überblick & Ziel](#1-überblick--ziel)
2. [Technologie-Stack](#2-technologie-stack)
3. [Verzeichnisstruktur](#3-verzeichnisstruktur)
4. [Architekturprinzip](#4-architekturprinzip)
5. [Datenmodell (State-Schema)](#5-datenmodell-state-schema)
6. [Server & API-Referenz](#6-server--api-referenz)
7. [Frontend-Komponenten](#7-frontend-komponenten)
8. [Design-System (Farben, Glow, Facecams)](#8-design-system-farben-glow-facecams)
9. [Betrieb & Deployment](#9-betrieb--deployment)
10. [Aktueller Status — wichtig, zuerst lesen](#10-aktueller-status--wichtig-zuerst-lesen)
11. [Roadmap: geplante Spiel-Module](#11-roadmap-geplante-spiel-module)
12. [Offene Baustellen / nächste Schritte](#12-offene-baustellen--nächste-schritte)

---

## 1. Überblick & Ziel

**Beat the M** ist eine selbst gehostete Web-Anwendung für eine Live-Gameshow auf Twitch,
ursprünglich als Jeopardy-Klon gestartet, aktuell im Umbau zu einer **modularen
Plattform für mehrere Gameshow-Formate** (Jeopardy, Emoji-Rätsel, Beichten,
Höher-oder-Tiefer, Soundboard-Rätsel, Pixel Reveal, Zitate-Raten, Schnellantwort,
Guess-the-Year — siehe [Roadmap](#11-roadmap-geplante-spiel-module)).

Die Anwendung besteht aus zwei Ansichten, die live über einen eigenen kleinen
Node-Server synchronisiert werden:

- **Moderator-Ansicht** (`moderator.html`): passwortgeschütztes Kontrollpanel, mit
  dem eine oder mehrere Personen (auch von unterschiedlichen Orten/Rechnern aus)
  die Show steuern — Fragen anzeigen, Punkte vergeben, Design anpassen usw.
- **Overlay-Ansicht** (`overlay.html`): die reine Bildschirmausgabe im 16:9-Format,
  gedacht als **OBS-Browser-Quelle**. Zeigt Spielbrett, aktive Frage, Punktestand
  und Facecam-Platzhalter — ohne jegliche Steuerelemente.

Beide Ansichten lesen denselben zentralen Zustand (**State**) vom Server und werden
per **Server-Sent Events (SSE)** in Echtzeit aktualisiert: Klickt der Moderator eine
Frage an, erscheint sie sofort im Overlay — auch wenn Moderator und Overlay auf
komplett unterschiedlichen Rechnern/Netzwerken laufen (z. B. Moderator zuhause,
Overlay auf dem Streaming-PC eines Kollegen).

---

## 2. Technologie-Stack

Bewusst **minimalistisch und ohne externe Abhängigkeiten** gehalten:

| Bereich | Technologie |
|---|---|
| Server | Node.js, reines `http`-Modul (kein Express, kein `npm install` nötig) |
| Echtzeit-Sync | Server-Sent Events (SSE) über `/api/events` |
| Persistenz | JSON-Dateien auf der Festplatte (`data/state.json`, `data/shows/*.json`) — keine Datenbank |
| Frontend | Vanilla HTML/CSS/JavaScript, keine Frameworks, kein Build-Schritt |
| Auth | Einfaches Passwort → zufälliger Token (in-memory auf dem Server verwaltet) |
| Styling | Ein gemeinsames Stylesheet (`style.css`) mit CSS-Variablen für Theming |

**Warum keine Abhängigkeiten?** Damit die App überall mit nur `node server.js`
läuft (auch ohne Internetzugang für `npm install`), z. B. auf einem Laptop ohne
Setup-Aufwand, und ohne Kompatibilitätsprobleme bei Hosting-Anbietern.

---

## 3. Verzeichnisstruktur

```
jeopardy-stream/
├── server.js                  ← Der komplette Server: State, Reducer, HTTP-API
├── server-roster.js           ← Spieler-Datenbank, Seasons, Leaderboard, Chatter + Chat-Liga
├── server-twitch.js           ← Twitch-Chat anonym (IRC/TLS), Chat-Box-Einstellungen, /api/twitch
├── server-chatquiz.js         ← Quiz: Antworten im Chat (Fenster, Antwortprüfung, Punkte, /api/chatquiz)
├── server-chatspy.js          ← Spy Master: Chat-Voting !1–!6 (/api/chatspy)
├── server-home.js             ← Regie (/studio), Spielauswahl im Overlay
├── server-site.js             ← öffentliche Website: nächste Show, Links, Impressum (/api/site)
├── README.md                  ← Kurzanleitung für Endnutzer (Start, OBS-Setup)
├── DOKUMENTATION.md            ← Dieses Dokument
│
├── data/                       ← Laufzeitdaten (wird automatisch angelegt)
│   ├── state.json               aktuell "live" geladene Show (auto-gespeichert)
│   ├── shows/                   abgelegte, benannte Shows (Mehrfach-Speicherstände)
│   │   └── <slug>-<timestamp>.json
│   ├── roster/                  Spieler-Datenbank (roster.json: Profile, Chatter, Seasons, Ergebnisse) + avatars/
│   └── twitch/                  twitch.json (Kanal, Chat-Box, Chat-Spiele) + chatquiz.json (laufendes Chat-Quiz-Spiel)
│
└── public/                     ← Alles, was der Browser lädt
    ├── moderator.html            Moderator-Dashboard (Login + Steuerung)
    ├── moderator.js               … zugehörige Logik
    ├── overlay.html               Stream-Overlay (für OBS Browser-Quelle)
    ├── overlay.js                 … zugehörige Logik
    ├── style.css                  gemeinsames Stylesheet (Theme, Glow, Board, Facecams)
    ├── client.js                  gemeinsame Helfer (Login/Auth, SSE-Verbindung, Theme)
    │
    ├── shared/
    │   └── stage.js               ⚠ NEU, in Arbeit: globales Layout-/Facecam-System,
    │                                 soll von jedem Spiel-Modul wiederverwendet werden
    │
    └── games/                     ⚠ NEU, in Arbeit: Ordner für einzelne Spiel-Module
        ├── jeopardy/                (aktuell leer — Code liegt noch in public/overlay.js
        │                             und public/moderator.js, siehe Abschnitt 10)
        └── emoji/                   (aktuell leer — als nächstes Modul geplant)
```

### Status-Legende für die Tabelle unten

- ✅ fertig und funktionsfähig
- 🚧 begonnen, aber unvollständig / inkonsistent
- ⬜ noch nicht begonnen

| Datei/Ordner | Status | Beschreibung |
|---|---|---|
| `server.js` | ✅ | Bereits vollständig auf das neue modulare State-Schema umgestellt (siehe Abschnitt 5) |
| `public/style.css` | 🚧 | Enthält noch das **alte** 2-Slot-Facecam-Design (links/rechts). Neues 4-Facecam-Layout mit Moderator-Cam/Logo/Active-Player-Badge ist beschrieben, aber nicht implementiert |
| `public/shared/stage.js` | 🚧 | Existiert, implementiert aber noch das alte 2-Slot-Layout — nicht das zuletzt besprochene Layout (Moderator-Cam oben links, PNG-Logo, Active-Player-Anzeige, 4 Facecams unten) |
| `public/overlay.html` / `overlay.js` | 🚧 | Liest noch **direkt** `state.round1` / `state.round2` — funktioniert nicht mehr mit dem neuen Server-State (liegt jetzt unter `state.games.jeopardy.round1`) |
| `public/moderator.html` / `moderator.js` | 🚧 | Gleiches Problem: liest noch die alte, flache State-Struktur; Tabs sind noch nicht in einzelne Spiel-Module aufgeteilt |
| `public/games/jeopardy/` | ⬜ | Vorgesehen für den ausgelagerten Jeopardy-Code, aktuell leer |
| `public/games/emoji/` | ⬜ | Vorgesehen für das neue Emoji-Rätsel-Spiel, aktuell leer |
| `data/shows/` | ✅ (Server-seitig) | API zum Speichern/Laden mehrerer Shows ist im Server implementiert, aber in der Moderator-Oberfläche noch nicht angebunden |

---

## 4. Architekturprinzip

Die Plattform folgt einem einfachen **Client-Server-Sync-Modell**, keinem
klassischen REST-CRUD-Schema:

```
┌─────────────────┐        POST /api/action        ┌──────────────┐
│  Moderator-Tab   │ ───────────────────────────────▶│              │
│  (irgendein PC)  │                                  │   server.js   │
└─────────────────┘                                  │  (ein globaler│
                                                        │   State im    │
┌─────────────────┐        GET /api/events (SSE)      │   Speicher +  │
│  Overlay in OBS   │◀──────────────────────────────── │   JSON-Datei) │
│  (Streaming-PC)   │                                  │              │
└─────────────────┘                                  └──────────────┘
```

- Es gibt **einen einzigen State** auf dem Server (eine „Show", die gerade läuft).
- Jede Änderung (Frage öffnen, Punkte vergeben, Farbe ändern, …) wird als
  **Action** (`{ type, payload }`) an `POST /api/action` geschickt.
- Der Server wendet die Action auf den State an (reine Reducer-Funktion,
  siehe `applyAction()` in `server.js`), speichert ihn als JSON-Datei und
  **broadcastet den kompletten neuen State** an alle verbundenen Clients
  (Moderator-Tabs *und* Overlays) über SSE.
- Es gibt bewusst **keine granularen REST-Endpunkte** pro Feature — alle
  Zustandsänderungen laufen über denselben `/api/action`-Endpunkt mit
  unterschiedlichen `type`-Werten. Das hält den Server klein und macht neue
  Features (= neue `case`-Zweige im Reducer) einfach ergänzbar.

### Modularitätsprinzip (Zielbild, in Arbeit)

Das erklärte Ziel ist, dass **jedes Spiel ein eigenständiges Modul** ist:

- Server-seitig lebt der Zustand jedes Spiels unter `state.games.<spielId>`
  (bereits umgesetzt, siehe Abschnitt 5).
- Client-seitig soll jedes Spiel ein eigenes Overlay-Modul (`games/<id>/overlay.js`)
  und ein eigenes Moderator-Modul (`games/<id>/moderator.js`) bekommen, die sich
  in eine gemeinsame „Hülle" (Overlay-Shell bzw. Moderator-Shell) einklinken,
  anstatt dass jedes Spiel sein eigenes komplettes HTML-Dashboard mitbringt.
- **Facecams, Hintergrund, Glow-Design und Login/Auth sind global** und werden
  nicht von einzelnen Spielen dupliziert, sondern zentral in `shared/stage.js`
  bzw. `client.js` bereitgestellt — jedes neue Spiel bekommt sie automatisch.

*(Dieses Zielbild ist im Code angelegt, aber wie in Abschnitt 10 beschrieben
noch nicht durchgängig umgesetzt.)*

---

## 5. Datenmodell (State-Schema)

Der komplette Anwendungszustand ist ein einziges JSON-Objekt. Aktuelle Struktur
(aus `server.js`, Funktion `defaultState()`):

```jsonc
{
  "meta": {
    "name": "Neue Show",
    "updatedAt": 1234567890123          // Unix-Timestamp (ms) der letzten Änderung
  },

  "settings": {
    "primaryColor": "#0b1f6b",          // Board-Hintergrundfarbe
    "secondaryColor": "#f5c518",        // Akzentfarbe (Gold), auch Glow-Standardfarbe
    "boardTextColor": "#ffffff",
    "backgroundImage": "",              // dataURL, leer = transparent (für OBS)
    "logoText": "BEAT THE M",           // Text-Logo (Fallback)
    "logoImage": "",                    // dataURL eines hochgeladenen PNG-Logos (geplant, ersetzt Text-Logo)
    "showFacecams": true,
    "showModeratorCam": true,           // Facecam-Fenster oben links für den Moderator (geplant)
    "glowEnabled": true,
    "glowColor": "#f5c518",
    "glowBlur": 18,                     // px
    "glowIntensity": 70,                // 0–100 %
    "autoWinner": true,                 // Gewinner-Animation automatisch nach der letzten Frage
    "categoryColor": "",                // Kategorie-Kopfzeilen ("" = wie primaryColor)
    "camFrameColor": "",                // Facecam-Kontur ("" = wie secondaryColor)
    "camFrameWidth": 16                 // Dicke der Facecam-Kontur in px (4–30)
  },

  "activePlayerId": null,               // id des Spielers, der gerade "dran" ist (Glow-Highlight, geplant)

  "activeGame": "jeopardy",             // welches Spiel-Modul aktuell im Overlay angezeigt wird

  "games": {
    "jeopardy": {
      "boards": [ /* beliebig viele Bretter, siehe unten */ ],
      "activeBoardId": "uuid",          // welches Brett gerade live im Overlay ist
      "activeQuestion": null,           // { boardId, catId, qId } oder null
      "showAnswer": false,
      "winnerShown": false,             // Gewinner-Animation im Overlay aktiv?
      "winnerTs": 0                     // Zeitstempel (startet die Animation neu)
    },
    "emoji": {
      "puzzles": [ /* siehe unten */ ],
      "activeId": null,
      "revealed": false
    }
  },

  "players": [
    {
      "id": "uuid",
      "name": "Spieler 1",
      "score": 0,
      "color": "#e74c3c",
      "side": "left"                    // "left" | "right" — Facecam-Zuordnung (Layout in Überarbeitung)
    }
    // …
  ],

  "soundboard": {
    "sounds": [
      { "id": "uuid", "name": "Applaus", "dataUrl": "data:audio/mp3;base64,…" }
    ]
  },

  "soundTrigger": null                  // { id, ts } — transientes Signal "spiel diesen Sound jetzt ab"
}
```

### Brett-/Kategorie-/Fragen-Objekt (Jeopardy)

```jsonc
{
  "id": "uuid",
  "name": "Runde 1",                  // Brettname (erscheint im Overlay oben rechts)
  "values": [100, 200, 300, 400, 500],// Punktwerte = Zeilen (1–8)
  "categories": [                     // 1–8 Kategorien
    {
      "id": "uuid",
      "name": "Kategorie 1",
      "questions": [
        {
          "id": "uuid",
          "value": 100,
          "question": "",
          "answer": "",
          "answered": false,
          "mediaType": "none",        // "none" | "image" | "audio" (Sound-Frage)
          "mediaData": "",            // dataURL — wird NICHT über SSE/GET /api/state verschickt
          "mediaName": "",            // ursprünglicher Dateiname (für Text-Export/-Import)
          "mediaVer": 0               // Zeitstempel der letzten Bildänderung (Cache-Busting)
        }
        // … je Punktwert eine Frage
      ]
    }
  ]
}
```

**Bilder:** Fragen-Bilder liegen als dataURL im Server-State (und damit in `state.json`/Backup),
werden aber nicht in jedem Live-Update mitgeschickt. Das Overlay lädt sie einzeln über
`GET /media/q/<frageId>?v=<mediaVer>` (vom Browser gecached). Der Moderator verkleinert Bilder
vor dem Upload auf max. 800 × 600 px.

**Migration:** Spielstände im alten Format (`round1`/`round2`) werden beim Laden automatisch
in zwei Bretter („Runde 1“, „Runde 2“) umgewandelt; Fragen, Punkte und offene Frage bleiben erhalten.

### Rätsel-Objekt (Emoji-Rätsel-Spiel)

```jsonc
{ "id": "uuid", "emoji": "🦁👑🌍", "solution": "Der König der Löwen" }
```

### Migration & Abwärtskompatibilität

`server.js` enthält zwei Mechanismen, damit bereits gespeicherte Daten
(z. B. eine ältere `state.json` auf Render) nicht verloren gehen:

1. **`migrateOldState()`** — erkennt das *alte, flache* Format (in dem
   `round1`/`round2` direkt auf oberster Ebene lagen, ohne `games`-Wrapper)
   und konvertiert es automatisch in das neue verschachtelte Format.
2. **`deepMergeDefaults()`** — ergänzt bei jedem Laden fehlende Felder
   (z. B. neu hinzugekommene Glow- oder Medien-Einstellungen) mit
   Standardwerten, damit ältere gespeicherte Stände nicht zu Fehlern führen.

Diese Migration läuft beim Serverstart (`loadState()`), beim Laden einer
gespeicherten Show (`/api/shows/load`) und beim Import eines Backups
(`IMPORT_STATE`-Action).

---

## 6. Server & API-Referenz

### Öffentliche Endpunkte (kein Login nötig — werden vom Overlay verwendet)

| Methode & Pfad | Beschreibung |
|---|---|
| `GET /api/state` | Aktueller State als JSON **ohne** Fragen-Bilddaten (`mediaData` leer); `?full=1` liefert alles inkl. Bilder (für Backup/Export) |
| `GET /media/q/<frageId>` | Bild einer Frage als normale Bilddatei (404, wenn keins gesetzt) |
| `GET /api/events` | Server-Sent-Events-Stream; sendet bei jeder Änderung den kompletten neuen State |
| `POST /api/login` | Body `{ password }` → bei Erfolg `{ ok:true, token }` |
| `GET /api/validate` | Prüft, ob der mitgesendete Token (`x-auth-token`-Header) noch gültig ist |

### Geschützte Endpunkte (gültiger `x-auth-token`-Header nötig)

| Methode & Pfad | Beschreibung |
|---|---|
| `POST /api/action` | Zentrale Aktion, Body `{ type, payload }` (siehe Action-Referenz unten) |
| `GET /api/shows` | Liste aller gespeicherten Shows (`id`, `name`, `updatedAt`) |
| `POST /api/shows/save` | Body `{ name }` — speichert den aktuellen State als neue Datei unter `data/shows/` |
| `POST /api/shows/load` | Body `{ id }` — lädt eine gespeicherte Show als aktuellen Live-State |
| `POST /api/shows/delete` | Body `{ id }` — löscht eine gespeicherte Show |
| `POST /api/shows/new` | Body `{ name }` — setzt den aktuellen State komplett zurück (neue leere Show) |

**Auth-Mechanismus:** `POST /api/login` prüft das Passwort (Umgebungsvariable
`MOD_PASSWORD`, Standard `admin123`) und gibt einen zufälligen Token
(`crypto.randomUUID()`) zurück. Der Token wird **nur im Arbeitsspeicher des
Servers** vorgehalten (`validTokens`-Set) — bei einem Server-Neustart sind
alle bestehenden Logins ungültig und müssen sich neu anmelden. Der Client
speichert den Token in `localStorage` und schickt ihn bei jeder Aktion im
Header `x-auth-token` mit.

### Action-Referenz (`type`-Werte für `POST /api/action`)

**Global**
| type | payload | Wirkung |
|---|---|---|
| `SET_SETTINGS` | beliebige Felder aus `settings` | merged in `state.settings` |
| `SET_ACTIVE_GAME` | `{ game }` | wechselt, welches Spiel im Overlay aktiv ist |
| `SET_SHOW_NAME` | `{ name }` | benennt die aktuelle Show um |
| `FULL_RESET` | – | setzt den kompletten State auf Werkszustand zurück |
| `IMPORT_STATE` | vollständiges State-Objekt | überschreibt den State (mit Default-Merge) |

**Spieler**
| type | payload |
|---|---|
| `ADD_PLAYER` | `{ name?, color?, side? }` |
| `REMOVE_PLAYER` | `{ id }` |
| `UPDATE_PLAYER` | `{ id, name?, color?, side? }` |
| `ADJUST_SCORE` | `{ id, delta }` (relativ, z. B. `+100`) |
| `ANSWER_CORRECT` | – (Punkte an aktiven Spieler, Frage abhaken+schließen, nächster Spieler) |
| `ANSWER_WRONG` | – (ggf. Minuspunkte, aktiver Spieler → `triedIds`, Timer zurück) |
| `NEXT_ANSWERER` | `{ id? }` (nächsten noch nicht versuchten Spieler drannehmen) |
| `END_QUESTION` | – (niemand antwortet: abhaken, schließen, nächster Spieler) |
| `TIMER_START` / `TIMER_PAUSE` / `TIMER_RESUME` / `TIMER_RESET` | `TIMER_START: { seconds? }` |
| `TIMER_SET_DURATION` | `{ seconds }` |
| `SET_SCORE` | `{ id, value }` (absolut) |
| `RESET_SCORES` | – (alle Spieler auf 0) |

**Jeopardy (mehrere Bretter)**
| type | payload |
|---|---|
| `SET_ACTIVE_BOARD` | `{ boardId }` (Live-Brett im Overlay wechseln) |
| `ADD_BOARD` | `{ id?, name?, values? }` (neues Brett, 6 leere Kategorien; wird nicht automatisch live) |
| `DELETE_BOARD` | `{ boardId }` (mindestens ein Brett bleibt) |
| `RENAME_BOARD` | `{ boardId, name }` |
| `SET_BOARD_VALUES` | `{ boardId, values:[100,200,…] }` (1–8 Punktwerte = Zeilen; passt alle Kategorien an) |
| `ADD_CATEGORY` / `REMOVE_CATEGORY` | `{ boardId }` / `{ boardId, catId }` (1–8 Kategorien) |
| `EDIT_CATEGORY_NAME` | `{ boardId, catId, name }` |
| `EDIT_QUESTION` | `{ boardId, catId, qId, question?, answer? }` |
| `EDIT_QUESTION_MEDIA` | `{ boardId, catId, qId, mediaType, mediaData, mediaName }` (`mediaData: ''` entfernt das Bild) |
| `IMPORT_BOARD` | `{ boardId, replace?, boardName?, categories:{"1":"Name"}, questions:[{ k, f, question?, answer?, media?:{ name, dataUrl } }] }` (Text-Import; legt fehlende Kategorien an; ein noch leeres Brett wird auf die genutzten Kategorien zugeschnitten) |
| `OPEN_QUESTION` | `{ boardId, catId, qId }` |
| `CLOSE_QUESTION` | – (startet ggf. automatisch die Gewinner-Animation) |
| `TOGGLE_ANSWER` | – (blendet Antwort der offenen Frage ein/aus) |
| `MARK_ANSWERED` | `{ boardId, catId, qId, answered }` |
| `RESET_BOARD` | `{ boardId? }` (ohne `boardId`: alle Bretter; Punkte bleiben; blendet Gewinner aus) |
| `SHOW_WINNER` / `HIDE_WINNER` | – (Gewinner-Animation manuell ein/aus; automatisch via `settings.autoWinner`) |
| `SOUND_PLAY` | `{ qId? }` (Sound der Frage im Overlay abspielen, ohne qId = offene Frage; immer von vorn) |
| `SOUND_STOP` | – (Ton im Overlay anhalten) |

**Text-Import-Format** (im Moderator, Tab „Fragen & Kategorien“ → „Schnell-Import per Text“; wird im Browser
geparst, dann als `IMPORT_BOARD` gesendet):
```
BRETT: Mein Brett                         # optional: Brettname
K1: Geografie                             # Kategoriename
K1:F1: "Hauptstadt von Frankreich?" , "Paris"
K2:F1: "Welches Land ist das?" , "Deutschland" , "deutschland.png"   # 3. Wert = Bild aus dem Bilder-Pool
```
Kommas in Anführungszeichen sind erlaubt, `""` oder `\"` ergibt ein Anführungszeichen, `\n` einen Zeilenumbruch,
typografische Anführungszeichen (`„…“`) und Felder ohne Anführungszeichen funktionieren auch. Bilder werden
über den Dateinamen zugeordnet (Groß-/Kleinschreibung, Endung und Sonderzeichen egal). Pro Kategorie gibt es
außerdem den Knopf „🖼 Bilder-Stapel“: mehrere Bilder wählen → jedes wird eine Frage, die Antwort wird aus dem
Dateinamen gebildet. „Aktuelles Brett als Text laden“ erzeugt das Format aus dem bestehenden Brett.

**Emoji-Rätsel**
| type | payload |
|---|---|
| `ADD_PUZZLE` | `{ emoji, solution }` |
| `EDIT_PUZZLE` | `{ id, emoji?, solution? }` |
| `DELETE_PUZZLE` | `{ id }` |
| `OPEN_PUZZLE` | `{ id }` |
| `CLOSE_PUZZLE` | – |
| `REVEAL_PUZZLE` | – (toggelt Lösung ein/aus) |

**Soundboard**
| type | payload |
|---|---|
| `ADD_SOUND` | `{ name, dataUrl }` |
| `RENAME_SOUND` | `{ id, name }` |
| `DELETE_SOUND` | `{ id }` |
| `PLAY_SOUND` | `{ id }` — setzt `state.soundTrigger`, das Overlay soll darauf mit Abspielen reagieren |

---

## 7. Frontend-Komponenten

### `public/client.js` — gemeinsame Basis für alle Seiten
- `sendAction(type, payload)` — POST an `/api/action` inkl. Auth-Token; bei
  `401` wird der gespeicherte Token gelöscht und `window.onAuthLost()`
  aufgerufen (falls definiert)
- `connectLiveState(onState)` — lädt einmalig `/api/state`, danach
  `EventSource('/api/events')` für Live-Updates
- `applyThemeColors(settings)` / `applyGlowSettings(settings)` — setzen
  CSS-Variablen (`--color-primary`, `--glow-blur`, …) auf `document.documentElement`
- `hexToRgbTriplet(hex)` — Hilfsfunktion für die Glow-Farbberechnung

### `public/shared/stage.js` — globales Layout-/Facecam-System *(in Überarbeitung)*
Soll von jedem Spiel-Overlay verwendet werden, um Header, Hintergrundbild
(inkl. „Loch" für transparente Facecam-Bereiche), Facecam-Fenster und einen
„sicheren Inhaltsbereich" (`SAFE_CONTENT_AREA`) bereitzustellen, in den das
jeweilige Spiel seinen Inhalt rendert. **Aktuell noch mit dem alten
2-Facecam-Layout (links/rechts) implementiert**, nicht mit dem zuletzt
besprochenen Layout (Moderator-Cam, PNG-Logo, Active-Player-Anzeige, bis zu
4 Facecams unten) — siehe Abschnitt 10.

### `public/overlay.html` / `overlay.js` — Stream-Ansicht
Fester 1920×1080-Canvas, der per JS-Transform (`scale`) in jede
Fenster-/OBS-Quellgröße eingepasst wird. Rendert Titel, Spielbrett bzw. offene
Frage, Facecam-Fenster und Scoreboard. **Liest aktuell noch direkt
`state.round1`/`state.round2`** statt `state.games.jeopardy.round1` — dadurch
mit dem aktuellen Server-State nicht kompatibel (siehe Abschnitt 10).

### `public/moderator.html` / `moderator.js` — Kontrollpanel
Tab-basiertes Dashboard: Spielbrett, Fragen & Kategorien, Spieler,
Einstellungen. Enthält:
- Login-Bildschirm (`doLogin()`, `checkExistingLogin()`, `startApp()`)
- Board-Steuerung mit Punktevergabe pro Spieler
- Fragen-/Kategorien-Editor
- Spielerverwaltung (Name, Farbe, Seite, Score)
- Einstellungen (Farben, Hintergrundbild, Glow-Regler, Backup Export/Import)

Auch hier: **liest noch die alte, flache State-Struktur** und ist nicht in
einzelne Spiel-Module aufgeteilt.

### `public/style.css` — gemeinsames Stylesheet
CSS-Variablen für Theming (`--color-primary`, `--color-secondary`,
`--glow-*`), Button- und Formular-Styles, Board-/Kachel-Design mit
animiertem Glow (`@keyframes glow-pulse`), Facecam-Rahmen-Design
(`.facecam-frame` — bewusst ohne Füllfarbe, damit der Bereich in OBS
wirklich transparent bleibt).

---

## 8. Design-System (Farben, Glow, Facecams)

### Farben & Theme
Über `settings.primaryColor` / `secondaryColor` / `boardTextColor` gesteuert,
als CSS-Variablen global angewendet (`applyThemeColors()`). Wirkt auf Board,
Kategorien-Header und Fragenkarte.

### Glow-Effekt
Ersetzt den früheren Titel-Glow: liegt jetzt auf Kategorien, Fragen-Kacheln
und der Fragenkarte. Einstellbar über `settings.glowEnabled/glowColor/
glowBlur/glowIntensity`, technisch per CSS `box-shadow` mit einer sanften
Pulsieren-Animation (`glow-pulse`), komplett abschaltbar über die Klasse
`no-glow` auf `<body>`.

### Facecam-Transparenz-Trick
Damit Facecam-Fenster **auch bei aktivem Hintergrundbild** transparent
bleiben (damit die echte Webcam-Quelle in OBS durchscheint), wird das
Hintergrundbild nicht direkt auf `<body>` gelegt, sondern auf eine eigene
Ebene (`.bg-layer`) mit einem CSS `clip-path` im `evenodd`-Modus, das
rechteckige „Löcher" exakt an den Facecam-Koordinaten ausschneidet. Das wurde
mit einem Test-Hintergrundbild und Pixel-Sampling verifiziert (Facecam-Innere
bleibt bei aktivem Hintergrund nachweislich transparent).

### Geplantes neues Layout (besprochen, noch nicht implementiert)
Zuletzt wurde ein neues Referenz-Layout festgelegt (angelehnt an ein
„Quiz Duell"-Beispielbild):

- **Oben links:** Facecam des Moderators (16:9)
- **Oben Mitte:** Logo als **hochladbares PNG** (kein Text mehr), mit
  empfohlener Bildgröße in der Moderator-Oberfläche dokumentiert
- **Oben rechts:** Anzeige, welcher Spieler „dran" ist, mit Farb-Glow
- **Unten:** bis zu **4 Facecams** (statt bisher 2 links/rechts), jeweils
  im 16:9-Format, etwas größer als zuvor
- **Fragenanzeige:** Das Spielbrett soll beim Öffnen einer Frage **nicht**
  durch ein separates Fenster ersetzt werden, sondern im Hintergrund sichtbar
  bleiben und **weichgezeichnet (blurred)** durchscheinen, während die
  Frage als Karte davor eingeblendet wird *(Stand: verworfen — bei offener Frage wird das Board
  komplett ausgeblendet, siehe SESSION-ÜBERGABE)*
- Kategorien bleiben wie im bestehenden Jeopardy-Modul: 6 Kategorien × 5
  Fragen (nicht wie im Referenzbild 4 Fragen)

`activePlayerId` und `settings.logoImage`/`showModeratorCam` sind im
Server-Datenmodell bereits als Felder angelegt, die zugehörige
Frontend-Umsetzung (Layout, Upload-UI, Blur-Effekt) steht noch aus.

---

## 9. Betrieb & Deployment

### Lokal starten
```bash
node server.js
```
Keine Installation von Paketen nötig. Standardmäßig auf Port 3000
(`PORT`-Umgebungsvariable überschreibbar).

- Startseite / Spielauswahl: `http://localhost:3000/` (bzw. `/index.html`)
- Admin (Show vorbereiten: Spieler, Design, Quiz, Beichten, Spy Master): `http://localhost:3000/admin.html`
- Moderator: `http://localhost:3000/moderator.html`
- Overlay (für OBS Browser-Quelle): `http://localhost:3000/overlay.html`
- Leaderboard (öffentlich, für Zuschauer): `http://localhost:3000/leaderboard.html`

### Umgebungsvariablen
| Variable | Zweck | Standard |
|---|---|---|
| `PORT` | HTTP-Port des Servers | `3000` |
| `MOD_PASSWORD` | Passwort für die Moderator-Ansicht (aus ihm wird auch der Token-Schlüssel abgeleitet) | `admin123` (unsicher — für Online-Betrieb unbedingt setzen!) |
| `DATA_DIR` | Ordner für `state.json`, Shows **und die Spieler-Datenbank** (`roster/`), z. B. Mount-Pfad einer Render-Disk (`/var/data`). Für das Leaderboard Pflicht im Online-Betrieb | `./data` |

### Online-Hosting (aktuell z. B. auf Render)
Damit auch entfernte Kolleg:innen moderieren können, läuft die App bereits
bei Render.com (Node-Web-Service, Start-Kommando `node server.js`).
Wichtige Punkte dabei:
- `MOD_PASSWORD` als Environment-Variable in Render setzen (sonst gilt der
  unsichere Standardwert).
- **Spieler-Datenbank / Leaderboard dauerhaft speichern:** Instance Type mindestens **Starter** (kostenlose Instanzen können keine
  Disk haben) → Settings → **Disks** → Disk anlegen, Mount Path `/var/data`, 1 GB → Environment `DATA_DIR=/var/data`.
  Danach liegen `state.json`, Shows und `roster/` auf der Disk und überleben Neustarts/Deploys.
- Kostenlose Render-Instanzen können bei Inaktivität neu starten — dabei
  geht der Inhalt von `data/` (lokale Festplatte) verloren, sofern kein
  persistentes Volume gebucht ist. Deshalb existiert die
  Export/Import-Backup-Funktion in den Moderator-Einstellungen sowie die
  Mehrfach-Show-API (`/api/shows/*`) auf dem Server. **Neu:** Auto-Backup im
  Moderator-Browser (siehe SESSION-ÜBERGABE). Sicher dauerhaft: Render-Disk +
  `DATA_DIR`, und/oder einen Uptime-Dienst auf `/api/health` pingen lassen.
  Das Backup liegt im Browser, in dem moderiert wird — also dort zuerst öffnen.

### Datenpersistenz — wichtige Einschränkung
Alle Daten (Fragen, Bilder, Sounds als Base64 in JSON) liegen als **Dateien
auf der Festplatte des Servers** (`data/state.json`, `data/shows/*.json`).
Es gibt **keine Datenbank**. Das ist für den aktuellen Nutzungsumfang
(einzelne Show, gelegentliches Speichern) ausreichend, sollte aber bei
starkem Wachstum (viele Bilder/Sounds, viele parallele Shows) im Auge
behalten werden, da JSON-Dateien mit eingebetteten Base64-Mediendateien
schnell groß werden können.

---

## 10. Aktueller Status — wichtig, zuerst lesen

*(Kurzfassung siehe auch [SESSION-ÜBERGABE](#-session-übergabe--das-hier-zuerst-lesen-auch-am-anfang-eines-neuen-chats) ganz oben.)*

**Update:** Der ursprüngliche Bruch zwischen Server und Frontend (Server nutzte
schon das neue verschachtelte State-Schema, `overlay.js`/`moderator.js` lasen
noch die alte flache Struktur) ist **behoben**. Zusätzlich wurde der
Overlap-Bug zwischen Spielbrett und Facecam-Reihe gefixt (Kachel-Höhen sind
jetzt hart an die verfügbare Boardfläche gebunden, plus `overflow:hidden` als
Sicherheitsnetz). Beide Ansichten sind wieder durchgängig lauffähig und wurden
gegengetestet (Login, Board-Klick, Punktevergabe, Facecam-Abstand per
Pixelmessung verifiziert).

Weiterhin offen (unverändert seit dem letzten Stand):

1. `public/shared/stage.js` existiert bereits als Ansatz für das globale
   Facecam-/Layout-System, bildet aber noch das **alte** 2-Facecam-Layout ab
   (links/rechts neben dem Board), nicht das zuletzt besprochene neue Layout
   (Moderator-Cam oben links, PNG-Logo oben Mitte, Active-Player-Anzeige oben
   rechts, bis zu 4 Facecams unten, geblurrtes Board hinter der offenen Frage).
   **Wichtig:** `public/overlay.html`/`overlay.js` nutzen `shared/stage.js`
   aktuell noch gar nicht — die Facecam-Logik ist direkt in `overlay.html`/
   `overlay.js` eingebaut. Das Zusammenführen (Overlay auf `stage.js`
   umstellen) steht noch aus.
2. Die Ordner `public/games/jeopardy/` und `public/games/emoji/` sind als
   Zielstruktur angelegt, aber noch leer — der Jeopardy-Code liegt weiterhin
   direkt in `public/overlay.js` / `public/moderator.js`, das Emoji-Spiel
   ist serverseitig vorbereitet (State + Reducer-Actions), aber es gibt
   noch keine Oberfläche dafür.

**Für den produktiven Einsatz (Render-Deploy):** Der aktuelle Stand ist wieder
gefahrlos deploybar — Board, Facecams, Login und Punktevergabe funktionieren
durchgängig.

---

## 11. Roadmap: geplante Spiel-Module

Ursprünglich als Wunschliste für die Plattform formuliert. Status wie
zuletzt besprochen:

| # | Spiel | Kurzbeschreibung | Status |
|---|---|---|---|
| 1 | **Jeopardy** | 6 Kategorien × 5 Fragen, 2 Runden, optional Bild/Audio pro Frage | 🚧 Bestehend, im Umbau (siehe oben) |
| 2 | **Emoji-Rätsel** | Begriff/Film/Serie nur durch Emojis dargestellt, Lösung per Reveal | 🚧 Server-seitig vorbereitet, keine UI |
| 3 | **Beichten** | Verdeckte Karten, die sich beim Klick umdrehen; optional Chat-Voting (Echt/Fake, W/L, Red/Green Flag, 1–10) | ⬜ Nicht begonnen |
| 4 | **Höher oder Tiefer** | Zwei Begriffe/Personen vergleichen (Follower, Abos, Einwohnerzahl, …), Wert danach aufdecken | ⬜ Nicht begonnen |
| 5 | **Sound-Ratespiel** | Moderator spielt vorbereiteten Sound ab, Spieler erraten ihn, Lösung aufdeckbar | ⬜ Nicht begonnen *(unabhängig vom generischen Soundboard, s. u.)* |
| 6 | **Pixel Reveal** | Bild startet stark verpixelt, Auflösung wird schrittweise erhöht | ⬜ Nicht begonnen |
| 7 | **Wer hat das gesagt?** | Zitat anzeigen, optional Multiple-Choice, Lösung aufdecken | ⬜ Nicht begonnen |
| 8 | **Schnellantwort** | Timer-gestützte Fragerunde (30/60 Sek.), Moderator klickt durch vorbereitete Fragen | ⬜ Nicht begonnen |
| 9 | **Guess the Year** | Jahr eines Films/Spiels/Songs/Ereignisses erraten | ⬜ Nicht begonnen |

**Zusätzlich global geplante Systeme** (unabhängig von einzelnen Spielen):

| System | Beschreibung | Status |
|---|---|---|
| Soundboard | Sounds hochladen/benennen/löschen/abspielen, Wiedergabe im Overlay (für Stream-Ton) | 🚧 Server-seitig vorbereitet (`soundboard`-State, `ADD_SOUND`/`PLAY_SOUND`-Actions), keine UI |
| Mehrere Shows speichern/laden | Komplette Shows (Fragen, Design, Punkte, Medien) unter einem Namen ablegen und später wieder laden | 🚧 Server-API fertig (`/api/shows/*`), keine UI-Anbindung im Moderator-Dashboard |
| Import/Export als JSON-Backup | Backup der aktuellen Show als Datei herunterladen/wieder einspielen | ✅ Umgesetzt (Button in den Moderator-Einstellungen) |
| Automatisches Speichern | Jede Aktion wird sofort serverseitig persistiert | ✅ Umgesetzt (`saveState()` nach jeder Action) |
| Tastatur-Shortcuts | Wichtige Aktionen (nächste Frage, Reveal, Timer starten, Sound abspielen) ohne Maus steuerbar | ⬜ Nicht begonnen |
| Animationen (Karten-Reveal, Übergänge, Punkte-Einblendungen) | Hochwertige, dezente Effekte | ⬜ Nicht begonnen (aktuell nur der Glow-Pulse-Effekt) |

---

## 12. Offene Baustellen / nächste Schritte

In sinnvoller Reihenfolge, damit die App zwischendurch nutzbar bleibt:

1. **Frontend an neues State-Schema angleichen** — `overlay.js` und
   `moderator.js` auf `state.games.jeopardy.*` statt `state.round1` umstellen.
   Ohne diesen Schritt ist die App aktuell nicht funktionsfähig.
2. **Neues Facecam-/Header-Layout umsetzen** — `shared/stage.js` und
   `style.css` gemäß Abschnitt 8 („Geplantes neues Layout") fertigstellen:
   Moderator-Cam oben links, Logo-Upload oben Mitte, Active-Player-Anzeige
   oben rechts, bis zu 4 Facecams unten, Blur-Hintergrund bei offener Frage.
3. **Jeopardy-Code in `games/jeopardy/` auslagern**, um das Modulprinzip
   tatsächlich einzulösen (aktuell liegt der Code noch direkt unter `public/`).
4. **Emoji-Rätsel-Oberfläche bauen** (Server-Teil existiert bereits) — als
   Beweis, dass sich neue Spiele einfach ergänzen lassen.
5. **Soundboard-UI** (Upload/Verwaltung im Moderator, Wiedergabe im Overlay
   über `soundTrigger`).
6. **Mehrfach-Show-Verwaltung im Moderator-Dashboard** anbinden (Server-API
   ist fertig).
7. Danach: die restlichen Spiel-Module (Beichten, Höher/Tiefer, Pixel
   Reveal, Zitate-Raten, Schnellantwort, Guess-the-Year) sowie Tastatur-
   Shortcuts und Animationen, jeweils priorisierbar nach Bedarf.

---

*Ende der Dokumentation.*
