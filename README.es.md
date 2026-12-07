[简体中文](README.md) | [繁體中文](README.zh-TW.md) | [English](README.en.md) | [Français](README.fr.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Deutsch](README.de.md) | **Español** | [Русский](README.ru.md) | [Tiếng Việt](README.vi.md) | [Português (BR)](README.pt-BR.md) | [Türkçe](README.tr.md) | [ไทย](README.th.md)

<p align="center">
  <img src="assets/Logo.svg" width="88" alt="Logo de ZeroG">
</p>

<p align="center">
  <img src="assets/README-Banner.png" alt="ZeroG-AGY-Toolkit — Zero Gravity. Maximum Productivity.">
</p>

<h1 align="center">ZeroG-AGY-Toolkit</h1>

<p align="center"><b>Zero Gravity. Maximum Productivity.</b></p>

<p align="center">
Un kit de herramientas premium y local-first para mejorar Google Antigravity.<br>
Cuota, uso de tokens, contexto, sesiones, tareas de agentes nativos, cuentas y proyectos en un solo panel; y, si quieres, dentro de la propia ventana de Antigravity.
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

## Capturas de pantalla

Todas las capturas muestran el ZeroG real con datos reales de Antigravity; las cuentas, los proyectos, los títulos de las conversaciones, las rutas y los mensajes de commit están difuminados.

![Centro de control](screenshots/en/dashboard.png)

| | |
|---|---|
| ![Uso](screenshots/en/usage.png)<br>**Uso**: tokens, caché, latencia y costes estimados | ![Contexto](screenshots/en/context.png)<br>**Contexto**: estructura de la ventana, crecimiento y salud |
| ![Cuota](screenshots/en/quota.png)<br>**Cuota**: lo que queda, ritmo, previsión de agotamiento | ![Sesiones](screenshots/en/sessions.png)<br>**Sesiones**: buscar, organizar, ramificar y exportar |
| ![Centro de tareas](screenshots/en/tasks.png)<br>**Centro de tareas**: agentes nativos, planes y llamadas a herramientas | ![Cuentas](screenshots/en/accounts.png)<br>**Cuentas**: plan, diagnóstico, cambio con un clic |
| ![Proyectos](screenshots/en/projects.png)<br>**Proyectos**: conversaciones, tokens, cronología de commits de Git | ![Prompts](screenshots/en/prompts.png)<br>**Prompts**: plantillas por escenario e historial de prompts |
| ![Apariencia](screenshots/en/appearance.png)<br>**Apariencia**: tema, animaciones, densidad, idioma | ![Interfaz nativa](screenshots/en/native-ui.png)<br>**Interfaz nativa**: componentes en la ventana de Antigravity |

## Efectos Zero-G

Que se vean bien es lo de menos: cada luz vigila al agente por ti. No hace falta volver a leer el registro; un vistazo al cuadro de entrada y a la barra lateral basta para saber qué está haciendo y si te está esperando.

![Mientras el agente trabaja, un cometa recorre el cuadro de entrada y su fila en la barra lateral, el orbe bajo el cuadro cambia de forma con cada paso, y todo se vuelve ámbar cuando espera una aprobación](assets/showcase/en/running.gif)

- **Luz de cometa**: Mientras el agente trabaja, un cometa recorre el borde del cuadro de entrada y la fila de la conversación en la barra lateral se ilumina con él, con el tiempo de ejecución y el avance del plan. La luz queda sobre el borde y justo por fuera, nunca encima de lo que escribes.
- **Ámbar significa que te toca**: Cuando el agente se detiene en un paso que necesita tu aprobación, la luz y el temporizador se vuelven ámbar y el borde respira despacio. Con varias conversaciones en marcha, la que te espera se ve de un vistazo.
- **Orbe de fase**: Nueve partículas bajo el cuadro de entrada que adoptan una forma distinta para cada tipo de paso, junto al archivo que se está leyendo o el comando que se está ejecutando.

<p align="center">
  <img src="assets/showcase/en/phase-orb.gif" width="600" alt="Las nueve formas del orbe de fase: pensando, leyendo, buscando, editando, ejecutando un comando, navegando, llamando a MCP, actualizando el plan, esperándote">
</p>
<p align="center"><sub>Las nueve formas a 6 veces su tamaño; el orbe pequeño de cada celda es su tamaño real bajo el cuadro de entrada (16 px).</sub></p>

