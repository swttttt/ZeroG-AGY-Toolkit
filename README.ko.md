[简体中文](README.md) | [English](README.en.md) | [繁體中文](README.zh-TW.md) | [Français](README.fr.md) | [日本語](README.ja.md) | **한국어** | [Deutsch](README.de.md) | [Español](README.es.md) | [Русский](README.ru.md) | [Tiếng Việt](README.vi.md) | [Português (BR)](README.pt-BR.md) | [Türkçe](README.tr.md) | [ไทย](README.th.md)

<p align="center">
  <img src="assets/README-Banner.png" alt="ZeroG-AGY-Toolkit — Zero Gravity. Maximum Productivity.">
</p>

<p align="center">
<b>Google Antigravity</b>를 위해 만든 로컬 우선 확장 도구 모음입니다.<br>
할당량과 비용 분석 · 무중력 효과와 창 확장 · 원클릭 계정 전환 · TUN 없는 독립 프록시 · Antigravity 인터페이스 12개 언어 번역 · 선택형 AI 보조 기능
</p>

<p align="center">
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/releases/latest"><img src="https://img.shields.io/github/v/release/swttttt/ZeroG-AGY-Toolkit?sort=semver&style=flat-square" alt="Latest release"></a>
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/releases"><img src="https://img.shields.io/github/downloads/swttttt/ZeroG-AGY-Toolkit/total?style=flat-square" alt="Downloads"></a>
  <a href="https://github.com/swttttt/ZeroG-AGY-Toolkit/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/swttttt/ZeroG-AGY-Toolkit/ci.yml?branch=main&label=CI&style=flat-square" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/swttttt/ZeroG-AGY-Toolkit?style=flat-square" alt="License"></a>
  <a href="docs/COMPATIBILITY.md"><img src="https://img.shields.io/badge/platforms-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20WSL2-6d70f5?style=flat-square" alt="Platforms"></a>
  <a href="#zerog를-쓰는-이유"><img src="https://img.shields.io/badge/languages-18-6d70f5?style=flat-square" alt="18개 표시 언어"></a>
</p>

<p align="center">
  <a href="#주요-특징">주요 특징</a> ·
  <a href="#스크린샷">스크린샷</a> ·
  <a href="#무중력-효과">무중력 효과</a> ·
  <a href="#설치와-제거">설치</a> ·
  <a href="#개인정보-보호와-보안">개인정보 보호와 보안</a> ·
  <a href="docs/COMPATIBILITY.md">호환성</a> ·
  <a href="CHANGELOG.md">변경 내역</a>
</p>

---

## 주요 특징

- **할당량과 비용을 처음부터 끝까지**: 할당량, 토큰, 캐시, 컨텍스트, 첫 토큰 지연 시간, 비용 추정을 하나의 패널에 모으고, 모든 수치에 출처(공식 / 로그 / 추정)를 표시합니다. 하위 에이전트, `agy` CLI, 안전 사전검사 호출도 집계됩니다.
- **Antigravity의 일부처럼**: Antigravity 왼쪽 사이드바에서 ZeroG를 엽니다. 확장 모드에서는 할당량 헤일로, 개요 패널, 답변마다 아래에 표시되는 수치가 Antigravity 창 안에 바로 나타나고, Antigravity 자체 인터페이스를 12개 언어로 번역할 수 있습니다.
- **무중력 효과**: 혜성 빛, 호박색 대기, 단계 오브 — 한 번 보면 에이전트가 무엇을 하는지, 나를 기다리는지 알 수 있습니다.
- **계정과 인스턴스**: 원클릭 계정 전환, 다른 계정 할당량의 백그라운드 읽기, 할당량이 부족할 때 전환 제안 또는 자동 전환. 여러 Antigravity 인스턴스. SSH 호스트와 WSL2로 로그인 동기화.
- **TUN 없는 독립 프록시**: Antigravity 전체를 HTTP / HTTPS / SOCKS5 프록시로 연결하고, 자격 증명은 명령줄 대신 로컬 릴레이를 거칩니다. 포트 감지, 연결 테스트, HTTP/1.1 강제.
- **선택형 AI 보조 기능(기본값: 꺼짐)**: 직접 연결한 모델 공급자로 사고 과정과 사이드바 제목을 번역하고, `Tab`으로 자동 완성하고, 프롬프트를 강화하거나, 이 컴퓨터의 Codex CLI / Claude Code CLI에 작업을 맡길 수 있습니다. 키는 이 컴퓨터에만 보관됩니다.

## 스크린샷

모든 스크린샷은 실제 Antigravity 데이터로 동작하는 실제 ZeroG 화면입니다. 계정, 프로젝트, 대화 제목, 경로, 커밋 메시지는 흐리게 처리했습니다.

![컨트롤 센터](screenshots/en/dashboard.png)

| | |
|---|---|
| ![사용량 분석](screenshots/en/usage.png)<br>**사용량 분석**: 토큰, 캐시, 지연 시간, 비용 추정 | ![할당량](screenshots/en/quota.png)<br>**할당량**: 남은 양, 소모 속도, 소진 예측 |
| ![계정](screenshots/en/accounts.png)<br>**계정**: 요금제, 상태 진단, 원클릭 전환 | ![네이티브 UI](screenshots/en/native-ui.png)<br>**네이티브 UI**: Antigravity 창 안의 구성 요소 |

<details>
<summary>나머지 6개 페이지 보기</summary>

| | |
|---|---|
| ![컨텍스트](screenshots/en/context.png)<br>**컨텍스트**: 윈도우 구성, 증가 추이, 상태 | ![세션](screenshots/en/sessions.png)<br>**세션**: 검색, 정리, 분기, 내보내기 |
| ![작업 센터](screenshots/en/tasks.png)<br>**작업 센터**: 네이티브 에이전트, 계획, 도구 호출 | ![프로젝트](screenshots/en/projects.png)<br>**프로젝트**: 대화, 토큰, Git 커밋 타임라인 |
| ![프롬프트](screenshots/en/prompts.png)<br>**프롬프트**: 시나리오 템플릿과 프롬프트 기록 | ![모양](screenshots/en/appearance.png)<br>**모양**: 테마, 애니메이션, 밀도, 언어 |

</details>

## 무중력 효과

보기 좋은 건 덤입니다. 빛 하나하나가 대신 에이전트를 지켜봅니다. 로그를 보러 돌아갈 필요 없이 입력창과 사이드바를 한 번 보면 지금 무엇을 하는지, 나를 기다리는지 알 수 있습니다.

![에이전트가 작업하는 동안 입력창과 사이드바의 대화에 혜성 빛이 돌고, 입력창 아래 오브가 단계마다 모양을 바꾸며, 승인을 기다리면 전체가 호박색으로 바뀌는 모습](assets/showcase/en/running.gif)

