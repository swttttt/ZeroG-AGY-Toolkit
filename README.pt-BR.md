[简体中文](README.md) | [English](README.en.md) | [繁體中文](README.zh-TW.md) | [Français](README.fr.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Deutsch](README.de.md) | [Español](README.es.md) | [Русский](README.ru.md) | [Tiếng Việt](README.vi.md) | **Português (BR)** | [Türkçe](README.tr.md) | [ไทย](README.th.md)

<p align="center">
  <img src="assets/README-Banner.png" alt="ZeroG-AGY-Toolkit — Zero Gravity. Maximum Productivity.">
</p>

<p align="center">
Um kit de aprimoramento local-first feito para o <b>Google Antigravity</b>.<br>
Análise de cota e custo · efeitos Zero-G e aprimoramentos da janela · troca de conta com um clique · proxy independente sem TUN · a interface do Antigravity em 12 idiomas · assistentes de IA opcionais
</p>

<p align="center">
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/releases/latest"><img src="https://img.shields.io/github/v/release/swttttt/ZeroG-AGY-Toolkit?sort=semver&style=flat-square" alt="Latest release"></a>
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/releases"><img src="https://img.shields.io/github/downloads/swttttt/ZeroG-AGY-Toolkit/total?style=flat-square" alt="Downloads"></a>
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/swttttt/ZeroG-AGY-Toolkit/ci.yml?branch=main&label=CI&style=flat-square" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/swttttt/ZeroG-AGY-Toolkit?style=flat-square" alt="License"></a>
  <a href="docs/COMPATIBILITY.md"><img src="https://img.shields.io/badge/platforms-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20WSL2-6d70f5?style=flat-square" alt="Platforms"></a>
  <a href="#por-que-o-zerog"><img src="https://img.shields.io/badge/languages-18-6d70f5?style=flat-square" alt="18 idiomas de interface"></a>
</p>

<p align="center">
  <a href="#destaques">Destaques</a> ·
  <a href="#capturas-de-tela">Capturas de tela</a> ·
  <a href="#efeitos-zero-g">Efeitos Zero-G</a> ·
  <a href="#instalação-e-desinstalação">Instalação</a> ·
  <a href="#privacidade-e-segurança">Privacidade e segurança</a> ·
  <a href="docs/COMPATIBILITY.md">Compatibilidade</a> ·
  <a href="CHANGELOG.md">Histórico de alterações</a>
</p>

---

## Destaques

- **Cota e custo de ponta a ponta**: cota, tokens, cache, contexto, latência do primeiro token e estimativas de custo em um só painel, cada número com a sua fonte (Oficial / Log / Estimativa); as chamadas de subagentes, da CLI `agy` e das pré-verificações de segurança também contam.
- **Parte do próprio Antigravity**: abra o ZeroG pela barra lateral esquerda do Antigravity; no modo avançado, o halo de cota, o painel de visão geral e os números sob cada resposta aparecem direto na janela do Antigravity, e a própria interface do Antigravity pode ser traduzida para 12 idiomas.
- **Efeitos Zero-G**: luz de cometa, espera em âmbar, o orbe de fase — uma olhada basta para saber o que o agente está fazendo e se está esperando por você.
- **Contas e instâncias**: troca de conta com um clique, leituras em segundo plano da cota das outras contas, uma sugestão ou uma troca automática quando a cota fica baixa; várias instâncias do Antigravity; sincronização do login com hosts SSH e com o WSL2.
- **Proxy independente sem TUN**: todo o Antigravity por um proxy HTTP / HTTPS / SOCKS5, credenciais por um relay local em vez da linha de comando; detecção de portas, teste de conexão, HTTP/1.1 forçado.
- **Assistentes de IA opcionais (desativados por padrão)**: com o seu próprio provedor de modelos, traduza o raciocínio e os títulos da barra lateral, complete com `Tab`, aprimore prompts ou entregue uma tarefa à Codex CLI / Claude Code CLI do seu computador; as chaves ficam neste computador.

## Capturas de tela

Todas as capturas mostram o ZeroG real com dados reais do Antigravity; contas, projetos, títulos de conversas, caminhos e mensagens de commit estão desfocados.

![Central de controle](screenshots/en/dashboard.png)

| | |
|---|---|
| ![Uso](screenshots/en/usage.png)<br>**Uso**: tokens, cache, latência e estimativas de custo | ![Cota](screenshots/en/quota.png)<br>**Cota**: quanto resta, ritmo, previsão de esgotamento |
| ![Contas](screenshots/en/accounts.png)<br>**Contas**: plano, verificação de integridade, troca com um clique | ![Interface nativa](screenshots/en/native-ui.png)<br>**Interface nativa**: componentes na janela do Antigravity |

<details>
<summary>Mostrar as outras 6 páginas</summary>

| | |
|---|---|
| ![Contexto](screenshots/en/context.png)<br>**Contexto**: estrutura da janela, crescimento e integridade | ![Sessões](screenshots/en/sessions.png)<br>**Sessões**: buscar, organizar, ramificar e exportar |
| ![Central de tarefas](screenshots/en/tasks.png)<br>**Central de tarefas**: agentes nativos, planos e chamadas de ferramentas | ![Projetos](screenshots/en/projects.png)<br>**Projetos**: conversas, tokens, linha do tempo de commits do Git |
| ![Prompts](screenshots/en/prompts.png)<br>**Prompts**: modelos por cenário e histórico de prompts | ![Aparência](screenshots/en/appearance.png)<br>**Aparência**: tema, animações, densidade, idioma |

</details>

## Efeitos Zero-G

Ficar bonito é só um bônus: cada luz fica de olho no agente por você. Nada de voltar para ler o log; uma olhada na caixa de entrada e na barra lateral basta para saber o que ele está fazendo e se está esperando por você.