| ![Cinco paletas](assets/showcase/en/palettes.gif) | ![Halo de cuota](assets/showcase/en/quota-halo.gif) |
|---|---|
| **Cinco paletas, tres intensidades**: Órbita, Aurora, Laguna, Tinta o el color del tema de Antigravity; Suave, Estándar o Intensa, a una velocidad del 50 al 200 %. | **Halo de cuota**: La línea fina del cuadro de entrada es lo que queda de la cuota del modelo elegido (cede el borde al cometa mientras el agente trabaja). Se acorta desde el centro del borde superior hacia ambos lados, se vuelve cálida por debajo de la mitad y roja cuando casi no queda nada. También puede mostrar dos anillos: la ventana de cuota más corta dentro y la más larga fuera. |

Estos efectos forman parte del modo avanzado: al activarlo quedan todos encendidos, y cada uno se puede apagar por separado en Ajustes → Interfaz nativa. Si tu sistema pide reducir el movimiento, el cometa se detiene y el borde mantiene un color fijo; mientras la ventana de Antigravity está minimizada, la animación se pausa.

<sub>Los GIF son grabaciones del propio código de ZeroG dentro de la ventana, renderizado en vivo; la ventana de Antigravity que lo rodea es una recreación simplificada, y los títulos de conversación, archivos y comandos son ejemplos.</sub>

## Funciones

### El panel de ZeroG (en el panel auxiliar de Antigravity)

| Página | Qué muestra |
|---|---|
| Centro de control | Conexión, cuenta y plan, modelo actual, sesiones en curso, cuota restante y cuentas atrás hasta el restablecimiento, tokens de hoy y de 7/30 días, tasa de aciertos de caché, tiempo hasta el primer token y velocidad de salida, tendencia de uso, mapa de calor de actividad, reparto por modelo; las tarjetas se pueden reordenar y ocultar |
| Uso | Tokens de entrada / salida / razonamiento / caché, de horas a años; filtros cruzados por modelo, sesión, proyecto y cuenta; una lista de solicitudes llamada a llamada (reintentos, pérdidas de caché y compactaciones marcados); costes estimados a partir de precios oficiales integrados en 16 monedas; exportación CSV / JSON; uso entre dispositivos opcional |
| Contexto | Ocupación de la ventana, estructura según las categorías propias de Antigravity, curva de crecimiento, mensajes más pesados, salud, turnos restantes (con su base de cálculo) |
| Cuota | Cada ventana de cada grupo de cuota con el tiempo hasta el restablecimiento, historial, previsión de agotamiento según el ritmo reciente, avisos de cuota baja |
| Sesiones | Búsqueda oficial de Antigravity más un índice local de texto completo, filtros, destacar / fijar / archivar, etiquetas y grupos, ramificar desde cualquier turno, exportación Markdown / JSON, acciones en bloque |
| Centro de tareas | Agentes y subagentes nativos en ejecución, esperando aprobación o inactivos; línea de tiempo paralela; el plan que escribió el agente; línea de tiempo de llamadas a herramientas y motivos de fallo; MCP y tareas en segundo plano; detención mediante la API oficial tras confirmación |
| Cuentas | Cuenta actual, cuentas vistas antes con su última lectura de cuota, notas y grupos, diagnóstico; **cambio de cuenta con un clic** (Windows; experimental en macOS y Linux); lectura en segundo plano de la cuota de las cuentas sin sesión iniciada mediante la CLI oficial de Antigravity, `agy` (desactivada por defecto); cuando a la cuenta activa le queda poca cuota, una sugerencia o un cambio automático a la cuenta guardada con más cuota restante; un proxy por cuenta; inicio de sesión en hosts SSH |
| Instancias | Varias ventanas de Antigravity en paralelo, cada una con su propia carpeta de datos (`--user-data-dir`), nombre, carpeta que abrir, proxy y argumentos adicionales; todas comparten un único inicio de sesión de Google, así que separan proyectos y ajustes, no cuentas |
| Proyectos | Por espacio de trabajo: conversaciones, tokens, coste estimado, commits de Git y recuento de líneas, línea de tiempo de actividad |
| Prompts | 10 plantillas de escenario integradas, tus propias plantillas, `{{variables}}`, plantillas por proyecto, historial de prompts; se insertan en el cuadro de entrada, nunca se envían por ti |
| Centro de actualizaciones | Busca nuevas versiones en GitHub Releases, actualización con un clic, progreso, historial de actualizaciones, reversión |
| Ajustes | 18 idiomas de interfaz, tema, animaciones, densidad, icono en la bandeja / barra de menús, interfaz nativa, reglas del agente, línea de comandos y MCP, precios y monedas, privacidad, actualizaciones, diagnóstico, importación / exportación de ajustes y copias |

