[简体中文](README.md) | [繁體中文](README.zh-TW.md) | [English](README.en.md) | **Français** | [日本語](README.ja.md) | [한국어](README.ko.md) | [Deutsch](README.de.md) | [Español](README.es.md) | [Русский](README.ru.md) | [Tiếng Việt](README.vi.md) | [Português (BR)](README.pt-BR.md) | [Türkçe](README.tr.md) | [ไทย](README.th.md)

<p align="center">
  <img src="assets/Logo.svg" width="88" alt="Logo ZeroG">
</p>

<p align="center">
  <img src="assets/README-Banner.png" alt="ZeroG-AGY-Toolkit — Zero Gravity. Maximum Productivity.">
</p>

<h1 align="center">ZeroG-AGY-Toolkit</h1>

<p align="center"><b>Zero Gravity. Maximum Productivity.</b></p>

<p align="center">
Une boîte à outils premium et local-first pour enrichir Google Antigravity.<br>
Quota, consommation de tokens, contexte, sessions, tâches des agents natifs, comptes et projets réunis dans un seul panneau — et, si vous le souhaitez, directement dans la fenêtre d’Antigravity.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/github/license/swttttt/ZeroG-AGY-Toolkit?style=flat-square" alt="License"></a>
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/releases/latest"><img src="https://img.shields.io/github/v/release/swttttt/ZeroG-AGY-Toolkit?sort=semver&style=flat-square" alt="Latest release"></a>
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/stargazers"><img src="https://img.shields.io/github/stars/swttttt/ZeroG-AGY-Toolkit?style=flat-square" alt="Stars"></a>
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/network/members"><img src="https://img.shields.io/github/forks/swttttt/ZeroG-AGY-Toolkit?style=flat-square" alt="Forks"></a>
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/issues"><img src="https://img.shields.io/github/issues/swttttt/ZeroG-AGY-Toolkit?style=flat-square" alt="Issues"></a>
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/pulls"><img src="https://img.shields.io/github/issues-pr/swttttt/ZeroG-AGY-Toolkit?style=flat-square" alt="Pull requests"></a>
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/swttttt/ZeroG-AGY-Toolkit/ci.yml?branch=main&label=CI&style=flat-square" alt="CI"></a>
  <a href="docs/COMPATIBILITY.md"><img src="https://img.shields.io/badge/platforms-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20WSL2-6d70f5?style=flat-square" alt="Platforms"></a>
</p>

---

## Captures d’écran

Chaque capture montre le vrai ZeroG avec de vraies données Antigravity ; les comptes, projets, titres de conversations, chemins et messages de commit sont floutés.

![Centre de contrôle](screenshots/en/dashboard.png)

| | |
|---|---|
| ![Utilisation](screenshots/en/usage.png)<br>**Utilisation** : tokens, cache, latence et estimations de coût | ![Contexte](screenshots/en/context.png)<br>**Contexte** : structure de la fenêtre, croissance et santé |
| ![Quota](screenshots/en/quota.png)<br>**Quota** : ce qui reste, rythme, prévision d’épuisement | ![Sessions](screenshots/en/sessions.png)<br>**Sessions** : rechercher, organiser, créer des branches et exporter |
| ![Centre des tâches](screenshots/en/tasks.png)<br>**Centre des tâches** : agents natifs, plans et appels d’outils | ![Comptes](screenshots/en/accounts.png)<br>**Comptes** : forfait, diagnostic, changement en un clic |
| ![Projets](screenshots/en/projects.png)<br>**Projets** : conversations, tokens, chronologie des commits Git | ![Prompts](screenshots/en/prompts.png)<br>**Prompts** : modèles par scénario et historique des prompts |
| ![Apparence](screenshots/en/appearance.png)<br>**Apparence** : thème, animations, densité, langue | ![Interface native](screenshots/en/native-ui.png)<br>**Interface native** : composants dans la fenêtre d’Antigravity |

## Effets Zero-G

Le côté joli n’est qu’un bonus : chaque lumière surveille l’agent à votre place. Inutile de revenir lire le journal ; un coup d’œil au champ de saisie et à la barre latérale suffit pour savoir ce qu’il fait et s’il vous attend.

![Pendant que l’agent travaille, une comète fait le tour du champ de saisie et de sa ligne dans la barre latérale, l’orbe sous le champ change de forme à chaque étape, et tout passe à l’ambre quand il attend une approbation](assets/showcase/en/running.gif)

