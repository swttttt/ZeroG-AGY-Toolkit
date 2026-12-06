import { PROMPT_AUTO_VARIABLES, PROMPT_SCENES, type PromptHistoryItem, type PromptScene, type SessionSummary, type SessionTurn } from '../shared/api.js';

/**
 * Prompt templates and the user's own past prompts. Templates use `{{name}}`
 * placeholders; project, branch and date are filled in by ZeroG, the rest by
 * the user before inserting. Nothing here sends anything: inserting only puts
 * text into Antigravity's input box.
 */

export const MAX_PROMPT_BODY = 20_000;
export const MAX_PROMPT_TITLE = 80;
const VARIABLE = /\{\{\s*([^{}\n]{1,40}?)\s*\}\}/g;

/** Placeholder names in order of first appearance. */
export function promptVariables(body: string): string[] {
  const out: string[] = [];
  for (const m of body.matchAll(VARIABLE)) {
    const name = m[1]!.trim();
    if (name && !out.includes(name)) out.push(name);
  }
  return out;
}

export const isAutoVariable = (name: string) => (PROMPT_AUTO_VARIABLES as readonly string[]).includes(name);

/** Replaces the placeholders that have a value; the others stay as they are, so the gap is visible. */
export function fillPrompt(body: string, values: Readonly<Record<string, string | undefined>>): string {
  return body.replace(VARIABLE, (whole, raw: string) => {
    const v = values[raw.trim()];
    return v !== undefined && v.trim() !== '' ? v : whole;
  });
}

export const isPromptScene = (v: unknown): v is PromptScene => typeof v === 'string' && (PROMPT_SCENES as readonly string[]).includes(v);

/** Collapses whitespace so the same prompt typed twice counts once. */
const promptKey = (text: string) => text.replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * Prompts the user sent, newest first, the same text counted once. Each turn's
 * opening message is a prompt; very short ones ("ok", "继续") are left out.
 */
