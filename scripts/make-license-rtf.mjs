import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * 把 build/LICENSE.txt（UTF-8 纯文本）转成 NSIS 能正确显示的 RTF 许可文件。
 *
 * 背景：NSIS 的 MUI_PAGE_LICENSE 对 .txt 是按系统 ANSI 代码页读取的，
 * 中文 Windows 上 UTF-8 文本会变成乱码；而 .rtf 里用 \uNNNN? 转义后由 RichEdit 渲染，
 * 与系统代码页无关。
 *
 * 用法：node scripts/make-license-rtf.mjs
 */
const here = dirname(fileURLToPath(import.meta.url));
const project = join(here, '..');
const src = join(project, 'build', 'LICENSE.txt');
const dst = join(project, 'build', 'LICENSE.rtf');

const raw = readFileSync(src, 'utf8').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
const lines = raw.split('\n');

function escapeRtfLine(line) {
  let out = '';
  for (let i = 0; i < line.length; i++) {
    const code = line.charCodeAt(i);
    const ch = line[i];
    if (ch === '\\') out += '\\\\';
    else if (ch === '{') out += '\\{';
    else if (ch === '}') out += '\\}';
    else if (ch === '\t') out += '\\tab ';
    else if (code < 0x20) continue;
    else if (code <= 0x7e) out += ch;
    else {
      // RTF 的 \uN 接受有符号 16 位整数
      const signed = code > 0x7fff ? code - 0x10000 : code;
      out += `\\u${signed}?`;
    }
  }
  return out;
}

// 第一行作为标题加粗放大
const first = lines[0] ?? '';
let body = `{\\b\\fs26 ${escapeRtfLine(first)}\\par}\\par\\b0\\fs19 `;
for (let i = 1; i < lines.length; i++) {
  const line = lines[i];
  body += line.trim() === '' ? '\\par\n' : escapeRtfLine(line) + '\\par\n';
}

const rtf =
  '{\\rtf1\\ansi\\ansicpg936\\deff0' +
  '{\\fonttbl{\\f0\\fnil\\fcharset134 Microsoft YaHei;}}' +
  '\\viewkind4\\uc1\\pard\\lang2052\\f0\\fs19 ' +
  body +
  '}\n';

writeFileSync(dst, rtf, 'utf8');
console.log(`已生成 ${dst}（${Buffer.byteLength(rtf, 'utf8')} 字节）`);