- **Lumière de comète** : Pendant que l’agent travaille, une comète longe le bord du champ de saisie et la ligne de la conversation dans la barre latérale s’allume avec elle, avec la durée d’exécution et l’avancement du plan. La lumière reste sur le bord et juste à l’extérieur, jamais sur ce que vous tapez.
- **L’ambre, c’est votre tour** : Quand l’agent s’arrête sur une étape qui demande votre approbation, la lumière et le minuteur passent à l’ambre et le bord respire lentement. Avec plusieurs conversations en cours, celle qui vous attend se repère d’un coup d’œil.
- **Orbe de phase** : Neuf particules sous le champ de saisie, qui prennent une forme différente pour chaque type d’étape, à côté du fichier lu ou de la commande lancée.

<p align="center">
  <img src="assets/showcase/en/phase-orb.gif" width="600" alt="Les neuf formes de l’orbe de phase : réflexion, lecture, recherche, modification, exécution d’une commande, navigation, appel MCP, mise à jour du plan, en attente de vous">
</p>
<p align="center"><sub>Les neuf formes agrandies 6 fois ; le petit orbe sous chacune est sa taille réelle sous le champ de saisie (16 px).</sub></p>

| ![Cinq palettes](assets/showcase/en/palettes.gif) | ![Halo de quota](assets/showcase/en/quota-halo.gif) |
|---|---|
| **Cinq palettes, trois intensités** : Orbite, Aurore, Lagon, Encre ou la couleur du thème d’Antigravity ; Léger, Standard ou Marqué, à une vitesse de 50 à 200 %. | **Halo de quota** : Le fin trait le long du champ de saisie indique ce qui reste du quota du modèle choisi (il laisse la place à la comète pendant que l’agent travaille). Il raccourcit depuis le milieu du bord supérieur vers les deux côtés, se réchauffe sous la moitié et vire au rouge quand il ne reste presque plus rien. Il peut aussi afficher deux anneaux : la fenêtre de quota la plus courte à l’intérieur, la plus longue à l’extérieur. |

Ces effets font partie du mode avancé : une fois le mode avancé activé, ils sont tous actifs, et chacun se désactive séparément dans Réglages → Interface native. Si votre système demande de réduire les animations, la comète s’arrête et le bord garde une teinte fixe ; quand la fenêtre d’Antigravity est réduite, l’animation se met en pause.

<sub>Les GIF sont des enregistrements du code de ZeroG qui tourne dans la fenêtre, rendu en direct ; la fenêtre d’Antigravity autour est une reconstitution simplifiée, et les titres de conversation, fichiers et commandes sont des exemples.</sub>

## Fonctionnalités

### Le panneau ZeroG (dans le volet auxiliaire d’Antigravity)

| Page | Ce qu’elle affiche |
|---|---|
| Centre de contrôle | Connexion, compte et forfait, modèle actuel, sessions en cours, quota restant et comptes à rebours avant réinitialisation, tokens du jour et sur 7/30 jours, taux de succès du cache, délai avant le premier token et vitesse de sortie, tendance d’utilisation, carte d’activité, répartition par modèle ; les cartes peuvent être réordonnées et masquées |
| Utilisation | Tokens d’entrée / de sortie / de raisonnement / de cache, de l’heure à l’année ; filtres croisés par modèle, session, projet et compte ; liste des requêtes appel par appel (nouvelles tentatives, pertes de cache et compactages signalés) ; estimations de coût à partir des prix officiels intégrés, en 16 devises ; export CSV / JSON ; usage sur plusieurs appareils en option |
| Contexte | Occupation de la fenêtre, structure selon les catégories propres à Antigravity, courbe de croissance, messages les plus lourds, santé, tours restants (avec leur base de calcul) |
| Quota | Chaque fenêtre de chaque groupe de quota avec le temps restant avant réinitialisation, historique, prévision d’épuisement d’après le rythme récent, alertes de quota bas |
| Sessions | Recherche officielle d’Antigravity plus un index plein texte local, filtres, favoris / épingler / archiver, étiquettes et groupes, branche à partir de n’importe quel tour, export Markdown / JSON, actions groupées |
| Centre des tâches | Agents et sous-agents natifs en cours, en attente d’approbation ou inactifs ; chronologie parallèle ; le plan rédigé par l’agent ; chronologie des appels d’outils et raisons des échecs ; MCP et tâches en arrière-plan ; arrêt via l’API officielle après confirmation |
| Comptes | Compte actuel, comptes déjà vus avec leur dernier relevé de quota, notes et groupes, diagnostic ; **changement de compte en un clic** (Windows ; expérimental sous macOS et Linux) ; relevé en arrière-plan du quota des comptes non connectés via la CLI officielle d’Antigravity, `agy` (désactivé par défaut) ; quand le compte connecté arrive à court, une suggestion ou une bascule automatique vers le compte enregistré qui a le plus de quota restant ; un proxy par compte ; connexion sur les hôtes SSH |
| Instances | Plusieurs fenêtres d’Antigravity côte à côte, chacune avec son propre dossier de données (`--user-data-dir`), son nom, le dossier à ouvrir, son proxy et des arguments supplémentaires ; toutes partagent une seule connexion Google, elles séparent donc des projets et des réglages, pas des comptes |
| Projets | Par espace de travail : conversations, tokens, coût estimé, commits Git et nombres de lignes, chronologie d’activité |
| Prompts | 10 modèles de scénarios intégrés, vos propres modèles, `{{variables}}`, modèles par projet, historique des prompts ; insérés dans la zone de saisie, jamais envoyés à votre place |
| Centre de mises à jour | Recherche les nouvelles versions sur GitHub Releases, mise à jour en un clic, progression, historique des mises à jour, retour arrière |
| Réglages | 18 langues d’interface, thème, animations, densité, icône dans la zone de notification / barre des menus, interface native, règles de l’agent, ligne de commande et MCP, prix et devises, confidentialité, mises à jour, diagnostic, import / export des réglages et copies de sauvegarde |

