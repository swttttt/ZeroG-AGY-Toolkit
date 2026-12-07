// The highlights of a release's notes that Antigravity's update card shows.
import { describe, expect, it } from 'vitest';
import { noteHighlights } from '../src/update/notes';

/** A release body as scripts/release-notes.mjs writes it from CHANGELOG.md. */
const BODY = `## ZeroG-AGY-Toolkit 0.6.0

### Added

- **Antigravity in 12 languages.** Its own interface, menus and dialogs, following the system's language.
  Continued on a second line that is part of the entry above.
  - A nested point, not an entry of its own.
- **One-click account switching** on macOS and Linux.

### Changed

- The interface language follows the system unless you choose one. More text after the first sentence.
- **For maintainers:** the release script now signs \`SHA256SUMS.txt\`.

### Fixed

- **[Antigravity's window](https://example.com/issue/1) no longer freezes** while another plugin writes the title.

### Security

- **Release packages are checked against the signing key** before anything is installed.

---

### Install or update

- Download \`ZeroG-AGY-Toolkit-v0.6.0-universal.zip\` and run the installer.
`;

describe('release note highlights', () => {
  it('takes each entry’s lead with its kind, security first, and counts the rest', () => {
    const { items, total } = noteHighlights(BODY);
    expect(items).toEqual([
      { kind: 'security', text: 'Release packages are checked against the signing key' },
      { kind: 'added', text: 'Antigravity in 12 languages' },
      { kind: 'added', text: 'One-click account switching' },
    ]);
    // Five entries: the maintainers' one, nested points and the install footer are not counted.
    expect(total).toBe(5);
    expect(noteHighlights(BODY, 10).items.map((n) => `${n.kind}: ${n.text}`)).toEqual([
      'security: Release packages are checked against the signing key',
      'added: Antigravity in 12 languages',
      'added: One-click account switching',
      'changed: The interface language follows the system unless you choose one',
      "fixed: Antigravity's window no longer freezes",
    ]);
  });

  it('stops at the install footer even without a rule, and reads Chinese headings and CRLF', () => {
    const body = '### 新增\r\n\r\n- **标题栏一键更新。** 说明\r\n\r\n### 修复\r\n\r\n- 窗口不再卡住。后面的句子\r\n\r\n### 安装\r\n\r\n- 下载安装包\r\n';
    expect(noteHighlights(body)).toEqual({
      items: [
        { kind: 'added', text: '标题栏一键更新' },
        { kind: 'fixed', text: '窗口不再卡住' },
      ],
      total: 2,
    });
  });

  it('shortens a long entry and treats entries under no known heading as changes', () => {
    const long = `- ${'word '.repeat(60)}`;
    const { items } = noteHighlights(`## v1.0.0\n${long}`);
    expect(items[0]!.kind).toBe('changed');
    expect(items[0]!.text.length).toBeLessThanOrEqual(110);
    expect(items[0]!.text.endsWith('…')).toBe(true);
  });

  it('shows the leads in the reader’s language when the release has one for every entry', () => {
    // In the order written, maintainers' entry left out; security still comes first.
    const zh = ['**Antigravity 支持 12 种语言。**', '跨平台一键切换账号', '界面语言跟随系统', '其他插件写标题时窗口不再卡住', '安装前按签名密钥校验发布包。'];
    expect(noteHighlights(BODY, 3, zh)).toEqual({
      items: [
        { kind: 'security', text: '安装前按签名密钥校验发布包' },
        { kind: 'added', text: 'Antigravity 支持 12 种语言' },
        { kind: 'added', text: '跨平台一键切换账号' },
      ],
      total: 5,
    });
    // One line too few or too many could pair a line with the wrong kind: the notes stay as written.
    expect(noteHighlights(BODY, 3, zh.slice(1)).items[0]!.text).toBe('Release packages are checked against the signing key');
    expect(noteHighlights(BODY, 3, [...zh, 'extra']).items[1]!.text).toBe('Antigravity in 12 languages');
    // An empty line keeps the entry's own text; a long one is shortened like any other.
    const mixed = noteHighlights(BODY, 10, ['', '长'.repeat(200), 'c', 'd', 'e']).items;
    expect(mixed[1]!.text).toBe('Antigravity in 12 languages');
    expect(mixed[2]!.text).toHaveLength(110);
  });

  it('has nothing to show for an empty or free-text body', () => {
    expect(noteHighlights('')).toEqual({ items: [], total: 0 });
    expect(noteHighlights('Just a paragraph about the release.')).toEqual({ items: [], total: 0 });
    expect(noteHighlights(BODY, 0)).toEqual({ items: [], total: 5 });
  });
});