![Enquanto o agente trabalha, um cometa percorre a caixa de entrada e a linha da conversa na barra lateral, o orbe sob a caixa muda de forma a cada passo, e tudo fica âmbar quando ele espera uma aprovação](assets/showcase/en/running.gif)

- **Luz de cometa**: Enquanto o agente trabalha, um cometa percorre a borda da caixa de entrada e a linha da conversa na barra lateral acende junto, com o tempo de execução e o progresso do plano. A luz fica na borda e logo fora dela, nunca sobre o que você digita.
- **Âmbar quer dizer que é a sua vez**: Quando o agente para em um passo que precisa da sua aprovação, a luz e o cronômetro ficam âmbar e a borda respira devagar. Com várias conversas rodando, a que está esperando por você aparece num relance.
- **Orbe de fase**: Nove partículas sob a caixa de entrada que assumem uma forma diferente para cada tipo de passo, ao lado do arquivo sendo lido ou do comando sendo executado.

<p align="center">
  <img src="assets/showcase/en/phase-orb.gif" width="600" alt="As nove formas do orbe de fase: pensando, lendo, buscando, editando, executando um comando, navegando, chamando MCP, atualizando o plano, esperando por você">
</p>
<p align="center"><sub>As nove formas ampliadas 6 vezes; o orbe pequeno de cada célula é o tamanho real dele sob a caixa de entrada (16 px).</sub></p>

| ![Cinco paletas](assets/showcase/en/palettes.gif) | ![Halo de cota](assets/showcase/en/quota-halo.gif) |
|---|---|
| **Cinco paletas, três intensidades**: Órbita, Aurora, Laguna, Nanquim ou a cor do tema do Antigravity; Leve, Padrão ou Forte, com velocidade de 50 a 200%. | **Halo de cota**: A linha fina ao longo da caixa de entrada é o que resta da cota do modelo selecionado (ela cede a borda ao cometa enquanto o agente trabalha). Ela encolhe do centro do topo para os dois lados, fica quente abaixo da metade e vermelha quando está quase no fim. Também pode mostrar dois anéis: a janela de cota mais curta por dentro e a mais longa por fora. |

Esses efeitos fazem parte do modo avançado: com o modo avançado ligado, todos ficam ativos, e cada um pode ser desligado separadamente em Ajustes → Interface nativa. Se o sistema estiver configurado para reduzir movimento, o cometa para e a borda mantém uma cor fixa; enquanto a janela do Antigravity está minimizada, a animação fica pausada.

<sub>Os GIFs são gravações do próprio código do ZeroG dentro da janela, renderizado ao vivo; a janela do Antigravity em volta é uma reprodução simplificada, e os títulos de conversa, arquivos e comandos são exemplos.</sub>

## Recursos

### O painel do ZeroG (barra lateral esquerda ou painel auxiliar do Antigravity)

O ZeroG tem a própria entrada na barra lateral esquerda do Antigravity (o MCP App do próprio plugin, `zerog_panel`): um clique o abre como página inteira dentro do Antigravity. O painel auxiliar continua funcionando como antes.

| Página | O que mostra |
|---|---|
| Central de controle | Conexão, conta e plano, modelo atual, sessões em execução, cota restante e contagem regressiva até o reinício, tokens de hoje e dos últimos 7/30 dias, taxa de acerto de cache, latência do primeiro token e velocidade de saída, tendência de uso, mapa de calor de atividade, distribuição por modelo; os cartões podem ser reordenados e ocultados |
| Uso | Tokens de entrada / saída / raciocínio / cache, por hora até por ano; filtros cruzados por modelo, sessão, projeto e conta; lista de requisições por chamada (novas tentativas, perdas de cache e compactações marcadas); subagentes (ainda contados depois que o Antigravity os descarrega), chamadas da CLI `agy` e das pré-verificações de segurança; estimativas de custo a partir de preços oficiais embutidos, em 16 moedas; exportação CSV / JSON; uso entre dispositivos e de hosts SSH opcional |
| Contexto | Uso da janela, estrutura pelas categorias do próprio Antigravity, curva de crescimento, mensagens mais pesadas, integridade, turnos restantes (com a base do cálculo) |
| Cota | Cada janela de cada grupo de cota com o tempo até o reinício, histórico, previsão de esgotamento pelo ritmo recente, alertas de cota baixa |
| Sessões | Busca oficial do Antigravity mais um índice local de texto completo, filtros, estrela / fixar / arquivar, tags e grupos, ramificar a partir de qualquer turno, exportação Markdown / JSON, ações em lote |
| Central de tarefas | Agentes nativos e subagentes em execução, aguardando aprovação ou ociosos; linha do tempo paralela; o plano que o agente escreveu; linha do tempo das chamadas de ferramentas e motivos de falha; MCP e tarefas em segundo plano; parar pela API oficial após confirmação |
| Contas | Conta atual, contas já vistas com a última leitura de cota de cada uma, notas e grupos, verificação de integridade; **troca de conta com um clique** (Windows; experimental no macOS e no Linux); leitura em segundo plano da cota das contas sem login ativo pelo serviço do Antigravity para desktop (com `agy` como alternativa) (desativada por padrão); quando a conta ativa fica com pouca cota, uma sugestão ou uma troca automática para a conta salva com mais cota restante; um proxy por conta; login em hosts SSH |
| Instâncias | Várias janelas do Antigravity lado a lado, cada uma com a própria pasta de dados (`--user-data-dir`), nome, pasta a abrir, proxy e argumentos extras; todas compartilham um único login do Google, então separam projetos e configurações, não contas |
| Projetos | Por espaço de trabalho: conversas, tokens, custo estimado, commits do Git e contagem de linhas, linha do tempo de atividade |
| Prompts | 10 modelos de cenário embutidos, seus próprios modelos, `{{variables}}`, modelos por projeto, histórico de prompts; inseridos na caixa de entrada, nunca enviados em seu nome |
| Central de atualizações | Procura novas versões no GitHub Releases, atualização com um clique, progresso, histórico de atualizações; reversão automática quando uma nova versão não inicia, `--restore` para voltar manualmente |
| Ajustes | 18 idiomas de interface, tema, animações, densidade, ícone na bandeja / barra de menus, interface nativa, rede e proxy, IA e modelos externos, regras do agente, linha de comando e MCP, preços e moedas, privacidade e dispositivos (hosts SSH, WSL2), atualizações, diagnóstico (com a verificação de compatibilidade), importação / exportação de configurações e cópias |

