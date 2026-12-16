[简体中文](README.md) | [English](README.en.md) | [繁體中文](README.zh-TW.md) | [Français](README.fr.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | **Deutsch** | [Español](README.es.md) | [Русский](README.ru.md) | [Tiếng Việt](README.vi.md) | [Português (BR)](README.pt-BR.md) | [Türkçe](README.tr.md) | [ไทย](README.th.md)

<p align="center">
  <img src="assets/README-Banner.png" alt="ZeroG-AGY-Toolkit — Zero Gravity. Maximum Productivity.">
</p>

<p align="center">
Ein Local-first-Toolkit, gebaut zur Erweiterung von <b>Google Antigravity</b>.<br>
Kontingent- & Kostenanalyse · Zero-G-Effekte und Fenstererweiterungen · Kontowechsel mit einem Klick · eigenständiger Proxy ohne TUN · die Oberfläche von Antigravity in 12 Sprachen · optionale KI-Helfer
</p>

<p align="center">
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/releases/latest"><img src="https://img.shields.io/github/v/release/swttttt/ZeroG-AGY-Toolkit?sort=semver&style=flat-square" alt="Latest release"></a>
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/releases"><img src="https://img.shields.io/github/downloads/swttttt/ZeroG-AGY-Toolkit/total?style=flat-square" alt="Downloads"></a>
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/swttttt/ZeroG-AGY-Toolkit/ci.yml?branch=main&label=CI&style=flat-square" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/swttttt/ZeroG-AGY-Toolkit?style=flat-square" alt="License"></a>
  <a href="docs/COMPATIBILITY.md"><img src="https://img.shields.io/badge/platforms-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20WSL2-6d70f5?style=flat-square" alt="Platforms"></a>
  <a href="#warum-zerog"><img src="https://img.shields.io/badge/languages-18-6d70f5?style=flat-square" alt="18 Oberflächensprachen"></a>
</p>

<p align="center">
  <a href="#highlights">Highlights</a> ·
  <a href="#screenshots">Screenshots</a> ·
  <a href="#zero-g-effekte">Zero-G-Effekte</a> ·
  <a href="#installation-und-deinstallation">Installation</a> ·
  <a href="#datenschutz-und-sicherheit">Datenschutz & Sicherheit</a> ·
  <a href="docs/COMPATIBILITY.md">Kompatibilität</a> ·
  <a href="CHANGELOG.md">Änderungsprotokoll</a>
</p>

---

## Highlights

- **Kontingent und Kosten, lückenlos**: Kontingent, Tokens, Cache, Kontext, Zeit bis zum ersten Token und Kostenschätzungen in einem Panel, jede Zahl mit ihrer Quelle gekennzeichnet (Offiziell / Protokoll / Schätzung); auch Aufrufe von Subagenten, der `agy`-CLI und von Sicherheits-Prechecks werden gezählt.
- **Teil von Antigravity selbst**: ZeroG über die linke Seitenleiste von Antigravity öffnen; im erweiterten Modus erscheinen Kontingent-Halo, Übersichtsbereich und die Zahlen unter jeder Antwort direkt im Fenster von Antigravity, und die eigene Oberfläche von Antigravity lässt sich in 12 Sprachen übersetzen.
- **Zero-G-Effekte**: Kometenlicht, bernsteinfarbenes Warten, die Phasenkugel – ein Blick zeigt, was der Agent gerade tut und ob er auf Sie wartet.
- **Konten und Instanzen**: Kontowechsel mit einem Klick, Kontingent der anderen Konten im Hintergrund abfragen, ein Vorschlag oder ein automatischer Wechsel, wenn das Kontingent knapp wird; mehrere Antigravity-Instanzen; Anmeldung auf SSH-Hosts und nach WSL2 übertragen.
- **Eigenständiger Proxy ohne TUN**: ganz Antigravity über einen HTTP- / HTTPS- / SOCKS5-Proxy, Zugangsdaten über ein lokales Relay statt über die Befehlszeile; Port-Erkennung, Verbindungstest, erzwungenes HTTP/1.1.
- **Optionale KI-Helfer (standardmäßig aus)**: mit Ihrem eigenen Modellanbieter Denkprozess und Titel in der Seitenleiste übersetzen, mit `Tab` vervollständigen, Prompts verbessern oder eine Aufgabe an die Codex CLI / Claude Code CLI auf Ihrem Rechner übergeben; Schlüssel bleiben auf diesem Computer.

## Screenshots

Alle Screenshots zeigen das echte ZeroG mit echten Antigravity-Daten; Konten, Projekte, Konversationstitel, Pfade und Commit-Nachrichten sind unkenntlich gemacht.

![Kontrollzentrum](screenshots/en/dashboard.png)

| | |
|---|---|
| ![Nutzung](screenshots/en/usage.png)<br>**Nutzung**: Tokens, Cache, Latenz und Kostenschätzungen | ![Kontingent](screenshots/en/quota.png)<br>**Kontingent**: Restmenge, Tempo, Prognose bis zum Aufbrauchen |
| ![Konten](screenshots/en/accounts.png)<br>**Konten**: Tarif, Zustandsprüfung, Wechsel mit einem Klick | ![Native Oberfläche](screenshots/en/native-ui.png)<br>**Native Oberfläche**: Komponenten im Fenster von Antigravity |

<details>
<summary>Die anderen 6 Seiten anzeigen</summary>

| | |
|---|---|
| ![Kontext](screenshots/en/context.png)<br>**Kontext**: Fensterstruktur, Wachstum und Zustand | ![Sitzungen](screenshots/en/sessions.png)<br>**Sitzungen**: suchen, ordnen, abzweigen und exportieren |
| ![Aufgabenzentrale](screenshots/en/tasks.png)<br>**Aufgabenzentrale**: native Agenten, Pläne und Tool-Aufrufe | ![Projekte](screenshots/en/projects.png)<br>**Projekte**: Konversationen, Tokens, Zeitleiste der Git-Commits |
| ![Prompts](screenshots/en/prompts.png)<br>**Prompts**: Szenario-Vorlagen und Prompt-Verlauf | ![Darstellung](screenshots/en/appearance.png)<br>**Darstellung**: Design, Animationen, Dichte, Sprache |

</details>

## Zero-G-Effekte

Gut auszusehen ist nur ein Nebeneffekt: Jedes Licht behält den Agenten für Sie im Blick. Kein Zurückwechseln ins Protokoll – ein Blick auf das Eingabefeld und die Seitenleiste zeigt, was er gerade tut und ob er auf Sie wartet.

![Während der Agent arbeitet, läuft ein Komet um das Eingabefeld und seine Zeile in der Seitenleiste, die Kugel unter dem Eingabefeld wechselt mit jedem Schritt die Form, und alles wird bernsteinfarben, wenn er auf eine Freigabe wartet](assets/showcase/en/running.gif)

- **Kometenlicht**: Während der Agent arbeitet, läuft ein Komet am Rand des Eingabefelds entlang, und die Zeile der Unterhaltung in der Seitenleiste leuchtet mit – samt Laufzeit und Planfortschritt. Das Licht bleibt auf dem Rand und knapp außerhalb, nie über dem, was Sie tippen.
- **Bernstein heißt: Sie sind dran**: Hält der Agent an einem Schritt, der Ihre Freigabe braucht, werden Licht und Timer bernsteinfarben, und der Rand atmet langsam. Laufen mehrere Unterhaltungen, sehen Sie sofort, welche auf Sie wartet.
- **Phasenkugel**: Neun Partikel unter dem Eingabefeld, die für jede Art von Schritt eine andere Form annehmen; daneben steht die Datei, die gerade gelesen, oder der Befehl, der gerade ausgeführt wird.

<p align="center">
  <img src="assets/showcase/en/phase-orb.gif" width="600" alt="Die neun Formen der Phasenkugel: Denken, Lesen, Suchen, Bearbeiten, Befehl ausführen, Browsen, MCP aufrufen, Plan aktualisieren, Warten auf Sie">
</p>
<p align="center"><sub>Die neun Formen in 6-facher Größe; die kleine Kugel darunter zeigt die echte Größe unter dem Eingabefeld (16 px).</sub></p>

| ![Fünf Paletten](assets/showcase/en/palettes.gif) | ![Kontingent-Halo](assets/showcase/en/quota-halo.gif) |
|---|---|
| **Fünf Paletten, drei Stärken**: Orbit, Morgenrot, Lagune, Tusche oder die Themenfarbe von Antigravity; Leicht, Standard oder Kräftig, mit 50–200 % Tempo. | **Kontingent-Halo**: Die feine Linie am Eingabefeld zeigt, was vom Kontingent des gewählten Modells übrig ist (während der Agent arbeitet, überlässt sie den Rand dem Kometen). Sie schrumpft von der Mitte oben zu beiden Seiten, wird unter der Hälfte warm und rot, wenn fast nichts mehr übrig ist. Auf Wunsch zeigt sie zwei Ringe: innen das kürzere Kontingentfenster, außen das längere. |

Diese Effekte gehören zum erweiterten Modus: Ist er eingeschaltet, sind alle aktiv, und jeder lässt sich einzeln unter Einstellungen → Native Oberfläche abschalten. Ist im System „Bewegung reduzieren“ aktiv, steht der Komet still und der Rand behält eine ruhige Färbung; ist das Antigravity-Fenster minimiert, pausiert die Animation.

<sub>Die GIFs sind Aufnahmen von ZeroGs eigenem Code im Fenster, live gerendert; das Antigravity-Fenster drumherum ist eine vereinfachte Nachbildung, Titel der Unterhaltungen, Dateien und Befehle sind Beispiele.</sub>

## Funktionen

### Das ZeroG-Panel (linke Seitenleiste oder Zusatzbereich von Antigravity)

ZeroG hat einen eigenen Eintrag in der linken Seitenleiste von Antigravity (die eigene MCP App des Plugins, `zerog_panel`): Ein Klick öffnet es als ganze Seite in Antigravity. Der Zusatzbereich funktioniert wie bisher.

| Seite | Was sie zeigt |
|---|---|
| Kontrollzentrum | Verbindung, Konto und Tarif, aktuelles Modell, laufende Sitzungen, verbleibendes Kontingent und Countdowns bis zur Zurücksetzung, Tokens heute und über 7/30 Tage, Cache-Trefferquote, Zeit bis zum ersten Token und Ausgabegeschwindigkeit, Nutzungsverlauf, Aktivitäts-Heatmap, Modellmix; Karten lassen sich neu anordnen und ausblenden |
| Nutzung | Eingabe- / Ausgabe- / Reasoning- / Cache-Tokens, stündlich bis jährlich; Kreuzfilter nach Modell, Sitzung, Projekt und Konto; eine Anfrageliste pro Aufruf (Wiederholungen, Cache-Verluste und Komprimierungen markiert); Aufrufe von Subagenten (auch nachdem Antigravity sie entladen hat), der `agy`-CLI und von Sicherheits-Prechecks; Kostenschätzungen auf Basis integrierter offizieller Preise in 16 Währungen; CSV- / JSON-Export; optional Nutzung über Geräte hinweg und von SSH-Hosts |
| Kontext | Fensterauslastung, Struktur nach den eigenen Kategorien von Antigravity, Wachstumskurve, schwerste Nachrichten, Zustand, verbleibende Runden (mit Berechnungsgrundlage) |
| Kontingent | Jedes Fenster jeder Kontingentgruppe mit Zeit bis zur Zurücksetzung, Verlauf, Prognose des Aufbrauchens nach dem jüngsten Tempo, Warnungen bei niedrigem Kontingent |
| Sitzungen | Die offizielle Suche von Antigravity plus ein lokaler Volltextindex, Filter, markieren / anheften / archivieren, Tags und Gruppen, Abzweigen ab jeder Runde, Markdown- / JSON-Export, Massenaktionen |
| Aufgabenzentrale | Native Agenten und Subagenten, die laufen, auf Freigabe warten oder untätig sind; parallele Zeitleiste; der vom Agenten geschriebene Plan; Zeitleiste der Tool-Aufrufe und Fehlerursachen; MCP- und Hintergrundaufgaben; Stoppen über die offizielle API nach Bestätigung |
| Konten | Aktuelles Konto, zuvor gesehene Konten mit ihrem letzten Kontingentstand, Notizen und Gruppen, Zustandsprüfung; **Kontowechsel mit einem Klick** (Windows; unter macOS und Linux experimentell); Kontingent der nicht angemeldeten Konten im Hintergrund über den Antigravity-Desktopdienst (ersatzweise `agy`) (standardmäßig aus); wenn das angemeldete Konto knapp wird, ein Vorschlag oder ein automatischer Wechsel zum gespeicherten Konto mit dem meisten Rest; ein Proxy pro Konto; Anmeldung auf SSH-Hosts |
| Instanzen | Mehrere Antigravity-Fenster nebeneinander, jedes mit eigenem Datenordner (`--user-data-dir`), Namen, zu öffnendem Ordner, Proxy und zusätzlichen Argumenten; alle teilen sich eine Google-Anmeldung, trennen also Projekte und Einstellungen, nicht Konten |
| Projekte | Pro Arbeitsbereich: Konversationen, Tokens, geschätzte Kosten, Git-Commits und Zeilenzahlen, Aktivitätszeitleiste |
| Prompts | 10 integrierte Szenario-Vorlagen, eigene Vorlagen, `{{variables}}`, projektbezogene Vorlagen, Prompt-Verlauf; werden ins Eingabefeld eingefügt, nie für Sie abgeschickt |
| Update-Center | Prüft GitHub Releases auf neue Versionen, Update mit einem Klick, Fortschritt, Update-Verlauf; automatisches Rollback, wenn eine neue Version nicht startet, `--restore` für den Weg zurück von Hand |
| Einstellungen | 18 Oberflächensprachen, Design, Animationen, Dichte, Symbol im Infobereich / in der Menüleiste, native Oberfläche, Netzwerk & Proxy, KI & externe Modelle, Agentenregeln, Befehlszeile und MCP, Preise und Währungen, Datenschutz und Geräte (SSH-Hosts, WSL2), Updates, Diagnose (mit der Kompatibilitätsprüfung), Import / Export der Einstellungen und Sicherungskopien |

`Ctrl/⌘ + K` öffnet überall die Befehlspalette.

### Im Fenster von Antigravity (erweiterter Modus)

Jedes Element hat einen eigenen Schalter, schaltet sich bei Fehlern selbst ab und verschwindet, wenn es ausgeschaltet wird:

- **Eingabefeld und Kontingent**: Kontingent-Batterie und Kontingentkarte, der **Kontingent-Halo**, eine Referenz für gleichmäßiges Tempo über 7 Tage und die beiden Kontingentfenster von Gemini, Kontingent im Modellmenü; Kontextwarnungen mit optionalem Kontext-Ziellimit (256K / 500K / 1M), eine Warnung, wenn der Stream stockt.
- **Übersicht und Konversation**: der Übersichtsbereich (aktuelle Aufgabe, der Plan und eine Schritt-für-Schritt-Spur, Kontext, Nutzung der Subagenten; lässt sich in schmalen Fenstern angeheftet halten); Konversationsstatistik (Git-Branch und Änderungen, Runden / Tokens / Kosten / Geschwindigkeitsdiagramm); Modell, Tokens, Cache-Treffer, geschätzte Kosten und die Cache-Aufschlüsselung jedes Aufrufs unter jeder Antwort; Denkblöcke automatisch aufgeklappt und fertige MCP-Karten automatisch eingeklappt.
- **Seitenleiste**: Laufstatus und Animationen (Timer, Planfortschritt, Warten auf Freigabe), Erstellungsdatum vor den Titeln, eine angeheftete Gruppe laufender Aufgaben, wie viele Einträge jedes Projekt zeigt, Zahl der ungelesenen Konversationen im Fenstertitel; einen Ordner auf die Seitenleiste ziehen, um ein Projekt zu beginnen.
- **Bearbeiten und Dateien**: eine Nachricht direkt bearbeiten (mit Abzweigung ab diesem Schritt); große abgelegte oder eingefügte Dateien werden zu nativen Dateiverweisen, lange Einfügungen zu Dateien; eine Hover-Werkzeugleiste auf Datei-Chips und `file://`-Links (Vorschau, in der Standard-App öffnen, im Dateimanager anzeigen, Pfad kopieren, ins Eingabefeld einfügen); Offline-Vorschau von `.xlsx` / `.csv` / `.tsv` / `.docx` und lokalem `.html` in einer Sandbox; ein Kontextmenü für Dateien.
- **Suche und Git**: lokale Volltexttreffer direkt im Suchfeld von Antigravity; Git-Branches suchen und wechseln.
- **Aussehen und Bedienung**: Theme-Vorlagen (`native` / `oled` / `grayscale` / `nord` / `warm`) mit eigener Akzentfarbe, eigenem Eckenradius und eigenem CSS; Auswahl lokaler Schriftarten; Befehlspalette im Fenster (`Ctrl/⌘ + Shift + K`), Schnellaktionen und heutige Nutzung in der Titelleiste, eigene Tastenkürzel; Konversationsexport (Markdown / JSON, auf Wunsch mit Tool-Aufrufen und Denkprozess).
- **Die Oberfläche von Antigravity in 12 Sprachen**: Menüs, Einstellungen, Dialoge, Freigaben, Kontingent- und Tarifseiten, mit lokalen Uhrzeiten und Datumsangaben und einem eigenen Wörterbuch; Konversationen, Code, Dateinamen und Ihre eigenen Titel bleiben unverändert.

### Netzwerk & Proxy (ohne TUN)

Einstellungen → Netzwerk & Proxy: ganz Antigravity über einen HTTP-, HTTPS-, SOCKS5- oder SOCKS5h-Proxy leiten, ohne ein systemweites TUN einzuschalten. Ein Proxy mit Benutzername und Passwort läuft über ein Relay, das ZeroG auf `127.0.0.1` betreibt, sodass die Zugangsdaten nie in Startparametern, Verknüpfungen, Protokollen, Exporten oder der Synchronisierung auftauchen. Gängige lokale Proxy-Ports erkennen, die Verbindung live testen und HTTP/1.1 erzwingen (`--disable-http2` + `GODEBUG=http2client=0`), um HTTP/2-Hänger hinter manchen Proxys zu vermeiden; danach Antigravity mit einem Klick über den Proxy neu starten oder ihn in den Desktop-Starter schreiben. Jedes Konto und jede Instanz kann außerdem einen eigenen Proxy haben.

### KI-Helfer und externe Subagenten (standardmäßig aus)

Einstellungen → KI & externe Modelle: Ihren eigenen Modellanbieter verbinden (OpenAI Chat, OpenAI Responses, Anthropic, Gemini oder die URL eines kompatiblen Gateways) und dann einschalten, was Sie möchten: Übersetzung des Denkprozesses, Übersetzung fremdsprachiger Titel in der Seitenleiste (beim Ausschalten wiederhergestellt), `Tab`-Vervollständigung im Eingabefeld, eine Schaltfläche zur Prompt-Optimierung; oder eine eigenständige Aufgabe an die auf Ihrem Rechner installierte Codex CLI, Claude Code CLI oder ein eigenes Modell übergeben. API-Schlüssel bleiben auf diesem Computer, in der Oberfläche maskiert und von Protokollen, Exporten und geräteübergreifender Synchronisierung ausgeschlossen. Nichts wird gesendet, bevor Sie es einrichten; Analysen und Erweiterungen von ZeroG hängen nie von diesen Funktionen ab.

### Agentenregeln (standardmäßig aus)

Zwei Arbeitsgewohnheiten für die Agenten von Antigravity: „Zwischenstände“ und „Effizientes Suchen und Lesen“. Sie werden, wie in der Dokumentation von Antigravity beschrieben, in `rules/` im eigenen Plugin-Ordner von ZeroG geschrieben und beim Ausschalten gelöscht; Anfragen und Freigaben von Antigravity bleiben unberührt.

### Befehlszeile und MCP

Solange ZeroG läuft, zeigt der Befehl `zerog` im Terminal Status, Kontingent, Konten, Nutzung und laufende Aufgaben (`status`, `quota`, `accounts`, `usage`, `tasks`, jeweils mit `--json`), und `zerog switch <Konto> --yes` wechselt das Konto; der schreibgeschützte MCP-Server `zerog-mcp` gibt anderen Coding-Agenten dieselben Daten und kann nichts ändern. Die Starter liegen in `~/.zerog/bin` (geschrieben vom installierten ZeroG, wenn Antigravity es startet); Einstellungen → Agent → Befehlszeile und MCP zeigt ihre Pfade und eine MCP-Konfiguration zum Kopieren. Der Eintrag in der linken Seitenleiste ist eine MCP App, die mit dem ZeroG-Plugin ausgeliefert und in der eigenen `mcp_config.json` des Plugins deklariert wird; ZeroG ändert nie die MCP-Konfiguration von Antigravity oder einem anderen Programm.

### Erweiterungen

Andere Plugins können neben ZeroG bestehen, wenn sie dem [Erweiterungsvertrag](docs/EXTENSIONS.en.md) folgen: Markieren Sie Ihre eigenen Knoten mit `[data-zg-ext-root]`, dann übersetzt ZeroG sie nie und zeichnet sie nie neu; nutzen Sie die Theme-Variablen `--zg-*`, um den Theme-Vorlagen von ZeroG zu folgen. Die Registry ist [plugins/registry.json](plugins/registry.json).

## Warum ZeroG

- **Für Antigravity gebaut**: Die zentralen Analysen und Erweiterungen dienen nur Antigravity, jede Zahl stammt aus seiner eigenen API und seinen lokalen Dateien; kein allgemeines Kontrollpanel für mehrere IDEs. Die optionalen KI-Helfer und externen Subagenten sind standardmäßig aus und arbeiten erst, wenn Sie sie einrichten.
- **Daten, denen Sie vertrauen können**: Jede Zahl gibt ihre Herkunft an – **Offiziell** (vom Sprachserver geliefert), **Protokoll** (aus lokalen Protokollen ausgelesen), **Schätzung** (mit Grundlage und Spanne). Keine erfundenen Tokens, Kontingente, Kosten oder Fortschritte.
- **Lokal zuerst, keine Telemetrie**: Weder Chatverlauf noch Quellcode noch Kontodaten verlassen Ihren Computer.
- **Bricht den Host nie**: Fensterkomponenten schalten sich bei Fehlern selbst ab; Installationsordner, `config.json` und Konversationen von Antigravity werden nie verändert, die Anmeldung nur bei einem Kontowechsel (von Ihnen oder durch den automatischen Wechsel, den Sie eingeschaltet haben).
- **Hält mit Antigravity Schritt**: Nach einem Update von Antigravity führt ZeroG eine nur lesende Kompatibilitätsprüfung aus (Einstellungen → Diagnose → Kompatibilität); auf einer noch nicht verifizierten Version wartet der Kontowechsel, und Komponenten, deren Fensterteile fehlen, schalten sich selbst ab.
- **Sichere automatische Updates**: nur aus den offiziellen GitHub Releases, Prüfung von SHA-256 und Ed25519-Signatur (ein Release ohne gültige Signatur wird nie installiert), Installation neben der laufenden Version, automatisches Rollback bei Fehlern, schließt nie Antigravity oder einen laufenden Agenten.
- **Leichtgewichtig**: Der Hintergrunddienst braucht im Leerlauf etwa 0,1 % eines Kerns und 60–90 MB Arbeitsspeicher; Fensterkomponenten rendern in etwa 1,6 ms ([Messungen](docs/performance.md)).
- **18 Sprachen**: 简体中文, 繁體中文, English, 日本語, 한국어, Español, Français, Deutsch, Português (Brasil), Русский, Italiano, Tiếng Việt, Türkçe, Polski, Čeština, العربية (Layout von rechts nach links), Bahasa Indonesia, ไทย – im Panel und in den Komponenten von ZeroG im Fenster von Antigravity, standardmäßig in der Systemsprache. Die eigene Oberfläche von Antigravity (erweiterter Modus) ist fest eingebaut in 12 Sprachen übersetzt: 简体中文, 繁體中文, 日本語, 한국어, Español, Français, Deutsch, Português (Brasil), Русский, Tiếng Việt, Türkçe, ไทย; neue Oberflächentexte jeder Antigravity-Version kommen in alle 12 hinzu.

## Installation und Deinstallation

### Voraussetzungen

> - **Antigravity** 2.38 oder neuer, mindestens einmal gestartet (verifiziert mit 2.38.0).
> - **Windows** 10 / 11 (x64); **macOS** 11+ (Apple Silicon, Intel); **Linux**: Ubuntu 22.04 / 24.04 LTS in CI getestet, andere Distributionen experimentell; **WSL2**: experimentell, ZeroG wird auf der Seite installiert, auf der Antigravity läuft.
> - **Node.js**: für das Release-Paket nicht nötig – ohne Node.js 22.13+ nutzt das Installationsprogramm die mit Antigravity ausgelieferte Laufzeit (nur lesend, nie verändert). Ein Build aus dem Quellcode braucht Node.js 22.13+ und pnpm.
> - **Kein** `npm install`, **keine** Administrator- / Root-Rechte (nur der Schritt `apt install` des `.deb` braucht `sudo`).
> - **Netzwerk**: nur für den Download; ZeroG selbst läuft offline, seine Update-Prüfung kontaktiert `api.github.com` (abschaltbar), und alles andere geschieht nur, wenn Sie es einschalten – siehe [Datenschutz und Sicherheit](#datenschutz-und-sicherheit).
>
> Wie gut jedes System getestet ist: [Kompatibilität](#kompatibilität).

### Option 1: Paket herunterladen (am einfachsten)

Laden Sie die Datei für Ihr System aus dem [neuesten Release](https://github.com/swttttt/ZeroG-AGY-Toolkit/releases/latest) herunter:

| System | Datei | Vorgehen |
|---|---|---|
| Windows | `ZeroG-AGY-Toolkit-vX.Y.Z-windows-setup.exe` | Doppelklicken |
| macOS | `ZeroG-AGY-Toolkit-vX.Y.Z-macos.dmg` | Öffnen, dann `Install ZeroG.command` doppelklicken |
| macOS (Homebrew) | — | `brew tap swttttt/zerog https://github.com/swttttt/ZeroG-AGY-Toolkit && brew install --cask zerog-agy-toolkit` |
| Debian / Ubuntu | `ZeroG-AGY-Toolkit-vX.Y.Z-linux.deb` | `sudo apt install ./ZeroG-AGY-Toolkit-vX.Y.Z-linux.deb`, danach führt jeder Benutzer `zerog-agy-install` aus |
| Andere Linux-Systeme, WSL2 | `ZeroG-AGY-Toolkit-vX.Y.Z-universal.zip` | Entpacken und `./install.sh` ausführen (siehe Option 3) |

Alle starten dasselbe Installationsprogramm und sind in der signierten `SHA256SUMS.txt` des Releases aufgeführt. Die Pakete tragen keine Authenticode- oder Apple-Signatur, daher bittet Windows SmartScreen bzw. macOS Gatekeeper beim ersten Start um eine Bestätigung; was Sie anklicken müssen: [docs/INSTALL.md](docs/INSTALL.md#packages).

### Option 2: Installation durch Ihren Agenten

Senden Sie Folgendes an den Agenten von Antigravity (oder an einen anderen lokalen Coding-Agenten, den Sie nutzen):

```text
Installieren (oder aktualisieren) Sie ZeroG-AGY-Toolkit, das Plugin für Google Antigravity, auf diesem Computer.
Halten Sie sich genau an https://github.com/swttttt/ZeroG-AGY-Toolkit/blob/main/docs/INSTALL_AGENT.md:
1. Lesen Sie zuerst die README von ZeroG und diese Anleitung.
2. Prüfen Sie das Betriebssystem, ob es sich um WSL handelt und ob der Profilordner von Antigravity existiert.
3. Prüfen Sie die Abhängigkeiten (Node.js ist optional, Linux braucht unzip); installieren Sie selbst nichts.
4. Beziehen Sie das neueste stabile Release ausschließlich von github.com/swttttt/ZeroG-AGY-Toolkit/releases.
5. Prüfen Sie den SHA-256 des Zip-Archivs anhand von SHA256SUMS.txt; bei einer Abweichung brechen Sie ab und sagen mir Bescheid.
6. Führen Sie zuerst das Installationsprogramm aus dem Paket mit --doctor (-Doctor unter Windows) aus, dann installieren Sie.
7. Behalten Sie meine ZeroG-Einstellungen, Kontoeinträge, meinen Konversationsverlauf und meine anderen Plugins bei.
8. Ändern Sie weder Programmdateien noch Einstellungen von Antigravity; schließen Sie Antigravity und laufende Agenten nicht und starten Sie sie nicht neu.
9. Leiten Sie niemals einen Download direkt in eine Shell; verwenden Sie niemals Administratorrechte.
10. Führen Sie danach den Doctor erneut aus, um die Version zu prüfen und ob das Plugin geladen wird.
11. Berichten Sie mir die installierte Version, die ersetzte Version, wo die Sicherung liegt und was ich noch tun muss (das Plugin in Customizations aktivieren oder den ZeroG-Sidecar neu starten).
```

Die vollständigen Regeln für den Agenten und den Befehl für jeden Schritt: [docs/INSTALL_AGENT.md](docs/INSTALL_AGENT.md).

### Option 3: Befehlszeile

Neuestes stabiles Release herunterladen, seinen SHA-256 prüfen, entpacken und installieren. Klappen Sie Ihr System auf:

<details>
<summary><b>Windows (PowerShell)</b></summary>

```powershell
$ProgressPreference = 'SilentlyContinue'
$repo = 'swttttt/ZeroG-AGY-Toolkit'
$rel  = Invoke-RestMethod "https://api.github.com/repos/$repo/releases/latest"
$zip  = $rel.assets | Where-Object { $_.name -like 'ZeroG-AGY-Toolkit-v*-universal.zip' }
$sums = $rel.assets | Where-Object { $_.name -eq 'SHA256SUMS.txt' }
$dir  = Join-Path $env:TEMP "zerog-$($rel.tag_name)"
New-Item -ItemType Directory -Force $dir | Out-Null
Invoke-WebRequest $zip.browser_download_url -OutFile "$dir\$($zip.name)"
Invoke-WebRequest $sums.browser_download_url -OutFile "$dir\SHA256SUMS.txt"
$want = ((Get-Content "$dir\SHA256SUMS.txt") -match [regex]::Escape($zip.name) -split '\s+')[0]
$have = (Get-FileHash "$dir\$($zip.name)" -Algorithm SHA256).Hash.ToLower()
if ($want -ne $have) { throw "SHA-256 mismatch for $($zip.name): do not install it" }
Expand-Archive "$dir\$($zip.name)" -DestinationPath $dir -Force
powershell -NoProfile -ExecutionPolicy Bypass -File "$dir\ZeroG-AGY-Toolkit-$($rel.tag_name)\install.ps1"
```

`-ExecutionPolicy Bypass` gilt nur für diesen einen PowerShell-Prozess; es wird keine Systemeinstellung geändert.

</details>

<details>
<summary><b>macOS</b></summary>

```sh
REPO=swttttt/ZeroG-AGY-Toolkit
TAG=$(curl -fsSL "https://api.github.com/repos/$REPO/releases/latest" | sed -n 's/.*"tag_name": *"\([^"]*\)".*/\1/p' | head -n 1)
DIR=$(mktemp -d) && cd "$DIR"
curl -fLO "https://github.com/$REPO/releases/download/$TAG/ZeroG-AGY-Toolkit-$TAG-universal.zip"
curl -fLO "https://github.com/$REPO/releases/download/$TAG/SHA256SUMS.txt"
grep "ZeroG-AGY-Toolkit-$TAG-universal.zip\$" SHA256SUMS.txt | shasum -a 256 -c -
unzip -q "ZeroG-AGY-Toolkit-$TAG-universal.zip"
"./ZeroG-AGY-Toolkit-$TAG/install.sh"
```

</details>

<details>
<summary><b>Linux</b></summary>

```sh
REPO=swttttt/ZeroG-AGY-Toolkit
TAG=$(curl -fsSL "https://api.github.com/repos/$REPO/releases/latest" | sed -n 's/.*"tag_name": *"\([^"]*\)".*/\1/p' | head -n 1)
DIR=$(mktemp -d) && cd "$DIR"
curl -fLO "https://github.com/$REPO/releases/download/$TAG/ZeroG-AGY-Toolkit-$TAG-universal.zip"
curl -fLO "https://github.com/$REPO/releases/download/$TAG/SHA256SUMS.txt"
grep "ZeroG-AGY-Toolkit-$TAG-universal.zip\$" SHA256SUMS.txt | sha256sum -c -
unzip -q "ZeroG-AGY-Toolkit-$TAG-universal.zip"
"./ZeroG-AGY-Toolkit-$TAG/install.sh"
```

</details>

<details>
<summary><b>WSL2</b></summary>

ZeroG muss auf der Seite installiert werden, auf der Antigravity läuft. Erst prüfen, dann wählen:

```sh
./install.sh --doctor                 # im entpackten Ordner: prüft WSL und Antigravity auf beiden Seiten
./install.sh --target windows         # Antigravity läuft unter Windows (auch wenn Ihre Projekte in WSL liegen)
./install.sh --target linux           # Antigravity läuft in dieser WSL-Distribution (WSLg)
```

Ohne `--target` erklärt das Installationsprogramm die Lage und bricht ab, wenn Antigravity nur unter Windows vorhanden ist, statt ins Linux-Dateisystem zu installieren; ist es auf beiden Seiten vorhanden, bittet es Sie, eine Seite zu wählen.

</details>

**Nach der ersten Installation in Antigravity aktivieren** (ZeroG ändert nie von sich aus die Einstellungen von Antigravity): Antigravity → **Customizations** (oder `customization://zerog` öffnen) → das Plugin **ZeroG-AGY-Toolkit** und seinen Sidecar einschalten → ZeroG über seinen Eintrag in der linken Seitenleiste oder im Zusatzbereich öffnen.

**Eine Installation über eine vorhandene Version** ist ein Update: Die Einstellungen und Daten von ZeroG bleiben erhalten (in `~/.gemini/antigravity/sidecar_data/zerog`), Konversationen und andere Plugins von Antigravity bleiben unberührt, und die ersetzte Version wird in `~/.zerog/backups` gesichert. Während Antigravity läuft, wird die neue Version neben der alten installiert und nur der eigene Dienst von ZeroG startet neu – ein Neustart von Antigravity ist nicht nötig. Prüfen Sie die Installation mit `-Doctor` / `--doctor`; stellen Sie die neueste Sicherung mit `-Restore` / `--restore` wieder her. Details: [docs/INSTALL.md](docs/INSTALL.md).

### Update und Deinstallation

**Updates** (ab 0.4.0): Etwa 90 Sekunden nach dem Start und danach stündlich prüft ZeroG die offiziellen GitHub Releases. Eine neue Version erscheint unten rechts im Panel als „Neue Version verfügbar“ mit **Jetzt aktualisieren**, **Später erinnern** und **Änderungsprotokoll anzeigen**; Sie können auch von Hand prüfen, über die Seitenleiste → Update-Center oder über Einstellungen → Updates. Im Fenster von Antigravity erscheint eine neue Version als Schaltfläche in der Titelleiste, mit einer Update-Karte, die sich einmal von selbst öffnet: beide Versionen, das Veröffentlichungsdatum, die Neuerungen in Ihrer Oberflächensprache, ob das Paket signiert ist und wie groß es ist. Nach **Jetzt aktualisieren** zeigt die Karte den Gesamtfortschritt und die vier Schritte (Herunterladen, Prüfen, Installieren, Neustart) und die Schaltfläche in der Titelleiste einen Fortschrittsring; **Später** blendet sie für einen Tag aus, **Diese Version überspringen** bietet diese Version nicht mehr an. Ein Update lädt herunter → prüft SHA-256 und die Ed25519-Signatur → sichert → installiert neben der laufenden Version → startet nur den ZeroG-Dienst neu. Lässt sich die neue Version nicht laden, stürzt sie beim Start ab oder besteht sie ihre eigenen Prüfungen nicht, kehrt die vorherige Version automatisch zurück. Die vorherige Version bleibt erhalten, bis sich das nächste Update selbst bestätigt hat, und Einstellungen → Updates → **Auf v… zurücksetzen** wechselt zu ihr zurück (Ihre Daten bleiben, wie sie sind). Die vollständige Sicherung in `~/.zerog/backups` bleibt ebenfalls erhalten; so installieren Sie sie neu:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -Restore
```

```sh
./install.sh --restore
```

0.3.x hat keinen integrierten Updater: Installieren Sie 0.4.0 einmal wie oben beschrieben. Wie Updates funktionieren, alle Einstellungen und was bei Fehlern passiert: [docs/UPDATE.md](docs/UPDATE.md).

**Deinstallation** (im entpackten Release-Ordner ausführen):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\uninstall.ps1               # Windows: Einstellungen und Daten von ZeroG behalten
powershell -NoProfile -ExecutionPolicy Bypass -File .\uninstall.ps1 -RemoveData   # Windows: auch diese löschen
```

```sh
./uninstall.sh                     # macOS / Linux: Einstellungen und Daten von ZeroG behalten
./uninstall.sh --remove-data       # macOS / Linux: auch diese löschen
./uninstall.sh --target windows    # WSL2: die auf der Windows-Seite installierte Kopie entfernen
```

Die Deinstallation verschiebt den Plugin-Ordner nach `~/.zerog/backups` (mit `--restore` zurückzuholen), stellt von ZeroG geänderte Antigravity-Verknüpfungen wieder her (Windows), entfernt den von ZeroG erstellten Starter (macOS) und löscht die für den Kontowechsel mit einem Klick gespeicherten Anmeldungen (`zerog-agy:*` in der Windows-Anmeldeinformationsverwaltung; Einträge des Dienstes `zerog-agy` im macOS-Schlüsselbund oder im Linux-Schlüsselring; `~/.zerog/vault`, wo es keinen Schlüsselring gibt); außerdem schließt sie das Infobereich-Symbol und entfernt die Befehlszeilen-Starter in `~/.zerog/bin`. Sie **berührt nie** die Konversationen von Antigravity, `config.json`, die Anmeldung von Antigravity selbst oder andere Plugins. Mit Homebrew: `brew uninstall --cask zerog-agy-toolkit`; beim `.deb` führt jeder Benutzer zuerst `zerog-agy-uninstall` aus. Details: [docs/UNINSTALL.md](docs/UNINSTALL.md).

## Kompatibilität

| System | Status | Hinweise |
|---|---|---|
| Windows 11 x64 | **Verifiziert** | Von den Maintainern täglich mit Antigravity 2.38.0 genutzt; in CI getestet |
| Windows 10 x64 | **CI** | Runner mit Windows Server 2022 |
| macOS 11+ Apple Silicon | **CI** | Installationsprogramm, Updater und Dienst in CI getestet; noch nicht mit Antigravity auf einem Mac ausgeführt |
| macOS 11+ Intel | Experimentell | Kein Intel-Runner in CI |
| Ubuntu 22.04 / 24.04 x64 | **CI** | Noch nicht mit Antigravity für Linux ausgeführt |
| Andere Linux-Systeme, ARM | Experimentell | |
| WSL2 | Experimentell | Szenarioerkennung und `--target` implementiert, noch nicht auf einem WSL2-Rechner getestet |

**Verifiziert** = von den Maintainern mit einem echten Antigravity genutzt; **CI** = Installationsprogramm, In-App-Updates (Ende-zu-Ende) und der ZeroG-Dienst werden bei jeder Änderung in GitHub Actions auf diesem System getestet; **Experimentell** = implementiert, ungetestet. Der Kontowechsel mit einem Klick ist unter Windows verifiziert und unter macOS und Linux experimentell (mit Testattrappen geprüft, noch nicht mit einem echten Antigravity); für den erweiterten Modus gibt es unter macOS einen Neustart mit einem Klick, den Starter „Antigravity (ZeroG)“ und einen optionalen Neustart beim Kaltstart, unter Linux einen Neustart mit einem Klick und einen XDG-Starter `.desktop` – beides noch nicht mit einem echten Antigravity ausgeführt. Die vollständige Tabelle nach Funktion und System: [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md).

## Konfiguration

Alles befindet sich auf der Seite **Einstellungen** von ZeroG: über alle Abschnitte durchsuchbar; ein Import listet auf, was er ändern wird; bevor etwas überschrieben wird, wird eine Kopie aufbewahrt (die letzten 10).

| Einstellung | Standard | |
|---|---|---|
| Darstellung | Wie das System | Design, Animationen, Dichte, Oberflächensprache (folgt standardmäßig der Anzeigesprache des Systems; Englisch, wenn ZeroG sie nicht hat) |
| Übersetzung der Antigravity-Oberfläche | Ein | In die Oberflächensprache von ZeroG (12 eingebaut); wie die Fensterkomponenten erfordert sie, dass Antigravity mit dem Debugging-Port gestartet wird; unter Windows ein Neustart nach der Installation |
| Native Oberfläche (erweiterter Modus) | Aus | Erfordert, dass Antigravity mit `--remote-debugging-port=0` gestartet wird: Neustart mit einem Klick, Parameter in der Verknüpfung (Windows), der Starter „Antigravity (ZeroG)“ oder der Neustart beim Kaltstart (aus) unter macOS, ein `.desktop`-Starter unter Linux oder von Hand; ein Schalter pro Fensterkomponente, Theme-Vorlagen und eigenes CSS |
| Netzwerk & Proxy | Aus | Eigenständiger Proxy (http / https / socks5 / socks5h, auch mit Zugangsdaten), Erkennung lokaler Ports, Verbindungstest, erzwungenes HTTP/1.1, Neustart über den Proxy oder Eintrag in den Starter |
| KI & externe Modelle | Aus | Eigene Modellanbieter und Schlüssel (bleiben auf diesem Computer), Übersetzung des Denkprozesses, Titelübersetzung, `Tab`-Vervollständigung, Prompt-Optimierung, externe Subagenten |
| Agentenregeln | Aus | Zwischenstände, effizientes Suchen und Lesen |
| Kostenschätzungen | Integrierte offizielle Preise | Preisbasis, eigene Preistabelle, 16 Währungen und Kurse (selbst eingegeben oder auf Wunsch EZB-Referenzkurse) |
| Datenschutz & Daten | Lokal | Lokaler Suchindex, Nutzung über Geräte und Synchronisierung der Einstellungen (aus), Nutzung der `agy`-CLI und von Sicherheits-Prechecks, Nutzung von SSH-Hosts (dort ist kein ZeroG nötig), Übertragung der Anmeldung nach WSL2 |
| Updates | Automatisch, Stabil, 1 Stunde | Kanal (Stabil / Beta), Intervall, vor dem Herunterladen fragen, nach dem Download installieren (aus), bei Fehlern zurücksetzen (an), Update-Verlauf |
| Diagnose | — | Verbindungsprüfungen, Kompatibilitätsprüfung, Leistung, Diagnose-Export (keine Konversationen, Prompts, E-Mail-Adressen oder Zugangsdaten) |

Speicherorte: das Plugin in `~/.gemini/config/plugins/zerog`; Einstellungen und Daten von ZeroG in `~/.gemini/antigravity/sidecar_data/zerog`; Sicherungen, Update-Downloads und der Zustand des erweiterten Modus in `~/.zerog`.

## Architektur

```mermaid
flowchart LR
  subgraph AG["Google Antigravity"]
    LS["Sprachserver<br>(Connect RPC)"]
    WIN["Antigravity-Fenster"]
    SC["Sidecar-Host"]
  end
  subgraph Z["ZeroG-Plugin (zerog)"]
    BOOT["Boot-Loader<br>sidecars/hub/main.mjs"]
    APP["Aktive Version<br>app/{Version}/server.mjs"]
    UI["ZeroG-Panel<br>React 19"]
    MCPAPP["Eintrag in der linken Seitenleiste<br>MCP App"]
    NAT["Fensterkomponenten<br>(erweiterter Modus)"]
    UPD["Updater"]
  end
  GH["GitHub Releases"]
  SC -->|startet| BOOT -->|active.json| APP
  APP -->|Nur-Lese-Abfragen| LS
  APP --> UI
  MCPAPP -->|lokales Token| APP
  APP -->|CDP, Loopback| NAT --> WIN
  UPD -->|SHA-256 / Ed25519| GH
  UPD -->|neuer Versions-Slot + Sidecar-Neustart| SC
```

- **Dienst**: TypeScript auf Node.js 22.13+ (gestartet mit der in Antigravity mitgelieferten Laufzeit), lauscht nur auf `127.0.0.1`, jede Anfrage trägt das Token des Hosts; Host-Daten werden mit toleranten zod-Schemas geprüft, API-Änderungen werden auf der Diagnoseseite gemeldet.
- **Oberfläche**: React 19, Vite, schlichte SVG-Diagramme, Design-Tokens, 18 Sprachen (die Typprüfung hält die Schlüssel aller Sprachen identisch).
- **Erweiterter Modus**: Komponenten werden über den eigenen Debugging-Port von Antigravity in einer isolierten Welt platziert; die Selektoren für die Oberfläche von Antigravity liegen in `src/shared/host-anchors.ts`.
- **Versions-Slots**: Jede Version liegt in `sidecars/hub/app/<version>/`, und der Boot-Loader startet die in `active.json` genannte; eine neue Version ist auf Probe, bis sie sich selbst bestätigt, andernfalls kehrt die vorherige zurück.
- **Plattformadapter** (`src/platform/`): Systemerkennung, Pfade, freier Speicherplatz und Neustart des ZeroG-Dienstes an einer Stelle.

Aufbau: `src/host` (Host-Adapter) · `src/core` (Nutzung, Kontext, Kontingent, Projekte) · `src/agents` (Aufgabenzentrale) · `src/native` (erweiterter Modus) · `src/update` (Updater) · `src/platform` (Plattformadapter) · `src/installer` (Installationsprogramm) · `src/server` (HTTP-Dienst und Speicherung) · `src/cli` (Befehlszeile, MCP und MCP App) · `ui/src` (Oberfläche) · `tests` (vitest).

## Datenschutz und Sicherheit

- Läuft nur auf Ihrem Computer, **keine Telemetrie**; weder Chatverlauf noch Quellcode noch Kontodaten werden hochgeladen.
- Standardmäßig ist nur eine Art von Netzwerkzugriff aktiv: Update-Prüfungen (die öffentliche Release-Liste und die Release-Dateien auf GitHub; abschaltbar). Alles andere geschieht nur, wenn Sie es einschalten oder anklicken: `api.frankfurter.dev`, wenn Sie Wechselkurse anfordern (nur Währungscodes); sobald Sie einen Modellanbieter eingerichtet und eine KI-Funktion eingeschaltet haben, geht der Text, den sie bearbeitet, an den Endpunkt, den Sie eingegeben haben; der Verbindungstest des Proxys; externe Subagenten, bei denen Ihre eigene Codex CLI / Claude Code CLI selbst ins Netz geht; Hintergrundabfragen, bei denen der Antigravity-Desktopdienst (ersatzweise `agy`) als Antigravitys eigener Client das Kontingent anderer Konten liest; Anmeldungsübertragung per SSH, Fernabfrage und Synchronisierung der Einstellungen, bei denen sich Ihr eigenes `ssh` mit dem Host verbindet, den Sie angegeben haben.
- Updates kommen ausschließlich aus den GitHub Releases dieses Repositorys: per SHA-256 und Ed25519-Signatur geprüft (ein Release ohne gültige Signatur wird nie installiert), Downgrades werden abgelehnt, strikt entpackt (kein Path Traversal, keine Links, keine Kompressionsbomben), in einen eigenen Versionsordner installiert, nie wird ein Skript aus einem Paket ausgeführt, automatisches Rollback bei Fehlern.
- Der eigene Dienst von ZeroG lauscht nur auf `127.0.0.1` und verlangt im Plugin-Modus für jede Anfrage das Token des Hosts oder das lokale Token (siehe unten); Protokolle werden geschwärzt (Tokens, Schlüssel, E-Mail-Adressen); Dateien werden atomar mit Modus 0600 geschrieben. API-Schlüssel und Proxy-Zugangsdaten bleiben auf diesem Computer, außerhalb von Protokollen, Exporten, Diagnosedaten und geräteübergreifender Synchronisierung.
- Standardmäßig nur lesend gegenüber Antigravity; geschrieben wird nur bei Aktionen, die Sie bestätigen (einen Agenten stoppen, markieren / archivieren / abzweigen, einen Prompt einfügen, erweiterter Modus, Konten wechseln, Agentenregeln), und beim automatischen Wechsel, wenn Sie ihn einschalten. ZeroG gibt nie etwas in Ihrem Namen frei.
- Für den Kontowechsel gespeicherte Anmeldungen bleiben im Anmeldeinformationsspeicher des Systems (Windows-Anmeldeinformationsverwaltung, Anmeldeschlüsselbund von macOS, Secret Service unter Linux); unter Linux ohne Schlüsselring sind es Dateien, die nur Sie lesen können (`~/.zerog/vault`). Für Hintergrundabfragen läuft der Desktopdienst oder `agy` in einem temporären Ordner, der nur die Anmeldung dieses Kontos enthält und danach gelöscht wird; ZeroG hält kein OAuth-Geheimnis und kontaktiert Google nicht selbst.
- Befehlszeile, MCP-Server, der Eintrag in der linken Seitenleiste und das Infobereich-Symbol erreichen ZeroG auf `127.0.0.1` mit dem lokalen Token aus `~/.zerog/endpoint.json`: Nur Sie können die Datei lesen, sie ist bei jedem Start neu und wird beim Beenden entfernt. Ein Programm auf diesem Computer, das sie lesen kann, kann jede API-Route von ZeroG aufrufen, auch den Kontowechsel; nur der MCP-Server ist schreibgeschützt.
- Die Übertragung der Anmeldung auf SSH-Hosts und nach WSL2 läuft nur über die Standardeingabe, nie über eine Befehlszeile, weder hier noch dort; SSH nutzt nur Schlüssel oder ssh-agent (nie eine Passwortabfrage; unbekannte Host-Schlüssel werden abgelehnt). Jede Aktion braucht eine Bestätigung; das lokale Protokoll `~/.zerog/ssh-sync.json` enthält nie die Anmeldung.
- Der Debugging-Port des erweiterten Modus lauscht nur lokal, und Webseiten können sich nicht mit ihm verbinden, andere Programme auf dem Computer aber schon; schalten Sie ihn nur ein, wenn Sie der Software auf Ihrem Computer vertrauen. Unter Windows fügt die standardmäßig eingeschaltete Übersetzung der Antigravity-Oberfläche diesen Port selbst zu den Verknüpfungen von Antigravity hinzu, wenn es für die Oberflächensprache eine eingebaute Übersetzung gibt; wenn Sie das nicht möchten, schalten Sie die Übersetzung unter Einstellungen → Native Oberfläche aus.

Das vollständige Audit: [docs/security.en.md](docs/security.en.md). Eine Sicherheitslücke melden: [SECURITY.md](SECURITY.md).

## FAQ

**Ist ZeroG ein offizielles Google-Produkt?**
Nein. ZeroG ist ein unabhängiges Open-Source-Projekt, das weder mit Google verbunden ist noch von Google unterstützt wird.

**Lädt es meine Daten hoch?**
Nein. Keine Telemetrie, keine Server. Standardmäßig prüft es nur auf Updates (abschaltbar); Wechselkurse, KI-Helfer, der Proxy-Test, Hintergrundabfragen mit Antigravity und die SSH-Synchronisierung gehen nur online, wenn Sie sie einschalten oder anklicken, und KI-Anfragen gehen nur an den Modellanbieter, den Sie eingerichtet haben.

**Verändert es Antigravity?**
Es ändert nie den Installationsordner von Antigravity, `config.json` oder Konversationen; die Anmeldung ändert sich nur, wenn Sie das Konto wechseln (oder den automatischen Wechsel eingeschaltet haben). Fensterkomponenten werden nur im erweiterten Modus in die Seite eingefügt und verschwinden, wenn sie ausgeschaltet werden.

**Startet ein Update Antigravity neu?**
Nein. ZeroG bittet Antigravity, nur den eigenen Sidecar von ZeroG neu zu starten; das Fenster von Antigravity und laufende Agenten sind nicht betroffen.

**Wie aktualisiere ich von 0.3.x?**
0.3.x hat keinen integrierten Updater: Installieren Sie einmal eine aktuelle Version mit einem [Paket](#option-1-paket-herunterladen-am-einfachsten) oder über die [Befehlszeile](#option-3-befehlszeile); spätere Versionen werden in der App angeboten.

**Funktioniert es unter macOS und Linux?**
Es lässt sich dort installieren und ausführen, Installationsprogramm und Updater werden in CI getestet, und der erweiterte Modus ist auf beiden Systemen einen Klick entfernt; es wurde dort aber noch nicht mit einem echten Antigravity genutzt, und der Kontowechsel mit einem Klick ist dort experimentell. Siehe [Kompatibilität](docs/COMPATIBILITY.md) – Rückmeldungen sind willkommen.

**Warum sind Kosten als „Schätzung“ markiert?**
Antigravity meldet keine Kosten. ZeroG berechnet sie aus den veröffentlichten Preisen der Anbieter und den tatsächlichen Token-Zahlen und nennt Preisquelle und Berechnungsgrundlage.

**Etwas ist schiefgelaufen – was nun?**
Lesen Sie [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) und eröffnen Sie dann ein [Issue](https://github.com/swttttt/ZeroG-AGY-Toolkit/issues) mit der passenden Vorlage; hängen Sie den Export aus Einstellungen → Diagnose → Diagnose exportieren an.

## Roadmap

Als Nächstes: mit Antigravity unter macOS, Linux und WSL2 ausführen (einschließlich Kontowechsel und erweitertem Modus) und als verifiziert markieren, mit neuen Antigravity-Versionen Schritt halten, Durchsicht der Übersetzungen durch Muttersprachler. In Überlegung: Automatisierungsregeln, ein Netzwerk-Diagnosebericht, lokale Wochenberichte. Alles Weitere: [ROADMAP.md](ROADMAP.md).

## Mitwirken

Beiträge sind willkommen! Bitte lesen Sie zuerst [CONTRIBUTING.md](CONTRIBUTING.md) und den [Verhaltenskodex](CODE_OF_CONDUCT.md).

```sh
pnpm install --frozen-lockfile
pnpm dev      # API 127.0.0.1:47810 + Oberfläche 127.0.0.1:47811 (Nur-Lese-Verbindung zu Ihrem Antigravity)
pnpm check    # Lint + Typprüfung + Tests + Build + Smoke-Test
pnpm e2e      # End-to-End-Test des Updates
```

## Lizenz

[MIT](LICENSE) © Mitwirkende von ZeroG-AGY-Toolkit

## Danksagungen

- [Google Antigravity](https://antigravity.google/) – das, was ZeroG erweitert. Google und Antigravity sind Marken der Google LLC; ZeroG steht in keiner Verbindung zu Google.
- [agy-powertools](https://github.com/WhiteBr1ck/agy-powertools) – die Struktur dieser README und ihres Installationsabschnitts ist davon inspiriert (weder Code noch Befehle noch Assets daraus werden verwendet).
- Open-Source-Abhängigkeiten: [React](https://react.dev/), [Vite](https://vite.dev/), [esbuild](https://esbuild.github.io/), [zod](https://zod.dev/), [Lucide](https://lucide.dev/), [Vitest](https://vitest.dev/), [TypeScript](https://www.typescriptlang.org/), [pnpm](https://pnpm.io/).
- Badges von [Shields.io](https://shields.io/); der Verhaltenskodex ist vom [Contributor Covenant](https://www.contributor-covenant.org/) inspiriert.