- **혜성 빛**: 에이전트가 작업하는 동안 혜성이 입력창 테두리를 따라 돌고, 사이드바의 해당 대화도 함께 빛나며 실행 시간과 계획 진행률을 보여 줍니다. 빛은 테두리 위와 바로 바깥에만 있어 입력 중인 글자를 가리지 않습니다.
- **호박색은 내 차례**: 승인이 필요한 단계에서 멈추면 빛과 타이머가 호박색으로 바뀌고 테두리가 천천히 숨을 쉽니다. 여러 대화가 동시에 실행 중이어도 어느 것이 나를 기다리는지 한눈에 보입니다.
- **단계 오브**: 입력창 아래 9개의 입자로 된 작은 구입니다. 에이전트의 현재 단계 종류에 따라 모양이 바뀌고, 옆에는 읽고 있는 파일이나 실행 중인 명령이 표시됩니다.

<p align="center">
  <img src="assets/showcase/en/phase-orb.gif" width="600" alt="단계 오브의 아홉 가지 모양: 생각 중, 읽기, 검색, 편집, 명령 실행, 웹 탐색, MCP 호출, 계획 업데이트, 승인 대기">
</p>
<p align="center"><sub>아홉 가지 모양을 6배로 확대한 것입니다. 각 칸 아래의 작은 오브가 입력창 아래에서의 실제 크기(16 px)입니다.</sub></p>

| ![색 구성 5가지](assets/showcase/en/palettes.gif) | ![할당량 헤일로](assets/showcase/en/quota-halo.gif) |
|---|---|
| **색 구성 5가지, 강도 3단계**: 궤도, 새벽, 청람, 먹, 또는 Antigravity의 테마 색. 강도는 약하게·보통·강하게, 속도는 50–200%로 조절합니다. | **할당량 헤일로**: 입력창 가장자리의 가는 선이 선택한 모델의 남은 할당량입니다(에이전트가 작업하는 동안에는 혜성에 자리를 내줍니다). 위쪽 가운데에서 양옆으로 짧아지며, 절반 아래로 내려가면 따뜻한 색, 거의 다 쓰면 빨간색이 됩니다. 두 겹으로 표시할 수도 있습니다. 안쪽은 짧은 할당량 기간, 바깥쪽은 긴 기간입니다. |

이 효과들은 확장 모드에 속합니다. 확장 모드를 켜면 모두 켜지고, 설정 → 네이티브 UI에서 하나씩 끌 수 있습니다. 시스템에서 동작 줄이기를 켜 두면 혜성은 움직이지 않고 테두리에 정지된 색만 남습니다. Antigravity 창을 최소화하면 애니메이션이 일시 정지됩니다.

<sub>GIF는 ZeroG의 창 내부 코드가 실시간으로 그린 화면을 녹화한 것입니다. 주변의 Antigravity 화면은 단순화한 재현이며, 대화 제목·파일·명령은 모두 예시입니다.</sub>

## 기능

### ZeroG 패널 (Antigravity 왼쪽 사이드바 또는 보조 패널)

ZeroG는 Antigravity 왼쪽 사이드바에 자체 진입점(플러그인에 포함된 MCP App `zerog_panel`)이 있어, 한 번 클릭하면 Antigravity 안에서 전체 페이지로 열립니다. 보조 패널도 이전처럼 사용할 수 있습니다.

| 페이지 | 표시 내용 |
|---|---|
| 컨트롤 센터 | 연결 상태, 계정과 요금제, 현재 모델, 실행 중인 세션, 남은 할당량과 재설정 카운트다운, 오늘 및 7/30일 토큰, 캐시 적중률, 첫 토큰 지연 시간과 출력 속도, 사용량 추이, 활동 히트맵, 모델 구성; 카드는 순서 변경과 숨기기 가능 |
| 사용량 분석 | 입력 / 출력 / 추론 / 캐시 토큰을 시간 단위부터 연 단위까지; 모델, 세션, 프로젝트, 계정별 교차 필터; 호출별 요청 목록(재시도, 캐시 손실, 컨텍스트 압축 표시); 하위 에이전트(Antigravity가 언로드한 뒤에도 집계), `agy` CLI와 안전 사전검사 호출; 내장된 공식 가격으로 16개 통화의 비용 추정; CSV / JSON 내보내기; 선택 사항으로 여러 기기와 SSH 호스트의 사용량 합산 |
| 컨텍스트 | 윈도우 사용량, Antigravity 자체 분류에 따른 구성, 증가 곡선, 가장 큰 메시지, 상태, 남은 턴 수(근거 포함) |
| 할당량 | 모든 할당량 그룹의 모든 윈도우와 재설정까지 남은 시간, 기록, 최근 속도에 따른 소진 예측, 할당량 부족 알림 |
| 세션 | Antigravity 공식 검색과 로컬 전문 색인, 필터, 별표 / 고정 / 보관, 태그와 그룹, 원하는 턴에서 분기, Markdown / JSON 내보내기, 일괄 작업 |
| 작업 센터 | 실행 중·승인 대기·유휴 상태의 네이티브 에이전트와 하위 에이전트; 병렬 타임라인; 에이전트가 작성한 계획; 도구 호출 타임라인과 실패 원인; MCP와 백그라운드 작업; 확인 후 공식 API로 중지 |
| 계정 | 현재 계정, 이전에 확인된 계정과 마지막 할당량 측정값, 메모와 그룹, 상태 진단, **원클릭 계정 전환**(Windows, macOS와 Linux에서는 실험적), Antigravity 데스크톱 서비스 또는 예비 도구 `agy`를 통한 로그인하지 않은 계정의 할당량 백그라운드 읽기(기본값: 꺼짐), 로그인한 계정의 할당량이 부족할 때 남은 할당량이 가장 많은 저장된 계정으로의 전환 제안 또는 자동 전환, 계정별 프록시, SSH 호스트에 로그인 동기화 |
| 다중 인스턴스 | 여러 Antigravity 창을 나란히 실행하며, 각 창에 고유한 데이터 폴더(`--user-data-dir`), 이름, 시작 시 열 폴더, 프록시, 추가 인수를 지정합니다. 모든 인스턴스가 하나의 Google 로그인을 공유하므로 나뉘는 것은 프로젝트와 설정이지 계정이 아닙니다 |
| 프로젝트 | 작업 공간별 대화, 토큰, 추정 비용, Git 커밋과 줄 수, 활동 타임라인 |
| 프롬프트 | 내장 시나리오 템플릿 10개, 직접 만든 템플릿, `{{variables}}`, 프로젝트별 템플릿, 프롬프트 기록; 입력창에 넣기만 하고 대신 보내지는 않음 |
| 업데이트 센터 | GitHub Releases에서 새 버전 확인, 원클릭 업데이트, 진행 상황, 업데이트 기록; 새 버전이 시작에 실패하면 자동 롤백, 직접 되돌리려면 `--restore` |
| 설정 | 18개 표시 언어, 테마, 애니메이션, 밀도, 트레이 / 메뉴 막대 아이콘, 네이티브 UI, 네트워크 및 프록시, AI 보조 및 외부 모델, 에이전트 규칙, 명령줄 및 MCP, 가격과 통화, 개인정보 보호와 기기(SSH 호스트, WSL2), 업데이트, 진단(호환성 검사 포함), 설정 가져오기 / 내보내기와 사본 |