`Ctrl/⌘ + K` abre a paleta de comandos em qualquer lugar.

### Dentro da janela do Antigravity (modo avançado)

Cada item tem seu próprio interruptor, se desliga sozinho em caso de erro e desaparece quando desativado:

- **Caixa de entrada e cota**: bateria de cota e cartão de cota, o **halo de cota**, uma referência de ritmo uniforme de 7 dias e as duas janelas de cota do Gemini, cota no menu de modelos; avisos de contexto com um limite alvo de contexto opcional (256K / 500K / 1M), um alerta quando o fluxo da resposta trava.
- **Visão geral e conversa**: o painel de visão geral (a tarefa atual, o plano e um registro passo a passo, contexto, uso dos subagentes; pode ficar fixo em janelas estreitas); estatísticas da conversa (branch e alterações do Git, gráfico de turnos / tokens / custo / velocidade); modelo, tokens, acertos de cache, custo estimado e o detalhamento de cache de cada chamada sob cada resposta; blocos de raciocínio expandidos e cartões MCP concluídos recolhidos automaticamente.
- **Barra lateral**: status e animações de execução (cronômetro, progresso do plano, aguardando aprovação), datas de criação antes dos títulos, um grupo fixo de tarefas em execução, quantas linhas cada projeto mostra, contagem de não lidas no título da janela; solte uma pasta na barra lateral para começar um projeto.
- **Edição e arquivos**: editar uma mensagem no lugar (ramificando a partir daquele passo); arquivos grandes soltos ou colados viram referências nativas de arquivo, colagens longas viram arquivos; uma barra de ferramentas ao passar o mouse sobre os chips de arquivo e os links `file://` (visualizar, abrir no app padrão, mostrar no gerenciador de arquivos, copiar o caminho, inserir na caixa de entrada); visualização offline de `.xlsx` / `.csv` / `.tsv` / `.docx` e de `.html` locais em sandbox; um menu de contexto de arquivos.
- **Busca e Git**: resultados locais de texto completo dentro da própria caixa de busca do Antigravity; buscar e trocar branches do Git.
- **Aparência e controles**: temas predefinidos (`native` / `oled` / `grayscale` / `nord` / `warm`) com sua própria cor de destaque, raio e CSS; seletor de fontes instaladas; paleta de comandos na janela (`Ctrl/⌘ + Shift + K`), ações rápidas e uso de hoje na barra de título, atalhos personalizados; exportação de conversas (Markdown / JSON, com chamadas de ferramentas e raciocínio, se você quiser).
- **A interface do Antigravity em 12 idiomas**: menus, configurações, diálogos, aprovações, páginas de cota e de plano, com horas e datas no formato local e um dicionário personalizado; conversas, código, nomes de arquivos e os seus próprios títulos ficam como estão.

### Rede e proxy (sem TUN)

Ajustes → Rede e proxy: faça todo o Antigravity passar por um proxy HTTP, HTTPS, SOCKS5 ou SOCKS5h sem ativar um TUN no sistema inteiro. Um proxy com usuário e senha passa por um relay que o ZeroG executa em `127.0.0.1`, então as credenciais nunca aparecem em flags de inicialização, atalhos, logs, exportações ou sincronização. Detecte portas de proxy locais comuns, teste a conexão ao vivo e force HTTP/1.1 (`--disable-http2` + `GODEBUG=http2client=0`) para evitar travamentos do HTTP/2 atrás de alguns proxies; depois reinicie o Antigravity pelo proxy com um clique ou grave o proxy no iniciador da área de trabalho. Cada conta e cada instância também pode ter o próprio proxy.

### Assistentes de IA e subagentes externos (desativados por padrão)

Ajustes → IA e modelos externos: conecte o seu próprio provedor de modelos (OpenAI Chat, OpenAI Responses, Anthropic, Gemini ou a URL de um gateway compatível) e ative o que quiser: tradução do raciocínio, tradução de títulos em outros idiomas na barra lateral (restaurados ao desativar), complemento com `Tab` na caixa de entrada, um botão de aprimoramento de prompt; ou entregue uma tarefa independente à Codex CLI, à Claude Code CLI ou a um modelo personalizado instalados no seu computador. As chaves de API ficam neste computador, mascaradas na interface e fora de logs, exportações e sincronização entre dispositivos. Nada é enviado até você configurar; as análises e os aprimoramentos do ZeroG nunca dependem desses recursos.

### Regras do agente (desativadas por padrão)

Dois hábitos de trabalho para os agentes do Antigravity: "Atualizações de progresso" e "Busca e leitura eficientes". As regras são gravadas, como descreve a documentação do Antigravity, em `rules/` dentro da pasta do próprio plugin do ZeroG e apagadas quando desativadas; as solicitações e aprovações do Antigravity não são alteradas.

### Linha de comando e MCP