`Ctrl/⌘ + K` ouvre la palette de commandes depuis n’importe où.

### Dans la fenêtre d’Antigravity (mode avancé)

Chaque élément a son propre interrupteur, se désactive de lui-même en cas d’erreur et disparaît une fois désactivé :

- **Zone de saisie** : batterie et carte de quota, alertes de contexte ; le **halo de quota** trace le quota restant le long du bord de la zone de saisie.
- **Sections du panneau d’aperçu** : la tâche en cours, le plan et un suivi étape par étape, le contexte, l’usage des sous-agents.
- **Statistiques de conversation** : branche Git et modifications, tours / tokens / coût / vitesse de cette conversation, un graphique de vitesse.
- **Chiffres sous chaque réponse** : modèle, tokens, succès de cache, coût estimé, répartition du cache de chaque appel.
- **État d’exécution dans la barre latérale** et **animations d’exécution** : minuteur, progression du plan, attente d’approbation, effets de comète et d’orbe de particules (trois intensités, cinq palettes).
- **Palette de commandes dans la fenêtre** (`Ctrl/⌘ + Shift + K`), quota dans le menu des modèles, actions rapides et usage du jour dans la barre de titre, nombre de non-lus dans le titre de la fenêtre.
- **Export de conversation** (Markdown / JSON, avec les appels d’outils et le raisonnement si vous le souhaitez), **menu contextuel des fichiers**, **longs collages enregistrés en fichiers**, sélecteur de polices locales, raccourcis personnalisés, **traduction de l’interface d’Antigravity** (12 langues) avec un dictionnaire personnalisé.

### Règles de l’agent (désactivées par défaut)

Deux habitudes de travail pour les agents d’Antigravity : « Points d’étape » et « Recherche et lecture efficaces ». Elles sont écrites, comme le décrit la documentation d’Antigravity, dans `rules/` du dossier de plugin propre à ZeroG, et supprimées une fois désactivées ; les requêtes et approbations d’Antigravity restent intactes.

### Ligne de commande et MCP

Pendant que ZeroG tourne, la commande `zerog` dans un terminal affiche l’état, le quota, les comptes, l’utilisation et les tâches en cours (`status`, `quota`, `accounts`, `usage`, `tasks`, chacune avec `--json`), et `zerog switch <compte> --yes` change de compte ; le serveur MCP en lecture seule `zerog-mcp` fournit les mêmes données aux autres agents de code et ne peut rien modifier. Les lanceurs se trouvent dans `~/.zerog/bin` (écrits par le ZeroG installé quand Antigravity le démarre) ; Réglages → Agent → Ligne de commande et MCP affiche leurs chemins et une configuration MCP à copier. ZeroG ne modifie jamais la configuration MCP d’Antigravity ni d’aucun autre programme.

## Pourquoi ZeroG

- **Antigravity uniquement** : aucun autre agent ni aucune autre plateforme de modèles ; chaque chiffre provient de l’API et des fichiers locaux d’Antigravity lui-même.
- **Des données fiables** : chaque nombre indique sa provenance — **Officiel** (renvoyé par le serveur de langage), **Journal** (extrait des journaux locaux), **Estimation** (avec sa base de calcul et sa fourchette). Aucun token, quota, coût ni avancement inventé.
- **Local d’abord, sans télémétrie** : aucun historique de chat, code source ni donnée de compte ne quitte votre ordinateur.
- **Ne casse jamais l’hôte** : les composants de fenêtre se désactivent d’eux-mêmes en cas d’erreur ; le dossier d’installation d’Antigravity, `config.json` et les conversations ne sont jamais modifiés, et la connexion ne change que lors d’un changement de compte (fait par vous, ou par la bascule automatique que vous avez activée).
- **Mises à jour automatiques sûres** : uniquement depuis les GitHub Releases officielles, vérification SHA-256 et de la signature Ed25519 (une version sans signature valide n’est jamais installée), installation à côté de la version en cours, retour arrière automatique en cas d’échec ; ne ferme jamais Antigravity ni un agent en cours d’exécution.
- **Léger** : le service d’arrière-plan utilise environ 0,1 % d’un cœur au repos et 60–90 Mo de mémoire ; les composants de fenêtre s’affichent en environ 1,6 ms ([mesures](docs/performance.md)).
- **18 langues** : 简体中文, 繁體中文, English, 日本語, 한국어, Español, Français, Deutsch, Português (Brasil), Русский, Italiano, Tiếng Việt, Türkçe, Polski, Čeština, العربية (mise en page de droite à gauche), Bahasa Indonesia, ไทย — dans le panneau et dans les composants de ZeroG dans la fenêtre d’Antigravity, avec la langue du système par défaut. L’interface propre d’Antigravity (mode avancé) a une traduction intégrée en 12 langues : 简体中文, 繁體中文, 日本語, 한국어, Español, Français, Deutsch, Português (Brasil), Русский, Tiếng Việt, Türkçe, ไทย ; les nouveaux textes d’interface de chaque version d’Antigravity sont ajoutés aux 12.