어디서든 `Ctrl/⌘ + K`로 명령 팔레트를 열 수 있습니다.

### Antigravity 창 안 (확장 모드)

모든 항목에는 개별 스위치가 있고, 오류가 나면 스스로 꺼지며, 끄면 사라집니다.

- **입력창과 할당량**: 할당량 배터리와 할당량 카드, **할당량 헤일로**, 7일 균등 사용 기준선과 Gemini의 두 할당량 기간, 모델 메뉴의 할당량; 컨텍스트 경고와 선택적인 컨텍스트 목표(256K / 500K / 1M), 스트리밍이 멈췄을 때의 알림.
- **개요와 대화**: 개요 패널(현재 작업, 계획과 단계별 진행 기록, 컨텍스트, 하위 에이전트 사용량; 좁은 창에서도 고정 가능); 대화 통계(Git 브랜치와 변경 사항, 턴 수 / 토큰 / 비용 / 속도 차트); 답변마다 아래에 모델, 토큰, 캐시 적중, 추정 비용, 호출별 캐시 세부 내역; 사고 블록 자동 펼치기와 완료된 MCP 카드 자동 접기.
- **사이드바**: 실행 상태와 애니메이션(타이머, 계획 진행률, 승인 대기), 제목 앞 생성일, 실행 중인 작업의 고정 그룹, 프로젝트별 표시 행 수, 창 제목의 읽지 않은 수; 폴더를 사이드바에 끌어다 놓으면 프로젝트를 시작합니다.
- **편집과 파일**: 메시지를 그 자리에서 편집(해당 단계에서 분기); 끌어다 놓거나 붙여 넣은 큰 파일은 네이티브 파일 참조로, 긴 텍스트는 파일로 바뀝니다; 파일 칩과 `file://` 링크에 마우스를 올리면 나타나는 도구 모음(미리 보기, 기본 앱으로 열기, 파일 관리자에서 보기, 경로 복사, 입력창에 넣기); `.xlsx` / `.csv` / `.tsv` / `.docx` 오프라인 미리 보기와 샌드박스 안의 로컬 `.html`; 파일 오른쪽 클릭 메뉴.
- **검색과 Git**: Antigravity 자체 검색 상자 안에 로컬 전문 검색 결과 표시; Git 브랜치 검색과 전환.
- **모양과 조작**: 테마 프리셋(`native` / `oled` / `grayscale` / `nord` / `warm`)과 사용자 강조 색, 모서리 반경, CSS; 로컬 글꼴 선택기; 창 내 명령 팔레트(`Ctrl/⌘ + Shift + K`), 제목 표시줄의 빠른 작업과 오늘 사용량, 사용자 지정 단축키; 대화 내보내기(Markdown / JSON, 원하면 도구 호출과 생각 과정 포함).
- **Antigravity 인터페이스 12개 언어 번역**: 메뉴, 설정, 대화 상자, 승인, 할당량과 요금제 페이지를 번역하고, 시간과 날짜는 현지 형식으로 표시하며, 사용자 사전도 쓸 수 있습니다. 대화, 코드, 파일 이름, 직접 붙인 제목은 그대로 둡니다.

### 네트워크 및 프록시 (TUN 불필요)

설정 → 네트워크 및 프록시: 시스템 전역 TUN을 켜지 않고 Antigravity 전체를 HTTP, HTTPS, SOCKS5 또는 SOCKS5h 프록시로 연결합니다. 사용자 이름과 비밀번호가 있는 프록시는 ZeroG가 `127.0.0.1`에서 실행하는 릴레이를 거치므로, 자격 증명이 시작 플래그, 바로 가기, 로그, 내보내기, 동기화에 나타나지 않습니다. 흔히 쓰는 로컬 프록시 포트를 감지하고, 연결을 바로 테스트하고, HTTP/1.1을 강제해(`--disable-http2` + `GODEBUG=http2client=0`) 일부 프록시에서 생기는 HTTP/2 멈춤을 피할 수 있습니다. 그런 다음 클릭 한 번으로 Antigravity를 프록시와 함께 다시 시작하거나 데스크톱 실행기에 기록합니다. 계정과 인스턴스마다 별도의 프록시를 지정할 수도 있습니다.

### AI 보조 기능과 외부 서브에이전트 (기본값: 꺼짐)

설정 → AI 보조 및 외부 모델: 직접 사용하는 모델 공급자(OpenAI Chat, OpenAI Responses, Anthropic, Gemini 또는 호환 게이트웨이 URL)를 연결한 다음 원하는 기능을 켭니다. 사고 과정 번역, 외국어 사이드바 제목 번역(끄면 원래대로 복원), 입력창 `Tab` 자동 완성, 프롬프트 강화 버튼을 쓸 수 있고, 이 컴퓨터에 설치된 Codex CLI, Claude Code CLI, 사용자 모델에 독립된 작업을 맡길 수도 있습니다. API 키는 이 컴퓨터에만 보관되고, 인터페이스에서는 가려서 표시되며, 로그, 내보내기, 기기 간 동기화에서 제외됩니다. 설정하기 전에는 아무것도 전송되지 않으며, ZeroG의 분석과 확장 기능은 이 기능들에 의존하지 않습니다.

### 에이전트 규칙 (기본값: 꺼짐)

Antigravity 에이전트를 위한 두 가지 작업 습관인 "진행 상황 보고"와 "효율적인 검색과 읽기"를 추가합니다. Antigravity 문서에 설명된 방식대로 ZeroG 자체 플러그인 폴더의 `rules/`에 작성되며, 끄면 삭제됩니다. Antigravity의 요청과 승인은 건드리지 않습니다.

### 명령줄 및 MCP