Enquanto o ZeroG está rodando, o comando `zerog` no terminal mostra status, cota, contas, uso e tarefas em andamento (`status`, `quota`, `accounts`, `usage`, `tasks`, todos com `--json`), e `zerog switch <conta> --yes` troca de conta; o servidor MCP somente leitura `zerog-mcp` oferece os mesmos dados a outros agentes de programação e não pode alterar nada. Os iniciadores ficam em `~/.zerog/bin` (gravados pelo ZeroG instalado quando o Antigravity o inicia); Ajustes → Agente → Linha de comando e MCP mostra os caminhos e uma configuração MCP para copiar. A entrada da barra lateral esquerda é um MCP App que vem com o plugin do ZeroG, declarado no próprio `mcp_config.json` do plugin; o ZeroG nunca edita a configuração MCP do Antigravity nem de nenhum outro programa.

### Extensões

Outros plugins podem conviver com o ZeroG seguindo o [contrato de extensões](docs/EXTENSIONS.en.md): marque os seus próprios nós com `[data-zg-ext-root]` e o ZeroG nunca os traduz nem os redesenha; use as variáveis de tema `--zg-*` para acompanhar os temas predefinidos do ZeroG. O registro fica em [plugins/registry.json](plugins/registry.json).

## Por que o ZeroG

- **Feito para o Antigravity**: as análises e os aprimoramentos principais servem só ao Antigravity, com cada número vindo da API e dos arquivos locais dele; nada de painel genérico para várias IDEs. Os assistentes de IA opcionais e os subagentes externos vêm desativados e só funcionam depois que você os configura.
- **Dados em que você pode confiar**: cada número diz de onde vem — **Oficial** (retornado pelo servidor de linguagem), **Log** (extraído dos logs locais), **Estimativa** (com sua base e faixa). Nada de tokens, cotas, custos ou progresso inventados.
- **Local-first, sem telemetria**: nenhum histórico de chat, código-fonte ou dado de conta sai do seu computador.
- **Nunca quebra o host**: os componentes da janela se desligam sozinhos em caso de erro; a pasta de instalação do Antigravity, o `config.json` e as conversas nunca são modificados, e o login só muda numa troca de conta (feita por você ou pela troca automática que você ativou).
- **Acompanha o Antigravity**: depois que o Antigravity é atualizado, o ZeroG faz uma verificação de compatibilidade somente leitura (Ajustes → Diagnóstico → Compatibilidade); a troca de conta fica pausada numa versão ainda não verificada, e os componentes cujas partes da janela sumiram se desligam sozinhos.
- **Atualizações automáticas seguras**: só pelo GitHub Releases oficial, verificação SHA-256 e da assinatura Ed25519 (uma versão sem assinatura válida nunca é instalada), instalação ao lado da versão em execução, reversão automática em caso de falha; nunca fecha o Antigravity nem um agente em execução.
- **Leve**: o serviço em segundo plano usa cerca de 0,1 % de um núcleo quando ocioso e 60–90 MB de memória; os componentes da janela são renderizados em cerca de 1,6 ms ([medições](docs/performance.md)).
- **18 idiomas**: 简体中文, 繁體中文, English, 日本語, 한국어, Español, Français, Deutsch, Português (Brasil), Русский, Italiano, Tiếng Việt, Türkçe, Polski, Čeština, العربية (layout da direita para a esquerda), Bahasa Indonesia, ไทย — no painel e nos componentes do ZeroG dentro da janela do Antigravity, seguindo o idioma do sistema por padrão. A interface do próprio Antigravity (modo avançado) tem tradução embutida para 12 idiomas: 简体中文, 繁體中文, 日本語, 한국어, Español, Français, Deutsch, Português (Brasil), Русский, Tiếng Việt, Türkçe, ไทย; os textos novos da interface de cada versão do Antigravity são adicionados aos 12.

## Instalação e desinstalação

### Requisitos