`Ctrl/⌘ + K` abre la paleta de comandos desde cualquier lugar.

### Dentro de la ventana de Antigravity (modo avanzado)

Cada elemento tiene su propio interruptor, se desactiva solo si hay errores y desaparece al desactivarlo:

- **Barra de entrada**: batería y tarjeta de cuota, avisos de contexto; el **halo de cuota** dibuja la cuota restante a lo largo del borde del cuadro de entrada.
- **Secciones del panel de resumen**: la tarea actual, el plan y un rastro paso a paso, el contexto, el uso de los subagentes.
- **Estadísticas de la conversación**: rama de Git y cambios, turnos / tokens / coste / velocidad de esta conversación, un gráfico de velocidad.
- **Datos bajo cada respuesta**: modelo, tokens, aciertos de caché, coste estimado, el desglose de caché de cada llamada.
- **Estado de ejecución en la barra lateral** y **animaciones de ejecución**: temporizador, progreso del plan, espera de aprobación, efectos de cometa y de orbe de partículas (tres intensidades, cinco paletas).
- **Paleta de comandos en la ventana** (`Ctrl/⌘ + Shift + K`), cuota en el menú de modelos, acciones rápidas y uso de hoy en la barra de título, número de conversaciones no leídas en el título de la ventana.
- **Exportación de conversaciones** (Markdown / JSON, con las llamadas a herramientas y el razonamiento si quieres), **menú contextual de archivos**, **pegados largos guardados como archivos**, selector de fuentes locales, atajos personalizados, **traducción de la interfaz de Antigravity** (12 idiomas) con un diccionario personalizado.

### Reglas del agente (desactivadas por defecto)

Dos hábitos de trabajo para los agentes de Antigravity: «Avisos de progreso» y «Búsqueda y lectura eficientes». Se escriben, tal como describe la documentación de Antigravity, en `rules/` dentro de la carpeta de plugin propia de ZeroG, y se eliminan al desactivarlas; las solicitudes y aprobaciones de Antigravity no se tocan.

### Línea de comandos y MCP

Mientras ZeroG está en marcha, el comando `zerog` en una terminal muestra el estado, la cuota, las cuentas, el uso y las tareas en curso (`status`, `quota`, `accounts`, `usage`, `tasks`, todos con `--json`), y `zerog switch <cuenta> --yes` cambia de cuenta; el servidor MCP de solo lectura `zerog-mcp` ofrece los mismos datos a otros agentes de programación y no puede cambiar nada. Los lanzadores están en `~/.zerog/bin` (los escribe el ZeroG instalado cuando Antigravity lo inicia); Ajustes → Agente → Línea de comandos y MCP muestra sus rutas y una configuración MCP para copiar. ZeroG nunca edita la configuración MCP de Antigravity ni de ningún otro programa.

## Por qué ZeroG

- **Solo Antigravity**: ningún otro agente ni plataforma de modelos; cada cifra procede de la propia API y de los archivos locales de Antigravity.
- **Datos fiables**: cada número indica de dónde viene — **Oficial** (devuelto por el servidor de lenguaje), **Registro** (extraído de los registros locales), **Estimado** (con su base de cálculo y su rango). Sin tokens, cuota, costes ni progreso inventados.
- **Local primero, sin telemetría**: ningún historial de chat, código fuente ni dato de cuenta sale de tu equipo.
- **Nunca rompe la aplicación anfitriona**: los componentes de ventana se desactivan solos si hay errores; la carpeta de instalación de Antigravity, `config.json` y las conversaciones nunca se modifican, y el inicio de sesión solo cambia al cambiar de cuenta (a mano o con el cambio automático que hayas activado).
- **Actualizaciones automáticas seguras**: solo desde los GitHub Releases oficiales, verificación SHA-256 y de la firma Ed25519 (una versión sin firma válida nunca se instala), instalación junto a la versión en ejecución, reversión automática si algo falla; nunca cierra Antigravity ni un agente en ejecución.
- **Ligero**: el servicio en segundo plano usa alrededor del 0,1 % de un núcleo en reposo y 60–90 MB de memoria; los componentes de ventana se renderizan en unos 1,6 ms ([mediciones](docs/performance.md)).
- **18 idiomas**: 简体中文, 繁體中文, English, 日本語, 한국어, Español, Français, Deutsch, Português (Brasil), Русский, Italiano, Tiếng Việt, Türkçe, Polski, Čeština, العربية (diseño de derecha a izquierda), Bahasa Indonesia, ไทย; en el panel y en los componentes de ZeroG dentro de la ventana de Antigravity, y sigue el idioma del sistema de forma predeterminada. La propia interfaz de Antigravity (modo avanzado) tiene una traducción integrada a 12 idiomas: 简体中文, 繁體中文, 日本語, 한국어, Español, Français, Deutsch, Português (Brasil), Русский, Tiếng Việt, Türkçe, ไทย; el texto nuevo de la interfaz de cada versión de Antigravity se añade a los 12.