export function promptHistory(
  sessions: readonly SessionSummary[],
  turnsOf: (id: string) => readonly SessionTurn[] | undefined,
  opts: { q?: string; limit?: number; minLength?: number } = {},
): { items: PromptHistoryItem[]; total: number; indexed: number } {
  const terms = (opts.q ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const minLength = opts.minLength ?? 8;
  const byKey = new Map<string, PromptHistoryItem>();
  let indexed = 0;
  for (const s of sessions) {
    const turns = turnsOf(s.id);
    if (!turns) continue;
    indexed++;
    for (const t of turns) {
      const text = t.prompt.trim();
      if (text.replace(/\s+/g, '').length < minLength) continue;
      const key = promptKey(text);
      if (terms.length && !terms.every((term) => key.includes(term))) continue;
      const at = t.at ?? s.modifiedAt;
      const seen = byKey.get(key);
      if (!seen) {
        byKey.set(key, { text, sessionId: s.id, title: s.title || s.id.slice(0, 8), ...(at ? { at } : {}), count: 1 });
        continue;
      }
      seen.count++;
      if (at && (!seen.at || at > seen.at)) Object.assign(seen, { text, sessionId: s.id, title: s.title || s.id.slice(0, 8), at });
    }
  }
  const all = [...byKey.values()].sort((a, b) => (b.at ?? '').localeCompare(a.at ?? '') || b.count - a.count);
  return { items: all.slice(0, opts.limit ?? 50), total: all.length, indexed };
}

interface Builtin {
  scene: PromptScene;
  title: string;
  body: string;
}

const ZH_CN: Builtin[] = [
  { scene: 'frontend', title: '实现前端页面或组件', body: '请在 {{project}} 中实现 {{页面或组件}}。\n\n要求：\n- 交互和样式与现有页面保持一致，复用已有组件和设计变量\n- 适配窄屏，处理加载中、空状态和出错状态\n- 不引入新依赖，除非先说明理由\n\n完成后告诉我改了哪些文件，以及怎么在本地看效果。' },
  { scene: 'backend', title: '实现后端接口', body: '请为 {{功能}} 实现后端接口。\n\n- 先说明接口设计（路径、参数、返回、错误码），再动手\n- 校验所有输入，错误信息要能看懂\n- 涉及数据库的改动要有迁移，并考虑已有数据\n- 补上测试，覆盖正常和出错的情况' },
  { scene: 'uiux', title: 'UI/UX 走查', body: '请从用户角度走查 {{页面}} 的 UI/UX：\n\n1. 第一眼能否看懂这页是做什么的\n2. 主要操作是否顺手，有没有多余的步骤\n3. 文案、间距、对齐、颜色是否一致\n4. 键盘操作、焦点、对比度等无障碍问题\n\n按严重程度列出问题，每条给出具体改法；先不要改代码。' },
  { scene: 'bugfix', title: '修复 Bug', body: '遇到一个问题：{{现象}}\n\n复现步骤：{{复现步骤}}\n期望结果：{{期望结果}}\n\n请先找到根本原因并说明，再修复，不要只处理表面症状。修好后补一个能复现这个问题的测试。' },
  { scene: 'review', title: '代码审查', body: '请审查当前分支（{{branch}}）相对主分支的改动：\n\n- 正确性：逻辑错误、边界情况、并发和错误处理\n- 安全：输入校验、权限、敏感信息\n- 可维护性：命名、重复代码、是否过度设计\n\n只列出真正有问题的地方，按严重程度排序，每条附上文件和行号。先不要改代码。' },
  { scene: 'performance', title: '性能优化', body: '{{场景}} 感觉很慢。\n\n请先测量，找出真正的瓶颈并给出数据，再提出优化方案和预期收益；只改有明显收益的地方，改完再测一次做对比。' },
  { scene: 'security', title: '安全检查', body: '请对 {{范围}} 做一次安全检查，重点看：\n\n- 注入（SQL、命令、路径穿越）和不可信输入\n- 认证、授权和会话管理\n- 密钥、令牌等敏感信息是否泄露或明文存放\n- 依赖中已知的漏洞\n\n列出发现的问题、风险等级和修复建议；改动前先和我确认。' },
  { scene: 'refactor', title: '重构', body: '请重构 {{模块}}，目标：{{目标}}。\n\n- 不改变对外行为，改动前后测试都要通过\n- 小步进行，每一步都能单独运行\n- 删除不再需要的代码，不留兼容层' },
  { scene: 'testing', title: '补充测试', body: '请为 {{模块}} 补充测试：\n\n- 先看已有测试的写法和工具，保持一致\n- 覆盖主要路径、边界情况和出错情况\n- 测试要能说明行为，不要只为覆盖率\n\n跑一遍确认全部通过，并告诉我覆盖了哪些情况。' },
  { scene: 'docs', title: '编写文档', body: '请为 {{主题}} 写文档，读者是 {{读者}}。\n\n- 先说明它是做什么的、什么时候用\n- 给出能直接复制运行的示例\n- 列出常见问题和限制\n- 用词简单，不写空话' },
];

const ZH_TW: Builtin[] = [
  { scene: 'frontend', title: '實作前端頁面或元件', body: '請在 {{project}} 中實作 {{頁面或元件}}。\n\n要求：\n- 互動和樣式與現有頁面保持一致，重用既有元件和設計變數\n- 適配窄螢幕，處理載入中、空狀態和出錯狀態\n- 不引入新相依套件，除非先說明理由\n\n完成後告訴我改了哪些檔案，以及怎麼在本機看效果。' },
  { scene: 'backend', title: '實作後端介面', body: '請為 {{功能}} 實作後端介面。\n\n- 先說明介面設計（路徑、參數、回傳、錯誤碼），再動手\n- 驗證所有輸入，錯誤訊息要看得懂\n- 涉及資料庫的改動要有遷移，並考慮既有資料\n- 補上測試，涵蓋正常和出錯的情況' },
  { scene: 'uiux', title: 'UI/UX 走查', body: '請從使用者角度走查 {{頁面}} 的 UI/UX：\n\n1. 第一眼能否看懂這頁是做什麼的\n2. 主要操作是否順手，有沒有多餘的步驟\n3. 文案、間距、對齊、顏色是否一致\n4. 鍵盤操作、焦點、對比度等無障礙問題\n\n依嚴重程度列出問題，每條給出具體改法；先不要改程式碼。' },
  { scene: 'bugfix', title: '修復 Bug', body: '遇到一個問題：{{現象}}\n\n重現步驟：{{重現步驟}}\n預期結果：{{預期結果}}\n\n請先找到根本原因並說明，再修復，不要只處理表面症狀。修好後補一個能重現這個問題的測試。' },
  { scene: 'review', title: '程式碼審查', body: '請審查目前分支（{{branch}}）相對主分支的改動：\n\n- 正確性：邏輯錯誤、邊界情況、並行和錯誤處理\n- 安全：輸入驗證、權限、敏感資訊\n- 可維護性：命名、重複程式碼、是否過度設計\n\n只列出真正有問題的地方，依嚴重程度排序，每條附上檔案和行號。先不要改程式碼。' },
  { scene: 'performance', title: '效能優化', body: '{{場景}} 感覺很慢。\n\n請先量測，找出真正的瓶頸並給出數據，再提出優化方案和預期效益；只改有明顯效益的地方，改完再量一次做比較。' },
  { scene: 'security', title: '安全檢查', body: '請對 {{範圍}} 做一次安全檢查，重點看：\n\n- 注入（SQL、命令、路徑穿越）和不可信輸入\n- 驗證、授權和工作階段管理\n- 金鑰、權杖等敏感資訊是否外洩或明文存放\n- 相依套件中已知的漏洞\n\n列出發現的問題、風險等級和修復建議；改動前先和我確認。' },
  { scene: 'refactor', title: '重構', body: '請重構 {{模組}}，目標：{{目標}}。\n\n- 不改變對外行為，改動前後測試都要通過\n- 小步進行，每一步都能單獨執行\n- 刪除不再需要的程式碼，不留相容層' },
  { scene: 'testing', title: '補充測試', body: '請為 {{模組}} 補充測試：\n\n- 先看既有測試的寫法和工具，保持一致\n- 涵蓋主要路徑、邊界情況和出錯情況\n- 測試要能說明行為，不要只為涵蓋率\n\n跑一遍確認全部通過，並告訴我涵蓋了哪些情況。' },
  { scene: 'docs', title: '撰寫文件', body: '請為 {{主題}} 撰寫文件，讀者是 {{讀者}}。\n\n- 先說明它是做什麼的、什麼時候用\n- 給出能直接複製執行的範例\n- 列出常見問題和限制\n- 用詞簡單，不寫空話' },
];

const EN: Builtin[] = [
  { scene: 'frontend', title: 'Build a page or component', body: 'In {{project}}, build {{page or component}}.\n\nRequirements:\n- Match the existing pages in behaviour and style; reuse existing components and design tokens\n- Work on narrow screens; handle loading, empty and error states\n- No new dependencies unless you explain why first\n\nWhen done, tell me which files changed and how to see the result locally.' },
  { scene: 'backend', title: 'Build an API endpoint', body: 'Build the backend endpoint for {{feature}}.\n\n- Describe the design first (path, parameters, response, error codes), then implement it\n- Validate every input; error messages must be readable\n- Database changes need a migration that handles existing data\n- Add tests for both the normal and the failing cases' },
  { scene: 'uiux', title: 'UI/UX review', body: 'Review the UI/UX of {{page}} as a user would:\n\n1. Is it clear at first glance what this page is for?\n2. Are the main actions easy, without extra steps?\n3. Are wording, spacing, alignment and colours consistent?\n4. Accessibility: keyboard use, focus, contrast\n\nList the problems by severity, each with a concrete fix. Don\'t change code yet.' },
  { scene: 'bugfix', title: 'Fix a bug', body: 'Problem: {{symptom}}\n\nSteps to reproduce: {{steps}}\nExpected: {{expected}}\n\nFind and explain the root cause first, then fix it; don\'t just patch the symptom. Add a test that reproduces the problem.' },
  { scene: 'review', title: 'Code review', body: 'Review the changes on the current branch ({{branch}}) against the main branch:\n\n- Correctness: logic errors, edge cases, concurrency, error handling\n- Security: input validation, permissions, sensitive data\n- Maintainability: naming, duplication, over-engineering\n\nList only real problems, most severe first, each with file and line. Don\'t change code yet.' },
  { scene: 'performance', title: 'Improve performance', body: '{{scenario}} feels slow.\n\nMeasure first and find the real bottleneck, with numbers. Then propose fixes with their expected gains; change only what clearly helps, and measure again to compare.' },
  { scene: 'security', title: 'Security check', body: 'Run a security check on {{scope}}, focusing on:\n\n- Injection (SQL, commands, path traversal) and untrusted input\n- Authentication, authorization and session handling\n- Keys, tokens and other secrets leaking or stored in plain text\n- Known vulnerabilities in dependencies\n\nList the findings with risk level and suggested fixes; check with me before changing anything.' },
  { scene: 'refactor', title: 'Refactor', body: 'Refactor {{module}} so that {{goal}}.\n\n- Keep the external behaviour; tests must pass before and after\n- Work in small steps that each run on their own\n- Delete code that is no longer needed; no compatibility layers' },
  { scene: 'testing', title: 'Add tests', body: 'Add tests for {{module}}:\n\n- Follow the existing tests\' style and tools\n- Cover the main paths, edge cases and failures\n- Tests should describe behaviour, not chase coverage\n\nRun them, make sure they all pass, and tell me what they cover.' },
  { scene: 'docs', title: 'Write documentation', body: 'Write documentation for {{topic}}, for {{audience}}.\n\n- Start with what it does and when to use it\n- Give examples that can be copied and run as they are\n- List common problems and limitations\n- Plain words, no filler' },
];

/** Shipped templates in the UI language: Chinese for zh-*, English otherwise. */
export function builtinTemplates(lang: string): { id: string; scene: PromptScene; title: string; body: string }[] {
  const set = lang === 'zh-TW' ? ZH_TW : lang.startsWith('zh') ? ZH_CN : EN;
  return set.map((b) => ({ id: `builtin-${b.scene}`, ...b }));
}