## Installation et désinstallation

En plus des deux méthodes ci-dessous, il existe des paquets : un `…-windows-setup.exe` pour Windows, un `.dmg` pour macOS, un `.deb` pour Debian / Ubuntu (`sudo apt install`, puis chaque utilisateur lance `zerog-agy-install`), un cask Homebrew, et `Install ZeroG.cmd` / `Install ZeroG.command` à double-cliquer dans le zip. Tous lancent le même installateur ; leur utilisation et ce que le système demande à la première ouverture : [docs/INSTALL.md](docs/INSTALL.md#packages).

### Prérequis

> - **Antigravity** 2.38 ou ultérieur, lancé au moins une fois (vérifié avec la 2.38.0).
> - **Windows** 10 / 11 (x64) ; **macOS** 11+ (Apple Silicon, Intel) ; **Linux** : Ubuntu 22.04 / 24.04 LTS testés en CI, autres distributions expérimentales ; **WSL2** : expérimental, ZeroG s’installe du côté où tourne Antigravity.
> - **Node.js** : inutile pour le paquet publié — sans Node.js 22.13+, l’installateur utilise le runtime fourni avec Antigravity (en lecture seule, jamais modifié). Compiler depuis les sources nécessite Node.js 22.13+ et pnpm.
> - **Pas de** `npm install` (paquet publié), **pas de** droits administrateur / root.
> - **Réseau** : uniquement pour le téléchargement ; ZeroG lui-même fonctionne hors ligne, et sa recherche de mises à jour contacte `api.github.com` (désactivable).
> - Sous Linux, `unzip` (ou tout autre outil d’archives) pour décompresser.
>
> Niveau de test de chaque système : [Compatibilité](#compatibilité).

### Option 1 : laisser votre agent l’installer (recommandé)

Envoyez ceci à l’agent d’Antigravity (ou à tout agent de code local que vous utilisez) :

```text
Installez (ou mettez à jour) ZeroG-AGY-Toolkit, le plugin pour Google Antigravity, sur cet ordinateur.
Suivez exactement https://github.com/swttttt/ZeroG-AGY-Toolkit/blob/main/docs/INSTALL_AGENT.md :
1. Lisez d’abord le README de ZeroG et ce guide.
2. Vérifiez le système d’exploitation, s’il s’agit de WSL, et si le dossier de profil d’Antigravity existe.
3. Vérifiez les dépendances (Node.js est facultatif, Linux a besoin de unzip) ; n’installez rien vous-même.
4. Récupérez la dernière version stable uniquement depuis github.com/swttttt/ZeroG-AGY-Toolkit/releases.
5. Vérifiez le SHA-256 du zip avec SHA256SUMS.txt ; en cas de différence, arrêtez-vous et prévenez-moi.
6. Lancez d’abord l’installateur fourni dans le paquet avec --doctor (-Doctor sous Windows), puis installez.
7. Conservez mes réglages ZeroG, mes comptes enregistrés, mon historique de conversations et mes autres plugins.
8. Ne modifiez ni les fichiers programme ni les réglages d’Antigravity ; ne fermez ni ne redémarrez Antigravity ou les agents en cours.
9. Ne redirigez jamais un téléchargement vers un shell ; n’utilisez jamais de droits administrateur.
10. Relancez ensuite le doctor pour vérifier la version et que le plugin se charge.
11. Indiquez-moi la version installée, la version remplacée, l’emplacement de la sauvegarde et ce qu’il me reste à faire (activer le plugin dans Customizations, ou redémarrer le sidecar ZeroG).
```

Toutes les règles à suivre par l’agent et la commande de chaque étape : [docs/INSTALL_AGENT.md](docs/INSTALL_AGENT.md).

### Option 2 : ligne de commande

**Windows (PowerShell)** — télécharger la dernière version stable, vérifier son SHA-256, décompresser et installer :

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

`-ExecutionPolicy Bypass` ne s’applique qu’à ce seul processus PowerShell ; aucun réglage système n’est modifié.

**macOS** :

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

**Linux** :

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

**WSL2** — ZeroG doit être installé du côté où tourne Antigravity. Vérifiez d’abord, puis choisissez :

```sh
./install.sh --doctor                 # dans le dossier décompressé : vérifie WSL et Antigravity des deux côtés
./install.sh --target windows         # Antigravity tourne sous Windows (y compris si vos projets sont dans WSL)
./install.sh --target linux           # Antigravity tourne dans cette distribution WSL (WSLg)
```

Sans `--target`, l’installateur explique la situation et s’arrête quand Antigravity n’est présent que sous Windows, au lieu d’installer dans le système de fichiers Linux ; quand il est présent des deux côtés, il vous demande de choisir.

**Après la première installation, activez-le dans Antigravity** (ZeroG ne modifie jamais les réglages d’Antigravity à votre place) : Antigravity → **Customizations** (ou ouvrez `customization://zerog`) → activez le plugin **ZeroG-AGY-Toolkit** et son sidecar → ouvrez ZeroG depuis le volet auxiliaire.

**Installer par-dessus une version existante** revient à faire une mise à jour : les réglages et données de ZeroG sont conservés (dans `~/.gemini/antigravity/sidecar_data/zerog`), les conversations et autres plugins d’Antigravity ne sont pas touchés, et la version remplacée est sauvegardée dans `~/.zerog/backups`. Pendant qu’Antigravity tourne, la nouvelle version est installée à côté de l’ancienne et seul le service de ZeroG redémarre — inutile de redémarrer Antigravity. Vérifiez l’installation avec `-Doctor` / `--doctor` ; restaurez la sauvegarde la plus récente avec `-Restore` / `--restore`. Détails : [docs/INSTALL.md](docs/INSTALL.md).

### Mise à jour et désinstallation

**Mises à jour** (à partir de la 0.4.0) : environ 90 secondes après son démarrage, puis toutes les heures, ZeroG consulte les GitHub Releases officielles. Une nouvelle version affiche « Nouvelle version disponible » en bas à droite du panneau, avec **Mettre à jour maintenant**, **Me le rappeler plus tard** et **Voir le journal des modifications** ; vous pouvez aussi vérifier manuellement dans la barre latérale → Centre de mises à jour, ou dans Réglages → Mises à jour. Dans la fenêtre d’Antigravity, une nouvelle version apparaît aussi sous forme de bouton dans la barre de titre, avec une carte qui s’ouvre d’elle-même une fois : **Mettre à jour** l’installe et redémarre le service ZeroG sans second clic, **Plus tard** la masque pendant un jour. Une mise à jour télécharge → vérifie le SHA-256 et la signature Ed25519 → sauvegarde → installe à côté de la version en cours → redémarre uniquement le service ZeroG. Si la nouvelle version ne peut pas se charger, plante au démarrage ou échoue à ses propres vérifications, la version précédente revient automatiquement. Une fois la nouvelle version démarrée, l’ancienne est supprimée et une seule sauvegarde complète est conservée dans `~/.zerog/backups` ; pour revenir en arrière manuellement, réinstallez cette sauvegarde :

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -Restore
```

```sh
./install.sh --restore
```

La 0.3.x n’a pas de programme de mise à jour intégré : installez une fois la 0.4.0 comme ci-dessus. Fonctionnement des mises à jour, chaque réglage et ce qui se passe en cas d’échec : [docs/UPDATE.md](docs/UPDATE.md).

**Désinstallation** (à lancer dans le dossier de la version décompressée) :

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\uninstall.ps1               # Windows : conserve les réglages et données de ZeroG
powershell -NoProfile -ExecutionPolicy Bypass -File .\uninstall.ps1 -RemoveData   # Windows : les supprime aussi
```

```sh
./uninstall.sh                     # macOS / Linux : conserve les réglages et données de ZeroG
./uninstall.sh --remove-data       # macOS / Linux : les supprime aussi
./uninstall.sh --target windows    # WSL2 : supprime la copie installée côté Windows
```

La désinstallation déplace le dossier du plugin vers `~/.zerog/backups` (récupérable avec `--restore`), rétablit les raccourcis d’Antigravity modifiés par ZeroG (Windows), supprime le lanceur créé par ZeroG (macOS) et efface les connexions enregistrées pour le changement de compte en un clic (`zerog-agy:*` dans le Gestionnaire d’identification de Windows ; les entrées du service `zerog-agy` dans le trousseau macOS ou le trousseau de clés Linux ; `~/.zerog/vault` en l’absence de trousseau) ; elle ferme aussi l’icône de notification et supprime les lanceurs de ligne de commande de `~/.zerog/bin`. Elle **ne touche jamais** aux conversations d’Antigravity, à `config.json`, à sa propre connexion ni aux autres plugins. Détails : [docs/UNINSTALL.md](docs/UNINSTALL.md).

## Compatibilité

| Système | État | Remarques |
|---|---|---|
| Windows 11 x64 | **Vérifié** | Utilisé au quotidien par les mainteneurs avec Antigravity 2.38.0 ; testé en CI |
| Windows 10 x64 | **CI** | Runner Windows Server 2022 |
| macOS 11+ Apple Silicon | **CI** | Installateur, mise à jour et service testés en CI ; pas encore utilisé avec Antigravity sur un Mac |
| macOS 11+ Intel | Expérimental | Pas de runner Intel en CI |
| Ubuntu 22.04 / 24.04 x64 | **CI** | Pas encore utilisé avec Antigravity pour Linux |
| Autres Linux, ARM | Expérimental | |
| WSL2 | Expérimental | Détection du scénario et `--target` implémentés, pas encore testés sur une machine WSL2 |

**Vérifié** = utilisé par les mainteneurs avec un vrai Antigravity ; **CI** = l’installateur, les mises à jour dans l’application (de bout en bout) et le service ZeroG sont testés sur ce système dans GitHub Actions à chaque modification ; **Expérimental** = implémenté, non testé. Le changement de compte en un clic est vérifié sous Windows et expérimental sous macOS et Linux (testé avec des substituts, pas encore avec un vrai Antigravity) ; le mode avancé est implémenté mais non testé sous macOS, et sous Linux, Antigravity doit être lancé à la main avec l’option. Le tableau complet des fonctionnalités par système : [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md).

## Configuration

Tout se trouve sur la page **Réglages** de ZeroG : recherche dans toutes les sections ; un import liste ce qu’il va modifier ; une copie est conservée avant tout écrasement (les 10 dernières).

| Réglage | Par défaut | |
|---|---|---|
| Apparence | Suit le système | Thème, animations, densité, langue de l’interface (suit par défaut la langue d’affichage du système ; anglais si ZeroG ne la propose pas) |
| Traduction de l’interface d’Antigravity | Activée | Dans la langue de l’interface de ZeroG (12 intégrées) ; comme les composants de fenêtre, elle nécessite qu’Antigravity soit lancé avec le port de débogage ; sous Windows, un redémarrage après l’installation |
| Interface native (mode avancé) | Désactivée | Nécessite qu’Antigravity soit lancé avec `--remote-debugging-port=0` : redémarrage en un clic, paramètre du raccourci (Windows), lanceur « Antigravity (ZeroG) » (macOS), ou à la main ; un interrupteur par composant de fenêtre |
| Règles de l’agent | Désactivées | Points d’étape, recherche et lecture efficaces |
| Estimations de coût | Prix officiels intégrés | Base de prix, votre propre table de prix, 16 devises et taux (saisis, ou taux de référence de la BCE à la demande) |
| Confidentialité | En local | Index de recherche local, usage sur plusieurs appareils (désactivé), notifications système |
| Mises à jour | Automatiques, Stable, 1 heure | Canal (Stable / Bêta), intervalle, demander avant de télécharger, installer après le téléchargement (désactivé), retour arrière en cas d’échec (activé), historique des mises à jour |
| Diagnostic | — | Vérifications de connexion, compatibilité, performances, export du diagnostic (sans conversations, prompts, adresses e-mail ni identifiants) |

Où se trouvent les fichiers : le plugin dans `~/.gemini/config/plugins/zerog` ; les réglages et données de ZeroG dans `~/.gemini/antigravity/sidecar_data/zerog` ; les sauvegardes, téléchargements de mises à jour et l’état du mode avancé dans `~/.zerog`.

## Architecture

```mermaid
flowchart LR
  subgraph AG["Google Antigravity"]
    LS["Serveur de langage<br>(Connect RPC)"]
    WIN["Fenêtre d’Antigravity"]
    SC["Hôte Sidecar"]
  end
  subgraph Z["Plugin ZeroG (zerog)"]
    BOOT["Chargeur de démarrage<br>sidecars/hub/main.mjs"]
    APP["Version active<br>app/{version}/server.mjs"]
    UI["Panneau ZeroG<br>React 19"]
    NAT["Composants de fenêtre<br>(mode avancé)"]
    UPD["Module de mise à jour"]
  end
  GH["GitHub Releases"]
  SC -->|lance| BOOT -->|active.json| APP
  APP -->|requêtes en lecture seule| LS
  APP --> UI
  APP -->|CDP, boucle locale| NAT --> WIN
  UPD -->|SHA-256 / Ed25519| GH
  UPD -->|nouvel emplacement de version + redémarrage du sidecar| SC
```

- **Service** : TypeScript sur Node.js 22.13+ (lancé avec le runtime fourni avec Antigravity), à l’écoute sur `127.0.0.1` uniquement, chaque requête portant le jeton de l’hôte ; données de l’hôte vérifiées avec des schémas zod tolérants, les changements d’API étant signalés sur la page de diagnostic.
- **Interface** : React 19, Vite, graphiques en SVG simple, design tokens, 18 langues (la vérification de types garantit des clés identiques dans chaque langue).
- **Mode avancé** : composants placés via le port de débogage d’Antigravity lui-même, dans un monde isolé ; les sélecteurs de l’interface d’Antigravity se trouvent dans `src/shared/host-anchors.ts`.
- **Emplacements de version** : chaque version vit dans `sidecars/hub/app/<version>/` et le chargeur de démarrage lance celle indiquée dans `active.json` ; une nouvelle version reste en période probatoire jusqu’à ce qu’elle se confirme, sinon la précédente revient.
- **Adaptateur de plateforme** (`src/platform/`) : détection du système, chemins, espace libre et redémarrage du service ZeroG, au même endroit.

Organisation : `src/host` (adaptateur d’hôte) · `src/core` (utilisation, contexte, quota, projets) · `src/agents` (centre des tâches) · `src/native` (mode avancé) · `src/update` (mises à jour) · `src/platform` (adaptateur de plateforme) · `src/installer` (installateur) · `src/server` (service HTTP et stockage) · `ui/src` (interface) · `tests` (vitest).

## Confidentialité et sécurité

- Fonctionne uniquement sur votre ordinateur, **sans télémétrie** ; aucun historique de chat, code source ni donnée de compte n’est envoyé.
- ZeroG lui-même n’a que deux types d’accès réseau : la recherche de mises à jour (liste publique des releases GitHub et fichiers des releases ; désactivable), et `api.frankfurter.dev` quand vous demandez les taux de change (codes de devise uniquement). Deux autres sont faits par d’autres programmes, seulement si vous les activez : avec les relevés en arrière-plan, la CLI officielle d’Antigravity, `agy`, lit le quota des autres comptes auprès de Google en tant que client d’Antigravity ; quand vous synchronisez une connexion vers un hôte SSH, votre propre `ssh` se connecte à l’hôte que vous indiquez.
- Les mises à jour proviennent uniquement des GitHub Releases de ce dépôt : SHA-256 et signature Ed25519 vérifiés (une release sans signature valide n’est jamais installée), rétrogradations refusées, décompression stricte (pas de traversée de chemin, de liens ni de bombes de décompression), installation dans leur propre dossier de version, aucun script provenant d’un paquet n’est jamais exécuté, retour arrière automatique en cas d’échec.
- Le service de ZeroG écoute uniquement sur `127.0.0.1` et exige le jeton de l’hôte ou le jeton local (voir plus bas) pour chaque requête en mode plugin ; les journaux sont expurgés (jetons, clés, adresses e-mail) ; les fichiers sont écrits de façon atomique avec le mode 0600.
- En lecture seule vis-à-vis d’Antigravity par défaut ; il n’écrit que lors d’actions que vous confirmez (arrêter un agent, favoris / archiver / créer une branche, insérer un prompt, mode avancé, changer de compte, règles de l’agent) et pour la bascule automatique si vous l’activez. ZeroG n’approuve jamais rien à votre place.
- Les connexions enregistrées pour le changement en un clic restent dans le magasin d’identifiants du système (Gestionnaire d’identification de Windows, trousseau « session » de macOS, Secret Service sous Linux) ; sous Linux sans trousseau de clés, ce sont des fichiers que vous seul pouvez lire (`~/.zerog/vault`). Pour les relevés en arrière-plan, `agy` tourne dans un dossier temporaire qui ne contient que la connexion de ce compte et qui est supprimé ensuite ; ZeroG ne détient aucun secret OAuth et ne contacte pas Google lui-même.
- La ligne de commande, le serveur MCP et l’icône de notification joignent ZeroG sur `127.0.0.1` avec le jeton local de `~/.zerog/endpoint.json` : vous seul pouvez lire ce fichier, il est nouveau à chaque démarrage et supprimé à la sortie. Un programme de cet ordinateur qui peut le lire peut appeler toutes les routes de l’API de ZeroG, y compris le changement de compte ; seul le serveur MCP est en lecture seule.
- La connexion sur les hôtes SSH passe par votre propre `ssh`, avec des clés ou ssh-agent uniquement (jamais de demande de mot de passe ; les clés d’hôte inconnues sont refusées) ; la connexion ne transite que par l’entrée standard de ssh, jamais sur une ligne de commande, ni ici ni là-bas. Chaque action demande une confirmation ; le journal local `~/.zerog/ssh-sync.json` ne contient jamais la connexion.
- Le port de débogage du mode avancé n’écoute qu’en local et les pages web ne peuvent pas s’y connecter, mais les autres programmes de l’ordinateur le peuvent ; ne l’activez que si vous faites confiance aux logiciels installés sur votre ordinateur.

L’audit complet : [docs/security.md](docs/security.md). Signaler une vulnérabilité : [SECURITY.md](SECURITY.md).

## FAQ

**ZeroG est-il un produit officiel de Google ?**
Non. ZeroG est un projet open source indépendant, ni affilié à Google ni approuvé par Google.

**Envoie-t-il mes données ?**
Non. Pas de télémétrie, pas de serveurs. Les requêtes réseau de ZeroG lui-même sont la recherche de mises à jour (désactivable) et les taux de change quand vous les demandez ; avec les relevés en arrière-plan, `agy` contacte Google en tant que client d’Antigravity, et une synchronisation de connexion ne se connecte qu’à l’hôte SSH que vous indiquez.

**Modifie-t-il Antigravity ?**
Il ne modifie jamais le dossier d’installation d’Antigravity, `config.json` ni les conversations ; la connexion ne change que quand vous changez de compte (ou si vous avez activé la bascule automatique). Les composants de fenêtre ne sont ajoutés à la page qu’en mode avancé et disparaissent une fois désactivés.

**Une mise à jour redémarre-t-elle Antigravity ?**
Non. ZeroG demande à Antigravity de redémarrer uniquement le sidecar de ZeroG ; la fenêtre d’Antigravity et les agents en cours ne sont pas affectés.

**Comment passer depuis la 0.3.x ?**
La 0.3.x n’a pas de programme de mise à jour intégré : installez une fois la 0.4.0 via la [ligne de commande](#option-2--ligne-de-commande) ; les versions suivantes sont proposées dans l’application.

**Fonctionne-t-il sous macOS et Linux ?**
Il s’y installe et s’y exécute, et l’installateur ainsi que le module de mise à jour sont testés en CI, mais il n’a pas encore été utilisé avec un vrai Antigravity sur ces systèmes ; le changement de compte en un clic y est expérimental. Voir la [compatibilité](docs/COMPATIBILITY.md) — les retours sont les bienvenus.

**Pourquoi les coûts sont-ils marqués « Estimation » ?**
Antigravity ne communique pas les coûts. ZeroG les calcule à partir des prix publiés par les fournisseurs et du nombre réel de tokens, et indique la source et la base des prix.

**Quelque chose ne va pas — que faire ?**
Consultez [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md), puis ouvrez une [issue](https://github.com/swttttt/ZeroG-AGY-Toolkit/issues) avec le modèle correspondant et joignez l’export de Réglages → Diagnostic → Exporter le diagnostic.

## Feuille de route

Prochaines étapes : faire tourner ZeroG avec Antigravity sous macOS et Linux (changement de compte en un clic compris) et marquer ces systèmes comme vérifiés, suivi des nouvelles versions d’Antigravity. À l’étude : un centre réseau, des règles d’automatisation, davantage de préréglages d’apparence. Le détail complet : [ROADMAP.md](ROADMAP.md).

## Contribuer

Les contributions sont les bienvenues ! Veuillez d’abord lire [CONTRIBUTING.md](CONTRIBUTING.md) et le [code de conduite](CODE_OF_CONDUCT.md).

```sh
pnpm install --frozen-lockfile
pnpm dev      # API 127.0.0.1:47810 + interface 127.0.0.1:47811 (connexion en lecture seule à votre Antigravity)
pnpm check    # lint + vérification de types + tests + build + test de fumée
pnpm e2e      # test de mise à jour de bout en bout
```

## Licence

[MIT](LICENSE) © les contributeurs de ZeroG-AGY-Toolkit

## Remerciements

- [Google Antigravity](https://antigravity.google/) — ce que ZeroG enrichit. Google et Antigravity sont des marques de Google LLC ; ZeroG n’est pas affilié à Google.
- [agy-powertools](https://github.com/WhiteBr1ck/agy-powertools) — la structure de ce README et de sa section d’installation s’en inspire (aucun de son code, de ses commandes ni de ses ressources n’est utilisé).
- Dépendances open source : [React](https://react.dev/), [Vite](https://vite.dev/), [esbuild](https://esbuild.github.io/), [zod](https://zod.dev/), [Lucide](https://lucide.dev/), [Vitest](https://vitest.dev/), [TypeScript](https://www.typescriptlang.org/), [pnpm](https://pnpm.io/).
- Badges par [Shields.io](https://shields.io/) ; le code de conduite s’inspire du [Contributor Covenant](https://www.contributor-covenant.org/).