ZeroG가 실행 중일 때 터미널의 `zerog` 명령으로 상태, 할당량, 계정, 사용량, 실행 중인 작업을 볼 수 있고(`status`, `quota`, `accounts`, `usage`, `tasks`, 모두 `--json` 지원), `zerog switch <계정> --yes`로 계정을 전환합니다. 읽기 전용 MCP 서버 `zerog-mcp`는 같은 데이터를 다른 코딩 에이전트에 제공하며 아무것도 변경할 수 없습니다. 실행기는 `~/.zerog/bin`에 있고(Antigravity가 시작한 설치된 ZeroG가 작성), 설정 → 에이전트 → 명령줄 및 MCP에서 그 경로와 복사할 MCP 구성을 볼 수 있습니다. 왼쪽 사이드바 진입점은 ZeroG 플러그인에 포함된 MCP App이며, 플러그인 자체의 `mcp_config.json`에 선언되어 있습니다. ZeroG는 Antigravity나 다른 프로그램의 MCP 구성을 절대 수정하지 않습니다.

### 확장 기능

다른 플러그인은 [확장 규약](docs/EXTENSIONS.en.md)을 따르면 ZeroG와 함께 동작할 수 있습니다. 자신의 노드에 `[data-zg-ext-root]`를 표시하면 ZeroG가 번역하거나 다시 그리지 않으며, `--zg-*` 테마 변수를 쓰면 ZeroG의 테마 프리셋을 따라갑니다. 등록 목록은 [plugins/registry.json](plugins/registry.json)입니다.

## ZeroG를 쓰는 이유

- **Antigravity를 위해 만듦**: 핵심 분석과 확장 기능은 Antigravity만을 대상으로 하며, 모든 수치는 Antigravity 자체 API와 로컬 파일에서 가져옵니다. 여러 IDE를 다루는 범용 관리 패널이 아닙니다. 선택형 AI 보조 기능과 외부 서브에이전트는 기본적으로 꺼져 있으며, 직접 설정해야만 작동합니다.
- **믿을 수 있는 데이터**: 모든 숫자에 출처를 표시합니다 — **공식**(언어 서버가 반환), **로그**(로컬 로그에서 분석), **추정**(근거와 범위 포함). 토큰, 할당량, 비용, 진행 상황을 지어내지 않습니다.
- **로컬 우선, 원격 측정 없음**: 채팅 기록, 소스 코드, 계정 데이터가 컴퓨터 밖으로 나가지 않습니다.
- **호스트를 망가뜨리지 않음**: 창 내 구성 요소는 오류가 나면 스스로 꺼지며, Antigravity의 설치 폴더, `config.json`, 대화는 절대 수정하지 않으며, 로그인 정보는 계정을 전환할 때(직접 전환하거나 사용자가 켠 자동 전환)만 바뀝니다.
- **Antigravity 업데이트에 대응**: Antigravity가 업데이트되면 ZeroG는 읽기 전용 호환성 검사를 실행합니다(설정 → 진단 → 호환성). 아직 검증되지 않은 버전에서는 계정 전환을 보류하고, 대응하는 창 요소가 사라진 구성 요소는 스스로 꺼집니다.
- **안전한 자동 업데이트**: 공식 GitHub Releases만 사용하고, SHA-256과 Ed25519 서명을 검증하며(유효한 서명이 없는 릴리스는 설치하지 않음), 실행 중인 버전 옆에 설치하고, 실패하면 자동으로 롤백하며, Antigravity나 실행 중인 에이전트를 절대 종료하지 않습니다.
- **가벼움**: 백그라운드 서비스는 유휴 시 코어 1개의 약 0.1 %와 메모리 60–90 MB를 사용하며, 창 내 구성 요소의 렌더링은 약 1.6 ms입니다([측정 결과](docs/performance.md)).
- **18개 언어**: 简体中文, 繁體中文, English, 日本語, 한국어, Español, Français, Deutsch, Português (Brasil), Русский, Italiano, Tiếng Việt, Türkçe, Polski, Čeština, العربية(오른쪽에서 왼쪽으로 쓰는 레이아웃), Bahasa Indonesia, ไทย. 패널과 Antigravity 창 안의 ZeroG 구성 요소 모두에 적용되며, 기본적으로 시스템 언어를 따릅니다. Antigravity 자체 인터페이스(확장 모드)에는 12개 언어 번역이 내장되어 있습니다: 简体中文, 繁體中文, 日本語, 한국어, Español, Français, Deutsch, Português (Brasil), Русский, Tiếng Việt, Türkçe, ไทย. 모든 Antigravity 버전의 새 인터페이스 문구는 12개 언어 모두에 추가됩니다.

## 설치와 제거

### 요구 사항

