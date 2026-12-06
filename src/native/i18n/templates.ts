import type { Template } from '../runtime.js';

/**
 * Antigravity strings with a variable part. Matched against the whole,
 * whitespace-normalised string. Placeholders: {1} raw group, {1|dur} a
 * duration ("1m 5s", "3 hours") in local units, {1|t} the group looked up in
 * the dictionary. More specific patterns come first.
 * Patterns follow agy-powertools' (MIT, © 2026 WhiteBr1ck and contributors).
 */
export const ZH_CN_TEMPLATES: Template[] = [
  // Agent activity
  ['^Thought for (.+)$', '', '思考了 {1|dur}'],
  ['^Thinking for (.+)$', '', '正在思考 {1|dur}'],
  ['^Worked for (.+?)\\s*[·•]\\s*(\\d+) steps?$', '', '用时 {1|dur} · {2} 步'],
  ['^Worked for (.+?)\\s*[·•]\\s*(\\d+) updates?$', '', '用时 {1|dur} · {2} 条进度'],
  ['^Worked for (.+)$', '', '用时 {1|dur}'],
  ['^Step (\\d+) of (\\d+)$', '', '第 {1} / {2} 步'],
  ['^Show (\\d+) earlier steps?$', '', '显示更早的 {1} 步'],
  ['^Explored (\\d+) files?$', '', '探索了 {1} 个文件'],
  ['^Explored (\\d+) artifacts?$', '', '探索了 {1} 个产物'],
  ['^Analyzed (\\d+) files?$', '', '分析了 {1} 个文件'],
  ['^Edited (\\d+) files?$', '', '编辑了 {1} 个文件'],
  ['^Edited (\\d+) artifacts?$', '', '编辑了 {1} 个产物'],
  ['^Created (\\d+) files?$', '', '创建了 {1} 个文件'],
  ['^Ran (\\d+) commands?$', '', '运行了 {1} 条命令'],
  ['^Read (\\d+) files?$', '', '读取了 {1} 个文件'],
  ['^Searched (\\d+) files?$', '', '搜索了 {1} 个文件'],
  ['^Searched (\\d+) times?$', '', '搜索了 {1} 次'],
  ['^Waiting for (\\d+) timers?$', '', '等待 {1} 个计时器'],
  ['^Exited with code (-?\\d+)$', '', '退出码 {1}'],
  ['^Showing latest (\\d+) browser steps?$', '', '显示最近 {1} 个浏览器步骤'],
  ['^(\\d+) browser steps?$', '', '{1} 个浏览器步骤'],
  ['^[·•]?\\s*(\\d+) updates?$', '', '{1} 条进度'],
  ['^[·•]?\\s*(\\d+) steps?$', '', '{1} 步'],
  ['^(\\d+)/(\\d+) steps?$', '', '{1}/{2} 步'],
  ['^(\\d+) tasks? running$', '', '{1} 个任务运行中'],
  ['^(\\d+) subagents? running$', '', '{1} 个子智能体运行中'],
  ['^(\\d+) background tasks? running$', '', '{1} 个后台任务运行中'],
  ['^Show (\\d+) more subagents?$', '', '显示其余 {1} 个子智能体'],
  ['^(\\d+) of (\\d+) tasks done$', '', '已完成 {1}/{2} 项任务'],
  ['^(\\d+) of (\\d+) done$', '', '已完成 {1}/{2}'],

  // Approvals — the host's own buttons; ZeroG only translates their labels.
  ['^Yes, allow downloads from (.+) for this run$', '', '是，本次运行允许从 {1} 下载'],
  ['^Yes, allow downloads from (.+) in this conversation$', '', '是，在本会话中允许从 {1} 下载'],
  ['^Yes, always allow downloads from (.+)$', '', '是，始终允许从 {1} 下载'],
  ["^Yes, and always allow '(.+)' in this conversation$", '', "是，并在本会话中始终允许 '{1}'"],
  ["^Yes, and always allow '(.+)'$", '', "是，并始终允许 '{1}'"],
  ["^Yes, save rule for '(.+)' in this conversation$", '', "是，在本会话中为 '{1}' 保存规则"],
  ["^Yes, save rule for '(.+)' globally$", '', "是，全局为 '{1}' 保存规则"],
  ['^Yes, allow (.+) in this conversation$', '', '是，在本会话中允许 {1}'],
  ['^Yes, always allow (.+)$', '', '是，始终允许 {1}'],

  // Counts and lists
  ['^(\\d+) results?$', '', '{1} 条结果'],
  ['^(\\d+) questions?$', '', '{1} 个问题'],
  ['^(\\d+) tools?$', 'i', '{1} 个工具'],
  ['^(\\d+) projects?$', '', '{1} 个项目'],
  ['^(\\d+) conversations?$', '', '{1} 个会话'],
  ['^(\\d+) pinned conversations?$', '', '{1} 个置顶会话'],
  ['^(\\d+) Files? With Changes$', '', '{1} 个文件有更改'],
  ['^(\\d+) files? changed$', 'i', '{1} 个文件已更改'],
  ['^Show (\\d+) [Mm]ore$', '', '显示其余 {1} 项'],
  ['^Show more \\((\\d+)\\)$', 'i', '显示更多 ({1})'],
  ['^See all \\((\\d+)\\)$', 'i', '查看全部 ({1})'],
  ['^See (\\d+) more$', '', '查看其余 {1} 个'],
  ['^Show (\\d+) breakdowns?$', '', '显示 {1} 项明细'],
  ['^\\+(\\d+) more$', '', '另有 {1} 项'],
  ['^Select Sidebar Item (\\d+)$', '', '切换到侧栏第 {1} 项'],
  ['^Move to Group: (.+)$', '', '移动到分组：{1}'],
  ['^All changes since (.+)$', '', '自 {1} 以来的全部更改'],
  ['^Version (\\d[\\w.-]*)$', '', '版本 {1}'],

  // Plan and quota
  ['^You have used some of your weekly limit, it will fully refresh in (.+)\\.$', '', '你已使用部分每周额度，将在 {1|dur}后完全恢复。'],
  ['^You have used some of your 5-hour limit, it will fully refresh in (.+)\\.$', '', '你已使用部分 5 小时额度，将在 {1|dur}后完全恢复。'],
  ['^(\\d+(?:\\.\\d+)?)% left$', 'i', '剩余 {1}%'],
  ['^Resets in (.+)$', '', '{1|dur}后重置'],
  ['^Your [Pp]lan: (.+)$', '', '当前套餐：{1}'],
  ['^Available AI Credits: (.+)$', 'i', '可用 AI 积分：{1}'],
  ['^Shared with: (.+)$', 'i', '共享额度：{1}'],
  ['^You can upgrade to an? higher (.+?) plan to receive the highest rate limits\\.$', '', '可升级到更高阶的 {1} 套餐以获得最高速率限额。'],
  ['^You can upgrade to an? (.+?) plan to receive higher rate limits\\.$', '', '可升级到 {1} 套餐以获得更高速率限额。'],
  ['^to use Gemini models at API pricing for chats in (.+?)\\.$', '', '以按 API 价格在 {1} 的聊天中使用 Gemini 模型。'],
  ['^Leaving on ([A-Za-z]+ \\d+(?:, \\d{4})?)\\.?$', '', '将于 {1|date}下线。'],
  // Quota windows: "5h limit", the Gemini labels built from them, banked resets.
  ['^(\\d+[smhd]) limit$', '', '{1|dur}限额'],
  ['^Gemini (\\d+[smhd])$', '', 'Gemini {1|dur}'],
  ['^Gemini (\\d+[smhd]) \\+ Daily$', '', 'Gemini {1|dur} + 每日'],
  ['^Gemini (\\d+[smhd]) \\+ Weekly$', '', 'Gemini {1|dur} + 每周'],
  ['^Gemini (\\d+[smhd]) \\+ Daily \\+ Weekly$', '', 'Gemini {1|dur} + 每日 + 每周'],
  ['^Gemini (\\d+)-hour limit$', '', 'Gemini {1} 小时限额'],
  ['^Gemini (\\d+)-hour and daily limits$', '', 'Gemini {1} 小时和每日限额'],
  ['^Gemini (\\d+)-hour and weekly limits$', '', 'Gemini {1} 小时和每周限额'],
  ['^Gemini (\\d+)-hour, daily and weekly limits$', '', 'Gemini {1} 小时、每日和每周限额'],
  ['^(\\d+) banked resets$', '', '{1} 次储备重置'],
  ['^, expires ([A-Za-z]+ \\d+(?:, \\d{4})?)$', '', '，{1|date}到期'],
  ['^Redeemed (.+?)! (.+?) (?:is|are) back to 100%\\.$', '', '已兑换{1|t}！{2|t}已恢复到 100%。'],
  ['^(\\d+) agents are busy$', '', '{1} 个智能体繁忙'],

  // Relative times ("8d ago", "3 hours ago")
  ['^(\\d+\\s*(?:mo|[smhdwy]|seconds?|minutes?|hours?|days?|weeks?|months?|years?)) ago$', '', '{1|dur}前'],

  // Settings
  ['^Small holiday details through (.+)$', '', '节日小装饰（持续到 {1|date}）'],

  // Home and feedback
  // The three home greetings; the name is only echoed back, never stored.
  ['^Welcome back, (.+?)\\. Where should we pick up\\?$', '', '欢迎回来，{1}。我们从哪里继续？'],
  ['^Hey (.+?), what should we build today\\?$', '', '嗨，{1}，今天想做点什么？'],
  ["^Good to see you, (.+?)\\. What's next\\?$", '', '见到你真好，{1}。接下来做什么？'],
  ['^Send feedback as (.+)$', '', '以 {1} 身份提交反馈'],
];

const DATES = { md: '{m} 月 {d} 日', ymd: '{y} 年 {m} 月 {d} 日' };
export const ZH_CN_UNITS: Record<string, string> = { s: '秒', m: '分钟', h: '小时', d: '天', w: '周', mo: '个月', y: '年', ...DATES };
export const ZH_TW_UNITS: Record<string, string> = { s: '秒', m: '分鐘', h: '小時', d: '天', w: '週', mo: '個月', y: '年', ...DATES };