## Instalación y desinstalación

Además de las dos formas de abajo, hay paquetes: un `…-windows-setup.exe` para Windows, un `.dmg` para macOS, un `.deb` para Debian / Ubuntu (`sudo apt install` y después cada usuario ejecuta `zerog-agy-install`), un cask de Homebrew, y `Install ZeroG.cmd` / `Install ZeroG.command` para abrir con doble clic dentro del zip. Todos ejecutan el mismo instalador; cómo usarlos y qué pregunta el sistema la primera vez: [docs/INSTALL.md](docs/INSTALL.md#packages).

### Requisitos

> - **Antigravity** 2.38 o posterior, iniciado al menos una vez (verificado con 2.38.0).
> - **Windows** 10 / 11 (x64); **macOS** 11+ (Apple Silicon, Intel); **Linux**: Ubuntu 22.04 / 24.04 LTS probados en CI, otras distribuciones experimentales; **WSL2**: experimental, ZeroG se instala en el lado donde se ejecuta Antigravity.
> - **Node.js**: no hace falta para el paquete publicado — sin Node.js 22.13+, el instalador usa el runtime incluido en Antigravity (solo lectura, nunca se modifica). Compilar desde el código fuente requiere Node.js 22.13+ y pnpm.
> - **Sin** `npm install` (paquete publicado), **sin** derechos de administrador / root.
> - **Red**: solo para descargar; ZeroG en sí funciona sin conexión, y su comprobación de actualizaciones contacta con `api.github.com` (se puede desactivar).
> - En Linux, `unzip` (o cualquier herramienta de archivos comprimidos) para descomprimir.
>
> Hasta qué punto está probado cada sistema: [Compatibilidad](#compatibilidad).

### Opción 1: que tu agente lo instale (recomendado)

Envía esto al agente de Antigravity (o a cualquier agente de programación local que uses):

```text
Instala (o actualiza) ZeroG-AGY-Toolkit, el plugin para Google Antigravity, en este equipo.
Sigue al pie de la letra https://github.com/swttttt/ZeroG-AGY-Toolkit/blob/main/docs/INSTALL_AGENT.md:
1. Lee primero el README de ZeroG y esa guía.
2. Comprueba el sistema operativo, si se trata de WSL y si existe la carpeta de perfil de Antigravity.
3. Comprueba las dependencias (Node.js es opcional, Linux necesita unzip); no instales nada por tu cuenta.
4. Obtén la última versión estable únicamente de github.com/swttttt/ZeroG-AGY-Toolkit/releases.
5. Verifica el SHA-256 del zip con SHA256SUMS.txt; si no coincide, detente y avísame.
6. Ejecuta primero el instalador incluido en el paquete con --doctor (-Doctor en Windows) y después instala.
7. Conserva mis ajustes de ZeroG, los registros de cuentas, el historial de conversaciones y los demás plugins.
8. No modifiques los archivos de programa ni los ajustes de Antigravity; no cierres ni reinicies Antigravity ni los agentes en ejecución.
9. Nunca redirijas una descarga directamente a un shell; nunca uses derechos de administrador.
10. Al terminar, vuelve a ejecutar el doctor para comprobar la versión y que el plugin se carga.
11. Infórmame de la versión instalada, la versión a la que sustituyó, dónde está la copia de seguridad y lo que aún tenga que hacer yo (activar el plugin en Customizations o reiniciar el sidecar de ZeroG).
```

Las reglas completas para el agente y el comando de cada paso: [docs/INSTALL_AGENT.md](docs/INSTALL_AGENT.md).

### Opción 2: línea de comandos

**Windows (PowerShell)** — descarga la última versión estable, verifica su SHA-256, descomprime e instala:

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

`-ExecutionPolicy Bypass` solo se aplica a ese proceso de PowerShell; no cambia ningún ajuste del sistema.

**macOS**:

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

**Linux**:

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

**WSL2** — ZeroG debe instalarse en el lado donde se ejecuta Antigravity. Compruébalo primero y luego elige:

```sh
./install.sh --doctor                 # en la carpeta descomprimida: comprueba WSL y Antigravity en ambos lados
./install.sh --target windows         # Antigravity se ejecuta en Windows (también si tus proyectos están en WSL)
./install.sh --target linux           # Antigravity se ejecuta dentro de esta distribución de WSL (WSLg)
```

Sin `--target`, el instalador explica la situación y se detiene cuando Antigravity solo está en Windows, en lugar de instalar en el sistema de archivos de Linux; cuando está en ambos lados, te pide que elijas.

**Tras la primera instalación, actívalo en Antigravity** (ZeroG nunca cambia los ajustes de Antigravity por ti): Antigravity → **Customizations** (o abre `customization://zerog`) → activa el plugin **ZeroG-AGY-Toolkit** y su sidecar → abre ZeroG desde el panel auxiliar.

**Instalar sobre una versión existente** es una actualización: los ajustes y datos de ZeroG se conservan (en `~/.gemini/antigravity/sidecar_data/zerog`), las conversaciones y los demás plugins de Antigravity no se tocan, y se guarda una copia de seguridad de la versión sustituida en `~/.zerog/backups`. Mientras Antigravity se ejecuta, la nueva versión se instala junto a la anterior y solo se reinicia el propio servicio de ZeroG; no hace falta reiniciar Antigravity. Comprueba la instalación con `-Doctor` / `--doctor`; recupera la copia de seguridad más reciente con `-Restore` / `--restore`. Detalles: [docs/INSTALL.md](docs/INSTALL.md).

### Actualización y desinstalación

**Actualizaciones** (desde 0.4.0): unos 90 segundos después de iniciarse y luego cada hora, ZeroG consulta los GitHub Releases oficiales. Una nueva versión muestra «Nueva versión disponible» en la esquina inferior derecha del panel, con **Actualizar ahora**, **Recordármelo más tarde** y **Ver registro de cambios**; también puedes comprobarlo a mano desde la barra lateral → Centro de actualizaciones o en Ajustes → Actualizaciones. En la ventana de Antigravity, una nueva versión aparece además como botón en la barra de título, con una tarjeta que se abre sola una vez: **Actualizar ahora** la instala y reinicia el servicio de ZeroG sin un segundo clic; **Más tarde** la oculta durante un día. Una actualización descarga → verifica el SHA-256 y la firma Ed25519 → hace una copia de seguridad → instala junto a la versión en ejecución → reinicia solo el servicio de ZeroG. Si la nueva versión no puede cargarse, falla al arrancar o no supera sus propias comprobaciones, la versión anterior vuelve automáticamente. Cuando la nueva versión ya ha arrancado, la anterior se elimina y se conserva una única copia de seguridad completa en `~/.zerog/backups`; para volver atrás a mano, reinstala esa copia:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -Restore
```

```sh
./install.sh --restore
```

0.3.x no tiene actualizador integrado: instala 0.4.0 una vez como se indica arriba. Cómo funcionan las actualizaciones, cada ajuste y qué ocurre si algo falla: [docs/UPDATE.md](docs/UPDATE.md).

**Desinstalación** (ejecútala en la carpeta descomprimida de la versión):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\uninstall.ps1               # Windows: conserva los ajustes y datos de ZeroG
powershell -NoProfile -ExecutionPolicy Bypass -File .\uninstall.ps1 -RemoveData   # Windows: también los elimina
```

```sh
./uninstall.sh                     # macOS / Linux: conserva los ajustes y datos de ZeroG
./uninstall.sh --remove-data       # macOS / Linux: también los elimina
./uninstall.sh --target windows    # WSL2: quita la copia instalada en el lado de Windows
```

La desinstalación mueve la carpeta del plugin a `~/.zerog/backups` (se recupera con `--restore`), restaura los accesos directos de Antigravity que cambió ZeroG (Windows), elimina el lanzador que creó ZeroG (macOS) y borra los inicios de sesión guardados para el cambio de cuenta con un clic (`zerog-agy:*` en el Administrador de credenciales de Windows; las entradas del servicio `zerog-agy` en el llavero de macOS o en el anillo de claves de Linux; `~/.zerog/vault` donde no hay anillo de claves); además cierra el icono de la bandeja y elimina los lanzadores de línea de comandos de `~/.zerog/bin`. **Nunca toca** las conversaciones de Antigravity, `config.json`, el inicio de sesión del propio Antigravity ni otros plugins. Detalles: [docs/UNINSTALL.md](docs/UNINSTALL.md).

## Compatibilidad

| Sistema | Estado | Notas |
|---|---|---|
| Windows 11 x64 | **Verificado** | Uso diario por parte de los mantenedores con Antigravity 2.38.0; probado en CI |
| Windows 10 x64 | **CI** | Runner de Windows Server 2022 |
| macOS 11+ Apple Silicon | **CI** | Instalador, actualizador y servicio probados en CI; aún no se ha ejecutado con Antigravity en un Mac |
| macOS 11+ Intel | Experimental | No hay runner Intel en CI |
| Ubuntu 22.04 / 24.04 x64 | **CI** | Aún no se ha ejecutado con Antigravity para Linux |
| Otros Linux, ARM | Experimental | |
| WSL2 | Experimental | Detección de escenario y `--target` implementados, aún sin probar en una máquina con WSL2 |

**Verificado** = usado por los mantenedores con un Antigravity real; **CI** = el instalador, las actualizaciones dentro de la app (de extremo a extremo) y el servicio de ZeroG se prueban en ese sistema en GitHub Actions con cada cambio; **Experimental** = implementado, sin probar. El cambio de cuenta con un clic está verificado en Windows y es experimental en macOS y Linux (probado con sustitutos, todavía no con un Antigravity real); el modo avanzado está implementado pero sin probar en macOS, y en Linux hay que iniciar Antigravity con el parámetro a mano. La tabla completa de funciones por sistema: [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md).

## Configuración

Todo está en la página **Ajustes** de ZeroG: se puede buscar en todas las secciones; una importación muestra lo que va a cambiar; antes de sobrescribir nada se guarda una copia (las 10 últimas).

| Ajuste | Predeterminado | |
|---|---|---|
| Apariencia | Según el sistema | Tema, animaciones, densidad, idioma de la interfaz (sigue el idioma de visualización del sistema de forma predeterminada; inglés cuando ZeroG no lo tiene) |
| Traducción de la interfaz de Antigravity | Activada | Al idioma de la interfaz de ZeroG (12 integrados); igual que los componentes de ventana, requiere iniciar Antigravity con el puerto de depuración; en Windows, un reinicio tras la instalación |
| Interfaz nativa (modo avanzado) | Desactivada | Requiere iniciar Antigravity con `--remote-debugging-port=0`: reinicio con un clic, el parámetro del acceso directo (Windows), un lanzador «Antigravity (ZeroG)» (macOS) o a mano; un interruptor por componente de ventana |
| Reglas del agente | Desactivadas | Avisos de progreso, búsqueda y lectura eficientes |
| Costes estimados | Precios oficiales integrados | Base de precio, tu propia tabla de precios, 16 monedas y tipos de cambio (introducidos a mano o tipos de referencia del BCE a petición) |
| Privacidad y datos | Local | Índice de búsqueda local, uso entre dispositivos (desactivado), notificaciones del sistema |
| Actualizaciones | Automáticas, Estable, 1 hora | Canal (Estable / Beta), intervalo, preguntar antes de descargar, instalar tras la descarga (desactivado), revertir si falla (activado), historial de actualizaciones |
| Diagnóstico | — | Comprobaciones de conexión, compatibilidad, rendimiento, exportación de diagnóstico (sin conversaciones, prompts, direcciones de correo electrónico ni credenciales) |

Dónde se guarda cada cosa: el plugin en `~/.gemini/config/plugins/zerog`; los ajustes y datos de ZeroG en `~/.gemini/antigravity/sidecar_data/zerog`; las copias de seguridad, las descargas de actualizaciones y el estado del modo avanzado en `~/.zerog`.

## Arquitectura

```mermaid
flowchart LR
  subgraph AG["Google Antigravity"]
    LS["Servidor de lenguaje<br>(Connect RPC)"]
    WIN["Ventana de Antigravity"]
    SC["Host de Sidecar"]
  end
  subgraph Z["Plugin de ZeroG (zerog)"]
    BOOT["Cargador de arranque<br>sidecars/hub/main.mjs"]
    APP["Versión activa<br>app/{versión}/server.mjs"]
    UI["Panel de ZeroG<br>React 19"]
    NAT["Componentes de ventana<br>(modo avanzado)"]
    UPD["Actualizador"]
  end
  GH["GitHub Releases"]
  SC -->|inicia| BOOT -->|active.json| APP
  APP -->|consultas de solo lectura| LS
  APP --> UI
  APP -->|CDP, loopback| NAT --> WIN
  UPD -->|SHA-256 / Ed25519| GH
  UPD -->|nueva ranura de versión + reinicio del sidecar| SC
```

- **Servicio**: TypeScript sobre Node.js 22.13+ (iniciado con el runtime incluido en Antigravity), escucha solo en `127.0.0.1` y cada solicitud lleva el token del host; los datos del host se validan con esquemas zod tolerantes, y los cambios de la API se señalan en la página de diagnóstico.
- **Interfaz**: React 19, Vite, gráficos SVG sencillos, design tokens, 18 idiomas (la comprobación de tipos mantiene idénticas las claves de todos los idiomas).
- **Modo avanzado**: componentes colocados a través del propio puerto de depuración de Antigravity en un mundo aislado; los selectores de la interfaz de Antigravity están en `src/shared/host-anchors.ts`.
- **Ranuras de versión**: cada versión vive en `sidecars/hub/app/<version>/` y el cargador de arranque inicia la indicada en `active.json`; una versión nueva queda a prueba hasta que se confirma a sí misma; si no, vuelve la anterior.
- **Adaptador de plataforma** (`src/platform/`): detección del sistema, rutas, espacio libre y reinicio del servicio de ZeroG en un solo lugar.

Estructura: `src/host` (adaptador del host) · `src/core` (uso, contexto, cuota, proyectos) · `src/agents` (centro de tareas) · `src/native` (modo avanzado) · `src/update` (actualizador) · `src/platform` (adaptador de plataforma) · `src/installer` (instalador) · `src/server` (servicio HTTP y almacenamiento) · `ui/src` (interfaz) · `tests` (vitest).

## Privacidad y seguridad

- Se ejecuta solo en tu equipo, **sin telemetría**; no se sube ningún historial de chat, código fuente ni dato de cuenta.
- ZeroG solo hace dos tipos de acceso a la red: las comprobaciones de actualizaciones (la lista pública de releases de GitHub y los archivos de cada release; se pueden desactivar) y `api.frankfurter.dev` cuando pides tipos de cambio (solo códigos de moneda). Hay dos más, hechos por otros programas y solo si los activas: con las lecturas en segundo plano activadas, la CLI oficial de Antigravity, `agy`, lee en Google la cuota de otras cuentas como el propio cliente de Antigravity; al sincronizar un inicio de sesión con un host SSH, tu propio `ssh` se conecta al host que indicas.
- Las actualizaciones vienen solo de los GitHub Releases de este repositorio: SHA-256 y firma Ed25519 verificados (una versión sin firma válida nunca se instala), se rechazan las versiones anteriores, descompresión estricta (sin recorrido de rutas, enlaces ni bombas de compresión), instalación en su propia carpeta de versión, nunca se ejecuta ningún script de un paquete, reversión automática si algo falla.
- El propio servicio de ZeroG escucha solo en `127.0.0.1` y exige el token del host o el token local (ver abajo) en cada solicitud en modo plugin; los registros se censuran (tokens, claves, direcciones de correo electrónico); los archivos se escriben de forma atómica con modo 0600.
- Por defecto, solo lectura respecto a Antigravity; solo escribe en acciones que tú confirmas (detener un agente, destacar / archivar / ramificar, insertar un prompt, modo avanzado, cambiar de cuenta, reglas del agente) y en el cambio automático si lo activas. ZeroG nunca aprueba nada en tu nombre.
- Los inicios de sesión guardados para el cambio con un clic se quedan en el almacén de credenciales del sistema (Administrador de credenciales de Windows, llavero de inicio de sesión de macOS, Secret Service de Linux); en Linux sin anillo de claves son archivos que solo tú puedes leer (`~/.zerog/vault`). Para las lecturas en segundo plano, `agy` se ejecuta en una carpeta temporal que solo contiene el inicio de sesión de esa cuenta y que se borra después; ZeroG no guarda ningún secreto OAuth ni contacta con Google por su cuenta.
- La línea de comandos, el servidor MCP y el icono de la bandeja llegan a ZeroG en `127.0.0.1` con el token local de `~/.zerog/endpoint.json`: solo tú puedes leer ese archivo, es nuevo en cada inicio y se elimina al salir. Un programa de este equipo que pueda leerlo puede llamar a todas las rutas de la API de ZeroG, incluido el cambio de cuenta; solo el servidor MCP es de solo lectura.
- El inicio de sesión en hosts SSH usa tu propio `ssh` solo con claves o ssh-agent (nunca pide una contraseña; rechaza claves de host desconocidas); el inicio de sesión viaja solo por la entrada estándar de ssh, nunca en una línea de comandos, ni aquí ni allí. Cada acción necesita confirmación; el registro local `~/.zerog/ssh-sync.json` nunca contiene el inicio de sesión.
- El puerto de depuración del modo avanzado solo escucha en local y las páginas web no pueden conectarse a él, pero otros programas del equipo sí; actívalo solo si confías en el software de tu equipo.

La auditoría completa: [docs/security.md](docs/security.md). Para informar de una vulnerabilidad: [SECURITY.md](SECURITY.md).

## Preguntas frecuentes

**¿Es ZeroG un producto oficial de Google?**
No. ZeroG es un proyecto de código abierto independiente, sin afiliación con Google ni respaldo de Google.

**¿Sube mis datos?**
No. Sin telemetría, sin servidores. Las solicitudes de red del propio ZeroG son las comprobaciones de actualizaciones (se pueden desactivar) y los tipos de cambio cuando los pides; con las lecturas en segundo plano activadas, `agy` contacta con Google como el propio cliente de Antigravity, y una sincronización de inicio de sesión solo se conecta al host SSH que indicas.

**¿Modifica Antigravity?**
Nunca cambia la carpeta de instalación de Antigravity, `config.json` ni las conversaciones; el inicio de sesión solo cambia cuando cambias de cuenta (o si activaste el cambio automático). Los componentes de ventana solo se añaden a la página en modo avanzado y desaparecen al desactivarlos.

**¿Una actualización reinicia Antigravity?**
No. ZeroG pide a Antigravity que reinicie solo el sidecar de ZeroG; la ventana de Antigravity y los agentes en ejecución no se ven afectados.

**¿Cómo actualizo desde 0.3.x?**
0.3.x no tiene actualizador integrado: instala 0.4.0 una vez con la [línea de comandos](#opción-2-línea-de-comandos); las versiones posteriores se ofrecen dentro de la app.

**¿Funciona en macOS y Linux?**
Se instala y se ejecuta en ellos, y el instalador y el actualizador se prueban en CI, pero todavía no se ha usado con un Antigravity real en esos sistemas; allí el cambio de cuenta con un clic es experimental. Consulta la [compatibilidad](docs/COMPATIBILITY.md); los informes son bienvenidos.

**¿Por qué los costes aparecen como «Estimado»?**
Antigravity no informa de los costes. ZeroG los calcula a partir de los precios publicados por los proveedores y los recuentos reales de tokens, e indica la fuente y la base de los precios.

**Algo salió mal: ¿qué hago ahora?**
Consulta [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) y luego abre una [incidencia](https://github.com/swttttt/ZeroG-AGY-Toolkit/issues) con la plantilla correspondiente y adjunta la exportación de Ajustes → Diagnóstico → Exportar diagnóstico.

## Hoja de ruta

Lo siguiente: usarlo con Antigravity en macOS y Linux (incluido el cambio de cuenta con un clic) y marcarlos como verificados, mantenerse al día con las nuevas versiones de Antigravity. En estudio: un centro de red, reglas de automatización, más ajustes predefinidos de apariencia. Todo el detalle: [ROADMAP.md](ROADMAP.md).

## Contribuir

¡Las contribuciones son bienvenidas! Lee primero [CONTRIBUTING.md](CONTRIBUTING.md) y el [código de conducta](CODE_OF_CONDUCT.md).

```sh
pnpm install --frozen-lockfile
pnpm dev      # API 127.0.0.1:47810 + interfaz 127.0.0.1:47811 (conexión de solo lectura a tu Antigravity)
pnpm check    # lint + comprobación de tipos + tests + build + prueba de humo
pnpm e2e      # prueba de actualización de extremo a extremo
```

## Licencia

[MIT](LICENSE) © Colaboradores de ZeroG-AGY-Toolkit

## Agradecimientos

- [Google Antigravity](https://antigravity.google/) — lo que ZeroG mejora. Google y Antigravity son marcas comerciales de Google LLC; ZeroG no está afiliado a Google.
- [agy-powertools](https://github.com/WhiteBr1ck/agy-powertools) — la estructura de este README y de su sección de instalación se inspiró en él (no se usa nada de su código, comandos ni recursos).
- Dependencias de código abierto: [React](https://react.dev/), [Vite](https://vite.dev/), [esbuild](https://esbuild.github.io/), [zod](https://zod.dev/), [Lucide](https://lucide.dev/), [Vitest](https://vitest.dev/), [TypeScript](https://www.typescriptlang.org/), [pnpm](https://pnpm.io/).
- Insignias de [Shields.io](https://shields.io/); el código de conducta se inspira en el [Contributor Covenant](https://www.contributor-covenant.org/).