> - **Antigravity** 2.38 이상, 한 번 이상 실행한 상태(2.38.0에서 검증).
> - **Windows** 10 / 11 (x64); **macOS** 11+ (Apple Silicon, Intel); **Linux**: Ubuntu 22.04 / 24.04 LTS는 CI에서 테스트, 그 밖의 배포판은 실험적; **WSL2**: 실험적, ZeroG는 Antigravity가 실행되는 쪽에 설치합니다.
> - **Node.js**: 릴리스 패키지에는 필요 없습니다. Node.js 22.13+가 없으면 설치 프로그램이 Antigravity에 포함된 런타임을 사용합니다(읽기만 하고 변경하지 않음). 소스에서 빌드하려면 Node.js 22.13+와 pnpm이 필요합니다.
> - `npm install` **불필요**, 관리자 / root 권한 **불필요**(`.deb`의 `apt install` 단계만 `sudo` 필요).
> - **네트워크**: 다운로드할 때만 필요합니다. ZeroG 자체는 오프라인으로 실행되며, 업데이트 확인 시 `api.github.com`에 접속하고(끌 수 있음), 그 밖의 모든 연결은 사용자가 켜야만 이루어집니다. [개인정보 보호와 보안](#개인정보-보호와-보안)을 참고하세요.
>
> 시스템별 테스트 현황: [호환성](#호환성).

### 방법 1: 패키지 다운로드 (가장 간단)

[최신 릴리스](https://github.com/swttttt/ZeroG-AGY-Toolkit/releases/latest)에서 사용하는 시스템에 맞는 파일을 다운로드하세요.

| 시스템 | 파일 | 방법 |
|---|---|---|
| Windows | `ZeroG-AGY-Toolkit-vX.Y.Z-windows-setup.exe` | 더블클릭 |
| macOS | `ZeroG-AGY-Toolkit-vX.Y.Z-macos.dmg` | 열고 `Install ZeroG.command` 더블클릭 |
| macOS (Homebrew) | — | `brew tap swttttt/zerog https://github.com/swttttt/ZeroG-AGY-Toolkit && brew install --cask zerog-agy-toolkit` |
| Debian / Ubuntu | `ZeroG-AGY-Toolkit-vX.Y.Z-linux.deb` | `sudo apt install ./ZeroG-AGY-Toolkit-vX.Y.Z-linux.deb` 후 각 사용자가 `zerog-agy-install` 실행 |
| 기타 Linux, WSL2 | `ZeroG-AGY-Toolkit-vX.Y.Z-universal.zip` | 압축을 풀고 `./install.sh` 실행(방법 3 참고) |

모두 같은 설치 프로그램을 실행하며, 릴리스의 서명된 `SHA256SUMS.txt`에 나와 있습니다. 패키지에는 Authenticode나 Apple 서명이 없으므로 처음 실행할 때 Windows SmartScreen 또는 macOS Gatekeeper가 확인을 요청합니다. 무엇을 눌러야 하는지: [docs/INSTALL.md](docs/INSTALL.md#packages).

### 방법 2: 에이전트에게 설치 맡기기

Antigravity의 에이전트(또는 사용 중인 다른 로컬 코딩 에이전트)에게 다음 내용을 보내세요.

```text
이 컴퓨터에 ZeroG-AGY-Toolkit(Google Antigravity 플러그인)을 설치(또는 업데이트)해 주세요.
https://github.com/swttttt/ZeroG-AGY-Toolkit/blob/main/docs/INSTALL_AGENT.md 의 내용을 정확히 따라 주세요.
1. 먼저 ZeroG README와 이 가이드를 읽으세요.
2. 운영 체제, WSL 환경인지 여부, Antigravity 프로필 폴더가 있는지 확인하세요.
3. 의존성을 확인하세요(Node.js는 선택 사항, Linux는 unzip 필요). 직접 아무것도 설치하지 마세요.
4. 최신 안정 릴리스는 github.com/swttttt/ZeroG-AGY-Toolkit/releases 에서만 받으세요.
5. zip 파일의 SHA-256을 SHA256SUMS.txt와 대조하고, 일치하지 않으면 중단한 뒤 알려 주세요.
6. 먼저 패키지에 포함된 설치 프로그램을 --doctor (Windows는 -Doctor)로 실행한 다음 설치하세요.
7. 제 ZeroG 설정, 계정 기록, 대화 기록, 다른 플러그인은 그대로 유지하세요.
8. Antigravity의 프로그램 파일이나 설정을 수정하지 말고, Antigravity나 실행 중인 에이전트를 닫거나 다시 시작하지 마세요.
9. 다운로드한 내용을 셸에 파이프로 넘기지 말고, 관리자 권한을 사용하지 마세요.
10. 설치 후 doctor를 다시 실행해 버전과 플러그인이 로드되는지 확인하세요.
11. 설치한 버전, 교체된 버전, 백업 위치, 그리고 제가 아직 해야 할 일(Customizations에서 플러그인 활성화, 또는 ZeroG sidecar 다시 시작)을 보고해 주세요.
```

에이전트가 지켜야 할 전체 규칙과 단계별 명령: [docs/INSTALL_AGENT.md](docs/INSTALL_AGENT.md).

### 방법 3: 명령줄

최신 안정 릴리스를 다운로드하고 SHA-256을 검증한 뒤 압축을 풀어 설치합니다. 사용하는 시스템을 펼치세요.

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

`-ExecutionPolicy Bypass`는 해당 PowerShell 프로세스에만 적용되며, 시스템 설정은 바뀌지 않습니다.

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

ZeroG는 Antigravity가 실행되는 쪽에 설치해야 합니다. 먼저 확인한 다음 선택하세요.

```sh
./install.sh --doctor                 # 압축을 푼 폴더에서 실행: WSL과 양쪽의 Antigravity를 확인
./install.sh --target windows         # Antigravity가 Windows에서 실행되는 경우(프로젝트가 WSL에 있어도 해당)
./install.sh --target linux           # Antigravity가 이 WSL 배포판 안에서 실행되는 경우(WSLg)
```

`--target`을 지정하지 않으면, Antigravity가 Windows에만 있을 때 설치 프로그램은 Linux 파일 시스템에 설치하는 대신 이유를 설명하고 멈춥니다. 양쪽에 모두 있으면 어느 쪽에 설치할지 선택하도록 묻습니다.

</details>

**처음 설치한 뒤 Antigravity에서 활성화하기**(ZeroG는 Antigravity 설정을 대신 바꾸지 않습니다): Antigravity → **Customizations**(또는 `customization://zerog` 열기) → **ZeroG-AGY-Toolkit** 플러그인과 그 sidecar 켜기 → 왼쪽 사이드바 진입점이나 보조 패널에서 ZeroG 열기.

**기존 버전 위에 설치**하면 업데이트가 됩니다. ZeroG 설정과 기록은 유지되고(`~/.gemini/antigravity/sidecar_data/zerog`), Antigravity의 대화와 다른 플러그인은 건드리지 않으며, 교체된 버전은 `~/.zerog/backups`에 백업됩니다. Antigravity가 실행 중이면 새 버전이 기존 버전 옆에 설치되고 ZeroG 자체 서비스만 다시 시작되므로, Antigravity를 다시 시작할 필요가 없습니다. 설치 상태는 `-Doctor` / `--doctor`로 확인하고, 가장 최근 백업은 `-Restore` / `--restore`로 되돌립니다. 자세한 내용: [docs/INSTALL.md](docs/INSTALL.md).

### 업데이트와 제거

**업데이트**(0.4.0부터): ZeroG는 시작하고 약 90초 뒤에, 그 후로는 1시간마다 공식 GitHub Releases를 확인합니다. 새 버전이 있으면 패널 오른쪽 아래에 "새 버전이 있습니다"가 표시되며 **지금 업데이트**, **나중에 알림**, **변경 내역 보기** 중에서 고를 수 있습니다. 사이드바 → 업데이트 센터 또는 설정 → 업데이트에서 직접 확인할 수도 있습니다. Antigravity 창에서는 새 버전이 제목 표시줄에 버튼으로 나타나고, 업데이트 카드가 한 번 저절로 열립니다. 카드에는 두 버전, 릴리스 날짜, 표시 언어로 된 새 기능 요약, 패키지 서명 여부와 크기가 나옵니다. **지금 업데이트**를 누르면 카드에는 전체 진행률과 네 단계(다운로드, 검증, 설치, 재시작)가, 제목 표시줄 버튼에는 진행률 링이 표시됩니다. **나중에**를 누르면 하루 동안 숨겨지고, **이 버전 건너뛰기**를 누르면 그 버전은 더 이상 안내하지 않습니다. 업데이트는 다운로드 → SHA-256 및 Ed25519 서명 검증 → 백업 → 실행 중인 버전 옆에 설치 → ZeroG 서비스만 다시 시작하는 순서로 진행됩니다. 새 버전을 불러올 수 없거나, 시작할 때 충돌하거나, 자체 점검에 실패하면 이전 버전이 자동으로 복구됩니다. 이전 버전은 다음 업데이트가 스스로 정상임을 확인할 때까지 남아 있으며, 설정 → 업데이트 → **v… 버전으로 롤백**으로 되돌릴 수 있습니다(데이터는 지금 그대로 유지됩니다). `~/.zerog/backups`의 전체 백업도 계속 남아 있으며, 다시 설치하려면 다음을 실행하세요.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -Restore
```

```sh
./install.sh --restore
```

0.3.x에는 내장 업데이트 기능이 없으므로 위의 방법으로 0.4.0을 한 번 설치하세요. 업데이트 작동 방식, 모든 설정, 실패 시 동작: [docs/UPDATE.md](docs/UPDATE.md).

**제거**(압축을 푼 릴리스 폴더에서 실행):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\uninstall.ps1               # Windows: ZeroG 설정과 기록 유지
powershell -NoProfile -ExecutionPolicy Bypass -File .\uninstall.ps1 -RemoveData   # Windows: 설정과 기록도 함께 삭제
```

```sh
./uninstall.sh                     # macOS / Linux: ZeroG 설정과 기록 유지
./uninstall.sh --remove-data       # macOS / Linux: 설정과 기록도 함께 삭제
./uninstall.sh --target windows    # WSL2: Windows 쪽에 설치된 사본 제거
```

제거하면 플러그인 폴더를 `~/.zerog/backups`로 옮기고(`--restore`로 되돌릴 수 있음), ZeroG가 변경한 Antigravity 바로 가기를 복원하며(Windows), ZeroG가 만든 실행기를 삭제하고(macOS), 원클릭 전환용으로 저장된 로그인 정보(Windows 자격 증명 관리자의 `zerog-agy:*`, macOS 키체인과 Linux 키링의 서비스 `zerog-agy` 항목, 키링이 없을 때의 `~/.zerog/vault`)를 삭제하고, 트레이 아이콘을 닫고 `~/.zerog/bin`의 명령줄 실행기를 삭제합니다. Antigravity의 대화, `config.json`, Antigravity 자체 로그인, 다른 플러그인은 **절대 건드리지 않습니다**. Homebrew에서는 `brew uninstall --cask zerog-agy-toolkit`을 실행하고, `.deb`의 경우 각 사용자가 먼저 `zerog-agy-uninstall`을 실행합니다. 자세한 내용: [docs/UNINSTALL.md](docs/UNINSTALL.md).

## 호환성

| 시스템 | 상태 | 비고 |
|---|---|---|
| Windows 11 x64 | **검증됨** | 메인테이너가 Antigravity 2.38.0과 함께 일상적으로 사용; CI 테스트 |
| Windows 10 x64 | **CI** | Windows Server 2022 러너 |
| macOS 11+ Apple Silicon | **CI** | 설치 프로그램, 업데이터, 서비스를 CI에서 테스트; 아직 Mac에서 Antigravity와 함께 실행해 보지 않음 |
| macOS 11+ Intel | 실험적 | CI에 Intel 러너 없음 |
| Ubuntu 22.04 / 24.04 x64 | **CI** | 아직 Linux용 Antigravity와 함께 실행해 보지 않음 |
| 기타 Linux, ARM | 실험적 | |
| WSL2 | 실험적 | 사용 시나리오 감지와 `--target` 구현됨, 아직 WSL2 머신에서 테스트하지 않음 |

**검증됨** = 메인테이너가 실제 Antigravity와 함께 사용; **CI** = 설치 프로그램, 앱 내 업데이트(엔드 투 엔드), ZeroG 서비스를 변경이 있을 때마다 GitHub Actions의 해당 시스템에서 테스트; **실험적** = 구현됨, 테스트되지 않음. 원클릭 계정 전환은 Windows에서 검증되었고 macOS와 Linux에서는 실험적입니다(대체 환경으로만 테스트했으며 실제 Antigravity와는 아직 사용해 보지 않음). 확장 모드는 macOS에서 원클릭 다시 시작, "Antigravity (ZeroG)" 실행기, 선택적인 콜드 스타트 자동 재시작을, Linux에서 원클릭 다시 시작과 XDG `.desktop` 실행기를 지원하지만, 두 시스템 모두 아직 실제 Antigravity와 함께 실행해 보지 않았습니다. 기능별·시스템별 전체 표: [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md).

## 설정

모든 설정은 ZeroG의 **설정** 페이지에 있습니다. 섹션을 넘나들며 검색할 수 있고, 가져오기 전에 변경될 항목을 보여 주며, 덮어쓰기 전에 사본을 보관합니다(최근 10개).

| 설정 | 기본값 | |
|---|---|---|
| 모양 | 시스템 | 테마, 애니메이션, 정보 밀도, 표시 언어(기본적으로 시스템 표시 언어를 따르며, ZeroG에 없으면 영어) |
| Antigravity 인터페이스 번역 | 켜짐 | ZeroG의 표시 언어로 번역(12개 내장). 창 내 구성 요소처럼 Antigravity를 디버그 포트와 함께 시작해야 함; Windows에서는 설치 후 한 번 다시 시작 |
| 네이티브 UI (확장 모드) | 꺼짐 | Antigravity를 `--remote-debugging-port=0`과 함께 시작해야 함: 원클릭 다시 시작, 바로 가기 매개변수(Windows), macOS의 "Antigravity (ZeroG)" 실행기 또는 콜드 스타트 자동 재시작(꺼짐), Linux의 `.desktop` 실행기, 또는 직접 시작; 창 내 구성 요소마다 스위치 하나, 테마 프리셋과 사용자 CSS |
| 네트워크 및 프록시 | 꺼짐 | 독립 프록시(http / https / socks5 / socks5h, 자격 증명 포함 가능), 로컬 포트 감지, 연결 테스트, HTTP/1.1 강제, 프록시와 함께 다시 시작하거나 실행기에 기록 |
| AI 보조 및 외부 모델 | 꺼짐 | 사용자 모델 공급자와 키(이 컴퓨터에만 보관), 사고 과정 번역, 제목 번역, `Tab` 자동 완성, 프롬프트 강화, 외부 서브에이전트 |
| 에이전트 규칙 | 꺼짐 | 진행 상황 보고, 효율적인 검색과 읽기 |
| 비용 추정 | 내장 공식 가격 | 가격 기준, 사용자 가격표, 16개 통화와 환율(직접 입력하거나 요청 시 ECB 기준 환율 가져오기) |
| 개인정보 보호 및 데이터 | 로컬 | 로컬 검색 색인, 여러 기기 합산과 설정 동기화(꺼짐), `agy` CLI와 안전 사전검사 사용량, SSH 호스트의 사용량(호스트에 ZeroG 설치 불필요), WSL2 로그인 동기화 |
| 업데이트 | 자동, 안정, 1시간 | 채널(안정 / 베타), 간격, 다운로드 전에 묻기, 다운로드 후 자동 설치(꺼짐), 실패 시 자동 롤백(켜짐), 업데이트 기록 |
| 진단 | — | 연결 검사, 호환성 검사, 성능, 진단 정보 내보내기(대화, 프롬프트, 이메일 주소, 자격 증명 제외) |

저장 위치: 플러그인은 `~/.gemini/config/plugins/zerog`, ZeroG 설정과 기록은 `~/.gemini/antigravity/sidecar_data/zerog`, 백업·업데이트 다운로드·확장 모드 상태는 `~/.zerog`에 있습니다.

## 아키텍처

```mermaid
flowchart LR
  subgraph AG["Google Antigravity"]
    LS["언어 서버<br>(Connect RPC)"]
    WIN["Antigravity 창"]
    SC["Sidecar 호스트"]
  end
  subgraph Z["ZeroG 플러그인 (zerog)"]
    BOOT["부트 로더<br>sidecars/hub/main.mjs"]
    APP["활성 버전<br>app/{version}/server.mjs"]
    UI["ZeroG 패널<br>React 19"]
    MCPAPP["왼쪽 사이드바 진입점<br>MCP App"]
    NAT["창 내 구성 요소<br>(확장 모드)"]
    UPD["업데이터"]
  end
  GH["GitHub Releases"]
  SC -->|시작| BOOT -->|active.json| APP
  APP -->|읽기 전용 쿼리| LS
  APP --> UI
  MCPAPP -->|로컬 토큰| APP
  APP -->|CDP, 루프백| NAT --> WIN
  UPD -->|SHA-256 / Ed25519| GH
  UPD -->|새 버전 슬롯 + sidecar 다시 시작| SC
```

- **서비스**: Node.js 22.13+ 기반 TypeScript(Antigravity 번들 런타임으로 시작), `127.0.0.1`에서만 수신하며 모든 요청에 호스트의 토큰이 필요합니다. 호스트 데이터는 관대한 zod 스키마로 검사하고, API 변경은 진단 페이지에 표시합니다.
- **인터페이스**: React 19, Vite, 순수 SVG 차트, 디자인 토큰, 18개 언어(타입 검사로 모든 언어의 키를 동일하게 유지).
- **확장 모드**: Antigravity 자체 디버깅 포트를 통해 isolated world에 구성 요소를 배치합니다. Antigravity 인터페이스용 선택자는 `src/shared/host-anchors.ts`에 모여 있습니다.
- **버전 슬롯**: 각 버전은 `sidecars/hub/app/<version>/`에 있으며, 부트 로더는 `active.json`에 지정된 버전을 시작합니다. 새 버전은 스스로 정상임을 확인할 때까지 시험 기간을 거치며, 그렇지 못하면 이전 버전이 복구됩니다.
- **플랫폼 어댑터**(`src/platform/`): 시스템 감지, 경로, 여유 공간, ZeroG 서비스 다시 시작을 한곳에서 처리합니다.

구조: `src/host`(호스트 어댑터) · `src/core`(사용량, 컨텍스트, 할당량, 프로젝트) · `src/agents`(작업 센터) · `src/native`(확장 모드) · `src/update`(업데이터) · `src/platform`(플랫폼 어댑터) · `src/installer`(설치 프로그램) · `src/server`(HTTP 서비스와 저장소) · `src/cli`(명령줄, MCP, MCP App) · `ui/src`(인터페이스) · `tests`(vitest).

## 개인정보 보호와 보안

- 사용자의 컴퓨터에서만 실행되며 **원격 측정이 없습니다**. 채팅 기록, 소스 코드, 계정 데이터는 업로드되지 않습니다.
- 기본으로 켜져 있는 네트워크 접근은 업데이트 확인(GitHub의 공개 릴리스 목록과 릴리스 파일, 끌 수 있음) 한 가지뿐입니다. 나머지는 모두 사용자가 켜거나 클릭할 때만 일어납니다. 환율을 요청할 때 접속하는 `api.frankfurter.dev`(통화 코드만 전송), 모델 공급자를 설정하고 AI 기능을 켠 뒤 해당 기능이 다루는 텍스트를 입력한 엔드포인트로 보내는 요청, 프록시 연결 테스트, 사용자의 Codex CLI / Claude Code CLI가 직접 네트워크에 연결하는 외부 서브에이전트, Antigravity 데스크톱 서비스 또는 예비 도구 `agy`가 Antigravity 자체 클라이언트로서 다른 계정의 할당량을 읽는 백그라운드 읽기, 그리고 사용자의 `ssh`가 지정한 호스트에 연결하는 SSH 로그인 동기화·원격 읽기·설정 동기화입니다.
- 업데이트는 이 저장소의 GitHub Releases에서만 받습니다. SHA-256 및 Ed25519 서명 검증(유효한 서명이 없는 릴리스는 설치하지 않음), 다운그레이드 거부, 엄격한 압축 해제(경로 탐색, 링크, 압축 폭탄 차단), 전용 버전 폴더에 설치, 패키지 안의 스크립트는 절대 실행하지 않음, 실패 시 자동 롤백.
- ZeroG 자체 서비스는 `127.0.0.1`에서만 수신하며, 플러그인 모드에서는 모든 요청에 호스트의 토큰 또는 로컬 토큰(아래 참조)을 요구합니다. 로그는 민감한 정보를 가려서 기록하고(토큰, 키, 이메일 주소), 파일은 모드 0600으로 원자적으로 기록합니다. API 키와 프록시 자격 증명은 이 컴퓨터에만 보관되며 로그, 내보내기, 진단 정보, 기기 간 동기화에서 제외됩니다.
- 기본적으로 Antigravity에 대해 읽기 전용입니다. 사용자가 확인한 작업(에이전트 중지, 별표 / 보관 / 분기, 프롬프트 삽입, 확장 모드, 계정 전환, 에이전트 규칙)과 사용자가 켠 자동 전환에서만 기록합니다. ZeroG는 사용자를 대신해 어떤 것도 승인하지 않습니다.
- 원클릭 전환용으로 저장한 로그인 정보는 시스템의 자격 증명 저장소(Windows 자격 증명 관리자, macOS 로그인 키체인, Linux의 Secret Service)에만 둡니다. 키링이 없는 Linux에서는 사용자만 읽을 수 있는 파일(`~/.zerog/vault`)로 저장합니다. 백그라운드 읽기에서 데스크톱 서비스 또는 `agy`는 해당 계정의 로그인 정보만 넣은 임시 폴더에서 실행되며, 끝나면 그 폴더는 삭제됩니다. ZeroG는 OAuth 비밀 값을 갖고 있지 않으며 직접 Google에 연결하지 않습니다.
- 명령줄, MCP 서버, 왼쪽 사이드바 진입점, 트레이 아이콘은 `~/.zerog/endpoint.json`의 로컬 토큰으로 `127.0.0.1`의 ZeroG에 연결합니다. 이 파일은 사용자만 읽을 수 있고, 시작할 때마다 새로 만들어지며, 종료할 때 삭제됩니다. 이 파일을 읽을 수 있는 로컬 프로그램은 계정 전환을 포함해 ZeroG의 모든 API를 호출할 수 있으며, 읽기 전용인 것은 MCP 서버뿐입니다.
- SSH 호스트와 WSL2로의 로그인 동기화에서 로그인 정보는 표준 입력으로만 전달되며 이쪽에서도 원격에서도 명령줄에 나타나지 않습니다. SSH는 키 또는 ssh-agent만 사용합니다(암호를 묻지 않고, 알 수 없는 호스트 키는 거부). 모든 작업에 확인이 필요하고, 로컬 로그 `~/.zerog/ssh-sync.json`에는 로그인 정보가 들어가지 않습니다.
- 확장 모드의 디버깅 포트는 로컬에서만 수신하며 웹 페이지는 연결할 수 없지만, 컴퓨터의 다른 프로그램은 연결할 수 있습니다. 컴퓨터에 설치된 소프트웨어를 신뢰할 때만 켜세요. Windows에서는 인터페이스 언어에 내장 번역이 있으면 기본으로 켜져 있는 Antigravity 인터페이스 번역이 이 포트를 Antigravity 바로 가기에 자동으로 추가합니다. 원하지 않으면 설정 → 네이티브 UI에서 번역을 끄세요.

전체 감사: [docs/security.en.md](docs/security.en.md). 취약점 보고: [SECURITY.md](SECURITY.md).

## FAQ

**ZeroG는 Google 공식 제품인가요?**
아니요. ZeroG는 독립적인 오픈 소스 프로젝트이며, Google과 제휴 관계가 없고 Google의 보증을 받지도 않았습니다.

**내 데이터를 업로드하나요?**
아니요. 원격 측정도, 서버도 없습니다. 기본적으로는 업데이트만 확인합니다(끌 수 있음). 환율, AI 보조 기능, 프록시 테스트, Antigravity 백그라운드 읽기, SSH 동기화는 사용자가 켜거나 클릭할 때만 네트워크에 연결하며, AI 요청은 사용자가 설정한 모델 공급자에게만 전송됩니다.

**Antigravity를 수정하나요?**
Antigravity의 설치 폴더, `config.json`, 대화는 절대 변경하지 않습니다. 로그인 정보는 계정을 전환할 때(또는 자동 전환을 켠 경우)만 바뀝니다. 창 내 구성 요소는 확장 모드에서만 페이지에 추가되며, 끄면 사라집니다.

**업데이트하면 Antigravity가 다시 시작되나요?**
아니요. ZeroG는 Antigravity에 ZeroG 자체 sidecar만 다시 시작하도록 요청합니다. Antigravity 창과 실행 중인 에이전트는 영향을 받지 않습니다.

**0.3.x에서 어떻게 업그레이드하나요?**
0.3.x에는 내장 업데이트 기능이 없습니다. [패키지](#방법-1-패키지-다운로드-가장-간단)나 [명령줄](#방법-3-명령줄)로 현재 버전을 한 번 설치하면, 이후 버전은 앱 안에서 안내됩니다.

**macOS와 Linux에서도 작동하나요?**
설치와 실행이 가능하고, 설치 프로그램과 업데이터는 CI에서 테스트되며, 확장 모드도 두 시스템 모두에서 클릭 한 번으로 시작할 수 있습니다. 하지만 해당 시스템에서 실제 Antigravity와 함께 사용해 본 적은 아직 없으며, 원클릭 계정 전환은 이들 시스템에서 실험적입니다. [호환성](docs/COMPATIBILITY.md)을 참고하세요. 제보를 환영합니다.

**비용에 왜 "추정"이라고 표시되나요?**
Antigravity는 비용을 알려 주지 않습니다. ZeroG는 제공업체가 공개한 가격과 실제 토큰 수로 비용을 계산하고, 가격 출처와 기준을 명시합니다.

**문제가 생기면 어떻게 하나요?**
먼저 [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md)를 확인한 다음, 해당 템플릿으로 [이슈](https://github.com/swttttt/ZeroG-AGY-Toolkit/issues)를 열고 설정 → 진단 → 진단 정보 내보내기로 저장한 파일을 첨부하세요.

## 로드맵

다음 계획: macOS, Linux, WSL2에서 Antigravity와 함께 실행해(계정 전환과 확장 모드 포함) '검증됨'으로 올리기, 새 Antigravity 버전 대응, 원어민 검토. 검토 중: 자동화 규칙, 네트워크 진단 보고서, 로컬 주간 보고서. 전체 내용: [ROADMAP.md](ROADMAP.md).

## 기여하기

기여를 환영합니다! 먼저 [CONTRIBUTING.md](CONTRIBUTING.md)와 [행동 강령](CODE_OF_CONDUCT.md)을 읽어 주세요.

```sh
pnpm install --frozen-lockfile
pnpm dev      # API 127.0.0.1:47810 + 인터페이스 127.0.0.1:47811 (사용자의 Antigravity에 읽기 전용으로 연결)
pnpm check    # lint + 타입 검사 + 테스트 + 빌드 + 스모크 테스트
pnpm e2e      # 엔드 투 엔드 업데이트 테스트
```

## 라이선스

[MIT](LICENSE) © ZeroG-AGY-Toolkit contributors

## 감사의 말

- [Google Antigravity](https://antigravity.google/) — ZeroG가 확장하는 대상입니다. Google과 Antigravity는 Google LLC의 상표이며, ZeroG는 Google과 제휴 관계가 없습니다.
- [agy-powertools](https://github.com/WhiteBr1ck/agy-powertools) — 이 README와 설치 섹션의 구성은 이 프로젝트를 참고했습니다(코드, 명령, 자료는 전혀 사용하지 않았습니다).
- 오픈 소스 의존성: [React](https://react.dev/), [Vite](https://vite.dev/), [esbuild](https://esbuild.github.io/), [zod](https://zod.dev/), [Lucide](https://lucide.dev/), [Vitest](https://vitest.dev/), [TypeScript](https://www.typescriptlang.org/), [pnpm](https://pnpm.io/).
- 배지는 [Shields.io](https://shields.io/)에서 제공하며, 행동 강령은 [Contributor Covenant](https://www.contributor-covenant.org/)를 참고했습니다.