> - **Antigravity** 2.38 ou posterior, iniciado pelo menos uma vez (verificado com a 2.38.0).
> - **Windows** 10 / 11 (x64); **macOS** 11+ (Apple Silicon, Intel); **Linux**: Ubuntu 22.04 / 24.04 LTS testados na CI, outras distribuições experimentais; **WSL2**: experimental, o ZeroG fica no lado em que o Antigravity roda.
> - **Node.js**: não é necessário para o pacote da release — sem Node.js 22.13+, o instalador usa o runtime que vem com o Antigravity (somente leitura, nunca alterado). Compilar a partir do código-fonte exige Node.js 22.13+ e pnpm.
> - **Sem** `npm install`, **sem** direitos de administrador / root (só a etapa `apt install` do `.deb` precisa de `sudo`).
> - **Rede**: só para baixar; o próprio ZeroG roda offline, a verificação de atualizações acessa `api.github.com` (pode ser desativada), e todo o resto só acontece se você ativar — veja [Privacidade e segurança](#privacidade-e-segurança).
>
> Quão bem cada sistema é testado: [Compatibilidade](#compatibilidade).

### Opção 1: baixe um pacote (o mais simples)

Baixe o arquivo do seu sistema na [versão mais recente](https://github.com/swttttt/ZeroG-AGY-Toolkit/releases/latest):

| Sistema | Arquivo | Como |
|---|---|---|
| Windows | `ZeroG-AGY-Toolkit-vX.Y.Z-windows-setup.exe` | Clique duas vezes nele |
| macOS | `ZeroG-AGY-Toolkit-vX.Y.Z-macos.dmg` | Abra-o e clique duas vezes em `Install ZeroG.command` |
| macOS (Homebrew) | — | `brew tap swttttt/zerog https://github.com/swttttt/ZeroG-AGY-Toolkit && brew install --cask zerog-agy-toolkit` |
| Debian / Ubuntu | `ZeroG-AGY-Toolkit-vX.Y.Z-linux.deb` | `sudo apt install ./ZeroG-AGY-Toolkit-vX.Y.Z-linux.deb` e depois cada usuário executa `zerog-agy-install` |
| Outros Linux, WSL2 | `ZeroG-AGY-Toolkit-vX.Y.Z-universal.zip` | Descompacte e execute `./install.sh` (veja a opção 3) |

Todos executam o mesmo instalador e estão listados no `SHA256SUMS.txt` assinado da release. Os pacotes não têm assinatura Authenticode nem da Apple, então o Windows SmartScreen ou o macOS Gatekeeper pede confirmação na primeira abertura; onde clicar: [docs/INSTALL.md](docs/INSTALL.md#packages).

### Opção 2: deixe seu agente instalar

Envie isto para o agente do Antigravity (ou para qualquer agente de programação local que você use):

```text
Instale (ou atualize) o ZeroG-AGY-Toolkit, o plugin do Google Antigravity, neste computador.
Siga https://github.com/swttttt/ZeroG-AGY-Toolkit/blob/main/docs/INSTALL_AGENT.md à risca:
1. Leia primeiro o README do ZeroG e esse guia.
2. Verifique o sistema operacional, se isto é WSL e se a pasta de perfil do Antigravity existe.
3. Verifique as dependências (Node.js é opcional, o Linux precisa de unzip); não instale nada por conta própria.
4. Obtenha a versão estável mais recente somente em github.com/swttttt/ZeroG-AGY-Toolkit/releases.
5. Confira o SHA-256 do zip com o SHA256SUMS.txt; se não bater, pare e me avise.
6. Execute primeiro o instalador do próprio pacote com --doctor (-Doctor no Windows) e só depois instale.
7. Mantenha minhas configurações do ZeroG, registros de contas, histórico de conversas e outros plugins.
8. Não modifique os arquivos de programa nem as configurações do Antigravity; não feche nem reinicie o Antigravity ou agentes em execução.
9. Nunca envie um download por pipe para um shell; nunca use direitos de administrador.
10. Execute o doctor de novo ao final para verificar a versão e se o plugin carrega.
11. Informe a versão instalada, a versão que ela substituiu, onde está o backup e o que eu ainda preciso fazer (ativar o plugin em Customizations ou reiniciar o sidecar do ZeroG).
```

As regras completas para o agente e o comando de cada etapa: [docs/INSTALL_AGENT.md](docs/INSTALL_AGENT.md).

### Opção 3: linha de comando

Baixe a versão estável mais recente, verifique o SHA-256, descompacte e instale. Abra a seção do seu sistema:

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

`-ExecutionPolicy Bypass` vale apenas para esse processo do PowerShell; nenhuma configuração do sistema é alterada.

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

O ZeroG precisa ser instalado no lado em que o Antigravity roda. Verifique primeiro e depois escolha:

```sh
./install.sh --doctor                 # na pasta descompactada: verifica o WSL e o Antigravity nos dois lados
./install.sh --target windows         # o Antigravity roda no Windows (também quando seus projetos ficam no WSL)
./install.sh --target linux           # o Antigravity roda dentro desta distribuição WSL (WSLg)
```

Sem `--target`, o instalador explica a situação e para quando o Antigravity está só no Windows, em vez de instalar no sistema de arquivos do Linux; quando ele está nos dois lados, o instalador pede que você escolha.

</details>

**Depois da primeira instalação, ative-o no Antigravity** (o ZeroG nunca altera as configurações do Antigravity por você): Antigravity → **Customizations** (ou abra `customization://zerog`) → ative o plugin **ZeroG-AGY-Toolkit** e o sidecar dele → abra o ZeroG pela entrada dele na barra lateral esquerda ou pelo painel auxiliar.

**Instalar por cima de uma versão existente** é uma atualização: as configurações e os registros do ZeroG são mantidos (em `~/.gemini/antigravity/sidecar_data/zerog`), as conversas do Antigravity e os outros plugins não são tocados, e a versão substituída é guardada como backup em `~/.zerog/backups`. Com o Antigravity em execução, a nova versão é instalada ao lado da antiga e só o serviço do próprio ZeroG reinicia — sem precisar reiniciar o Antigravity. Verifique a instalação com `-Doctor` / `--doctor`; restaure o backup mais recente com `-Restore` / `--restore`. Detalhes: [docs/INSTALL.md](docs/INSTALL.md).

### Atualização e desinstalação

**Atualizações** (a partir da 0.4.0): cerca de 90 segundos depois de iniciar e, em seguida, a cada hora, o ZeroG consulta o GitHub Releases oficial. Uma nova versão aparece no canto inferior direito do painel como "Nova versão disponível", com **Atualizar agora**, **Lembrar mais tarde** e **Ver histórico de alterações**; você também pode verificar manualmente em barra lateral → Central de atualizações ou em Ajustes → Atualizações. Na janela do Antigravity, uma nova versão aparece como botão na barra de título, com um cartão de atualização que abre sozinho uma vez: as duas versões, a data de lançamento, as novidades no idioma da sua interface, se o pacote é assinado e o tamanho dele. Depois de **Atualizar agora**, o cartão mostra o progresso geral e as quatro etapas (baixar, verificar, instalar, reiniciar), e o botão da barra de título, um anel de progresso; **Mais tarde** o esconde por um dia, **Pular esta versão** deixa de oferecer essa versão. Uma atualização baixa → verifica o SHA-256 e a assinatura Ed25519 → faz backup → instala ao lado da versão em execução → reinicia só o serviço do ZeroG. Se a nova versão não carregar, travar ao iniciar ou falhar nas próprias verificações, a versão anterior volta automaticamente. A versão anterior fica guardada até a próxima atualização se confirmar, e Ajustes → Atualizações → **Reverter para a v…** volta para ela (seus dados ficam como estão). O backup completo em `~/.zerog/backups` também continua guardado; para reinstalá-lo:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -Restore
```

```sh
./install.sh --restore
```

A 0.3.x não tem atualizador embutido: instale a 0.4.0 uma vez como mostrado acima. Como as atualizações funcionam, todas as configurações e o que acontece em caso de falha: [docs/UPDATE.md](docs/UPDATE.md).

**Desinstalação** (execute na pasta da release descompactada):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\uninstall.ps1               # Windows: mantém as configurações e os registros do ZeroG
powershell -NoProfile -ExecutionPolicy Bypass -File .\uninstall.ps1 -RemoveData   # Windows: apaga-os também
```

```sh
./uninstall.sh                     # macOS / Linux: mantém as configurações e os registros do ZeroG
./uninstall.sh --remove-data       # macOS / Linux: apaga-os também
./uninstall.sh --target windows    # WSL2: remove a cópia instalada no lado do Windows
```

A desinstalação move a pasta do plugin para `~/.zerog/backups` (traga-a de volta com `--restore`), restaura os atalhos do Antigravity que o ZeroG alterou (Windows), remove o iniciador criado pelo ZeroG (macOS) e apaga os logins salvos para a troca com um clique (`zerog-agy:*` no Gerenciador de Credenciais do Windows; as entradas do serviço `zerog-agy` no chaveiro do macOS ou do Linux; `~/.zerog/vault` onde não há chaveiro); também fecha o ícone da bandeja e remove os iniciadores de linha de comando de `~/.zerog/bin`. Ela **nunca toca** nas conversas do Antigravity, no `config.json`, no login do próprio Antigravity nem em outros plugins. Com o Homebrew: `brew uninstall --cask zerog-agy-toolkit`; com o `.deb`, cada usuário executa antes `zerog-agy-uninstall`. Detalhes: [docs/UNINSTALL.md](docs/UNINSTALL.md).

## Compatibilidade

| Sistema | Status | Observações |
|---|---|---|
| Windows 11 x64 | **Verificado** | Usado no dia a dia pelos mantenedores com o Antigravity 2.38.0; testado na CI |
| Windows 10 x64 | **CI** | Runner Windows Server 2022 |
| macOS 11+ Apple Silicon | **CI** | Instalador, atualizador e serviço testados na CI; ainda não executado com o Antigravity em um Mac |
| macOS 11+ Intel | Experimental | Sem runner Intel na CI |
| Ubuntu 22.04 / 24.04 x64 | **CI** | Ainda não executado com o Antigravity para Linux |
| Outros Linux, ARM | Experimental | |
| WSL2 | Experimental | Detecção de cenário e `--target` implementados, ainda não testados em uma máquina com WSL2 |

**Verificado** = usado pelos mantenedores com um Antigravity real; **CI** = o instalador, as atualizações pelo app (de ponta a ponta) e o serviço do ZeroG são testados nesse sistema no GitHub Actions a cada mudança; **Experimental** = implementado, não testado. A troca de conta com um clique está verificada no Windows e é experimental no macOS e no Linux (testada com substitutos, ainda não com um Antigravity real); o modo avançado tem, no macOS, reinício com um clique, o iniciador "Antigravity (ZeroG)" e um reinício opcional na inicialização a frio e, no Linux, reinício com um clique e um iniciador XDG `.desktop` — nenhum dos dois ainda executado com um Antigravity real. A tabela completa de recursos por sistema: [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md).

## Configuração

Tudo fica na página **Ajustes** do ZeroG: com busca em todas as seções; uma importação lista o que vai mudar; uma cópia é guardada antes de qualquer coisa ser sobrescrita (as 10 últimas).

| Configuração | Padrão | |
|---|---|---|
| Aparência | Seguir o sistema | Tema, animações, densidade, idioma da interface (segue o idioma de exibição do sistema por padrão; inglês quando o ZeroG não o tem) |
| Tradução da interface do Antigravity | Ativado | Para o idioma da interface do ZeroG (12 embutidos); como os componentes da janela, requer o Antigravity iniciado com a porta de depuração; no Windows, um reinício após a instalação |
| Interface nativa (modo avançado) | Desativado | Requer o Antigravity iniciado com `--remote-debugging-port=0`: reinício com um clique, o parâmetro no atalho (Windows), o iniciador "Antigravity (ZeroG)" ou o reinício na inicialização a frio (desativado) no macOS, um iniciador `.desktop` no Linux, ou manualmente; um interruptor por componente da janela, temas predefinidos e CSS personalizado |
| Rede e proxy | Desativado | Proxy independente (http / https / socks5 / socks5h, credenciais permitidas), detecção de portas locais, teste de conexão, HTTP/1.1 forçado, reiniciar pelo proxy ou gravá-lo no iniciador |
| IA e modelos externos | Desativado | Seus próprios provedores de modelos e chaves (guardados neste computador), tradução do raciocínio, tradução de títulos, complemento com `Tab`, aprimoramento de prompts, subagentes externos |
| Regras do agente | Desativado | Atualizações de progresso, busca e leitura eficientes |
| Estimativas de custo | Preços oficiais embutidos | Base de preço, sua própria tabela de preços, 16 moedas e taxas de câmbio (digitadas ou taxas de referência do BCE, sob demanda) |
| Privacidade e dados | Local | Índice de busca local, uso entre dispositivos e sincronização de configurações (desativados), uso da CLI `agy` e das pré-verificações de segurança, uso de hosts SSH (sem precisar do ZeroG lá), sincronização de login com o WSL2 |
| Atualizações | Automáticas, Estável, 1 hora | Canal (Estável / Beta), intervalo, perguntar antes de baixar, instalar após o download (desativado), reverter em caso de falha (ativado), histórico de atualizações |
| Diagnóstico | — | Verificações de conexão, verificação de compatibilidade, desempenho, exportação de diagnóstico (sem conversas, prompts, endereços de e-mail ou credenciais) |

Onde ficam as coisas: o plugin em `~/.gemini/config/plugins/zerog`; as configurações e os registros do ZeroG em `~/.gemini/antigravity/sidecar_data/zerog`; backups, downloads de atualizações e o estado do modo avançado em `~/.zerog`.

## Arquitetura

```mermaid
flowchart LR
  subgraph AG["Google Antigravity"]
    LS["Servidor de linguagem<br>(Connect RPC)"]
    WIN["Janela do Antigravity"]
    SC["Host de sidecars"]
  end
  subgraph Z["Plugin do ZeroG (zerog)"]
    BOOT["Carregador de inicialização<br>sidecars/hub/main.mjs"]
    APP["Versão ativa<br>app/{versão}/server.mjs"]
    UI["Painel do ZeroG<br>React 19"]
    MCPAPP["Entrada da barra lateral esquerda<br>MCP App"]
    NAT["Componentes na janela<br>(modo avançado)"]
    UPD["Atualizador"]
  end
  GH["GitHub Releases"]
  SC -->|inicia| BOOT -->|active.json| APP
  APP -->|consultas somente leitura| LS
  APP --> UI
  MCPAPP -->|token local| APP
  APP -->|CDP, loopback| NAT --> WIN
  UPD -->|SHA-256 / Ed25519| GH
  UPD -->|slot da nova versão + reinício do sidecar| SC
```

- **Serviço**: TypeScript no Node.js 22.13+ (iniciado com o runtime embutido no Antigravity), escutando apenas em `127.0.0.1`, com toda requisição levando o token do host; os dados do host são verificados com esquemas zod tolerantes, e mudanças na API são sinalizadas na página de diagnóstico.
- **Interface**: React 19, Vite, gráficos em SVG puro, design tokens, 18 idiomas (a verificação de tipos mantém as chaves de todos os idiomas idênticas).
- **Modo avançado**: componentes inseridos pela própria porta de depuração do Antigravity, em um mundo isolado; os seletores da interface do Antigravity ficam em `src/shared/host-anchors.ts`.
- **Slots de versão**: cada versão fica em `sidecars/hub/app/<version>/` e o carregador de inicialização inicia a que estiver indicada em `active.json`; uma nova versão fica em período de experiência até se confirmar; caso contrário, a anterior volta.
- **Adaptador de plataforma** (`src/platform/`): detecção do sistema, caminhos, espaço livre e reinício do serviço do ZeroG em um só lugar.

Estrutura: `src/host` (adaptador do host) · `src/core` (uso, contexto, cota, projetos) · `src/agents` (central de tarefas) · `src/native` (modo avançado) · `src/update` (atualizador) · `src/platform` (adaptador de plataforma) · `src/installer` (instalador) · `src/server` (serviço HTTP e armazenamento) · `src/cli` (linha de comando, MCP e MCP App) · `ui/src` (interface) · `tests` (vitest).

## Privacidade e segurança

- Roda apenas no seu computador, **sem telemetria**; nenhum histórico de chat, código-fonte ou dado de conta é enviado.
- Só um tipo de acesso à rede vem ativado por padrão: as verificações de atualização (a lista pública de releases do GitHub e os arquivos das releases; podem ser desativadas). Todo o resto só acontece quando você ativa ou clica: `api.frankfurter.dev` quando você pede taxas de câmbio (apenas códigos de moeda); depois que você configura um provedor de modelos e ativa um recurso de IA, o texto em que ele trabalha vai para o endpoint que você informou; o teste de conexão do proxy; os subagentes externos, em que a sua própria Codex CLI / Claude Code CLI acessa a rede por conta própria; as leituras em segundo plano, em que o serviço do Antigravity para desktop (com `agy` como alternativa) lê a cota de outras contas como o próprio cliente do Antigravity; a sincronização de login por SSH, a leitura remota e a sincronização de configurações, em que o seu próprio `ssh` se conecta ao host que você indicou.
- As atualizações vêm apenas do GitHub Releases deste repositório: SHA-256 e assinatura Ed25519 verificados (uma release sem assinatura válida nunca é instalada), downgrades recusados, descompactação estrita (sem path traversal, links ou bombas de compressão), instalação na própria pasta de versão, nenhum script de um pacote é executado, reversão automática em caso de falha.
- O serviço do próprio ZeroG escuta apenas em `127.0.0.1` e exige o token do host ou o token local (veja abaixo) em toda requisição no modo plugin; os logs são anonimizados (tokens, chaves, endereços de e-mail); os arquivos são gravados de forma atômica com modo 0600. As chaves de API e as credenciais de proxy ficam neste computador, fora de logs, exportações, diagnósticos e sincronização entre dispositivos.
- Somente leitura em relação ao Antigravity por padrão; só grava em ações que você confirma (parar um agente, estrela / arquivar / ramificar, inserir um prompt, modo avançado, trocar de conta, regras do agente) e na troca automática, se você a ativar. O ZeroG nunca aprova nada em seu nome.
- Os logins salvos para a troca com um clique ficam no armazenamento de credenciais do sistema (Gerenciador de Credenciais do Windows, chaveiro de início de sessão do macOS, Secret Service do Linux); no Linux sem chaveiro, são arquivos que só você pode ler (`~/.zerog/vault`). Nas leituras em segundo plano, o serviço para desktop ou `agy` roda numa pasta temporária que contém apenas o login daquela conta e é apagada depois; o ZeroG não guarda nenhum segredo OAuth nem contata o Google por conta própria.
- A linha de comando, o servidor MCP, a entrada da barra lateral esquerda e o ícone da bandeja acessam o ZeroG em `127.0.0.1` com o token local de `~/.zerog/endpoint.json`: só você pode ler esse arquivo, ele é novo a cada início e removido ao sair. Um programa deste computador que consiga lê-lo pode chamar todas as rotas da API do ZeroG, inclusive a troca de conta; só o servidor MCP é somente leitura.
- A sincronização de login com hosts SSH e com o WSL2 trafega só pela entrada padrão, nunca numa linha de comando, nem aqui nem lá; o SSH usa apenas chaves ou ssh-agent (nunca pede senha; chaves de host desconhecidas são recusadas). Cada ação exige confirmação; o log local `~/.zerog/ssh-sync.json` nunca contém o login.
- A porta de depuração do modo avançado escuta só localmente e páginas web não conseguem se conectar a ela, mas outros programas do computador conseguem; ative-o apenas se você confia nos softwares do seu computador. No Windows, quando o idioma da interface tem tradução embutida, a tradução da interface do Antigravity (ativada por padrão) adiciona essa porta sozinha aos atalhos do Antigravity; se você não quiser isso, desative a tradução em Ajustes → Interface nativa.

A auditoria completa: [docs/security.en.md](docs/security.en.md). Para relatar uma vulnerabilidade: [SECURITY.md](SECURITY.md).

## Perguntas frequentes

**O ZeroG é um produto oficial do Google?**
Não. O ZeroG é um projeto independente de código aberto, sem afiliação com o Google e sem endosso dele.

**Ele envia meus dados?**
Não. Sem telemetria, sem servidores. Por padrão, ele só verifica atualizações (pode ser desativado); taxas de câmbio, assistentes de IA, o teste do proxy, as leituras em segundo plano do Antigravity e a sincronização por SSH só acessam a rede quando você os ativa ou clica neles, e as requisições de IA vão apenas para o provedor de modelos que você configurou.

**Ele modifica o Antigravity?**
Ele nunca altera a pasta de instalação do Antigravity, o `config.json` nem as conversas; o login só muda quando você troca de conta (ou se ativou a troca automática). Os componentes da janela só são adicionados à página no modo avançado e desaparecem quando desativados.

**Uma atualização reinicia o Antigravity?**
Não. O ZeroG pede ao Antigravity que reinicie apenas o sidecar do próprio ZeroG; a janela do Antigravity e os agentes em execução não são afetados.

**Como atualizo a partir da 0.3.x?**
A 0.3.x não tem atualizador embutido: instale uma versão atual uma vez com um [pacote](#opção-1-baixe-um-pacote-o-mais-simples) ou pela [linha de comando](#opção-3-linha-de-comando); as versões seguintes são oferecidas no próprio app.

**Funciona no macOS e no Linux?**
Instala e roda nesses sistemas, o instalador e o atualizador são testados na CI, e o modo avançado fica a um clique nos dois; mas ainda não foi usado com um Antigravity real neles, e a troca de conta com um clique é experimental ali. Veja a [compatibilidade](docs/COMPATIBILITY.md) — relatos são bem-vindos.

**Por que os custos aparecem como "Estimativa"?**
O Antigravity não informa custos. O ZeroG os calcula a partir dos preços publicados pelos provedores e das contagens reais de tokens, e indica a fonte e a base dos preços.

**Algo deu errado — e agora?**
Consulte [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) e depois abra uma [issue](https://github.com/swttttt/ZeroG-AGY-Toolkit/issues) com o modelo correspondente, anexando o arquivo de Ajustes → Diagnóstico → Exportar diagnóstico.

## Roteiro

Próximos passos: rodar com o Antigravity no macOS, no Linux e no WSL2 (incluindo a troca de conta e o modo avançado) e marcá-los como verificados, acompanhar as novas versões do Antigravity, revisão das traduções por falantes nativos. Em avaliação: regras de automação, um relatório de diagnóstico de rede, relatórios semanais locais. Tudo: [ROADMAP.md](ROADMAP.md).

## Como contribuir

Contribuições são bem-vindas! Leia primeiro o [CONTRIBUTING.md](CONTRIBUTING.md) e o [código de conduta](CODE_OF_CONDUCT.md).

```sh
pnpm install --frozen-lockfile
pnpm dev      # API 127.0.0.1:47810 + interface 127.0.0.1:47811 (conexão somente leitura com o seu Antigravity)
pnpm check    # lint + verificação de tipos + testes + build + smoke test
pnpm e2e      # teste de atualização de ponta a ponta
```

## Licença

[MIT](LICENSE) © colaboradores do ZeroG-AGY-Toolkit

## Agradecimentos

- [Google Antigravity](https://antigravity.google/) — o que o ZeroG aprimora. Google e Antigravity são marcas comerciais da Google LLC; o ZeroG não é afiliado ao Google.
- [agy-powertools](https://github.com/WhiteBr1ck/agy-powertools) — a estrutura deste README e da sua seção de instalação foi inspirada nele (nenhum código, comando ou recurso dele é usado).
- Dependências de código aberto: [React](https://react.dev/), [Vite](https://vite.dev/), [esbuild](https://esbuild.github.io/), [zod](https://zod.dev/), [Lucide](https://lucide.dev/), [Vitest](https://vitest.dev/), [TypeScript](https://www.typescriptlang.org/), [pnpm](https://pnpm.io/).
- Badges do [Shields.io](https://shields.io/); o código de conduta é inspirado no [Contributor Covenant](https://www.contributor-covenant.org/).
