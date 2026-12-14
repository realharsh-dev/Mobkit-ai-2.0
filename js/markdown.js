// A small, safe Markdown renderer for AI chat replies.

import { escapeHtml } from './ui.js';

function inline(raw) {
  const codeSpans = [];

  let text = escapeHtml(raw).replace(/`([^`]+)`/g, (_, code) => {
    codeSpans.push(code);
    return `\u0000${codeSpans.length - 1}\u0000`;
  });

  text = text
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_]+)__/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=$|[\s).,;:!?])/g, '$1<em>$2</em>')
    .replace(/(^|[\s(])_([^_\n]+)_(?=$|[\s).,;:!?])/g, '$1<em>$2</em>')
    .replace(
      /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
      '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>',
    );

  return text.replace(/\u0000(\d+)\u0000/g, (_, index) => {
    const code = codeSpans[Number(index)] || '';
    return `<code>${code}</code>`;
  });
}

function splitTableRow(row) {
  return row
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

export function renderMarkdown(source) {
  const text = String(source ?? '').replace(/\r\n?/g, '\n').trim();
  if (!text) return '';

  const lines = text.split('\n');
  const output = [];

  let paragraph = [];
  let listType = null;
  let listItems = [];
  let codeLines = null;

  const closeParagraph = () => {
    if (!paragraph.length) return;
    output.push(`<p>${paragraph.map(inline).join(' ')}</p>`);
    paragraph = [];
  };

  const closeList = () => {
    if (!listType) return;
    output.push(
      `<${listType}>${listItems.map((item) => `<li>${inline(item)}</li>`).join('')}</${listType}>`,
    );
    listType = null;
    listItems = [];
  };

  const closeBlocks = () => {
    closeParagraph();
    closeList();
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];

    if (codeLines !== null) {
      if (/^\s*```/.test(line)) {
        output.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
        codeLines = null;
      } else {
        codeLines.push(line);
      }
      continue;
    }

    if (/^\s*```/.test(line)) {
      closeBlocks();
      codeLines = [];
      continue;
    }

    if (!line.trim()) {
      closeBlocks();
      continue;
    }

    // Markdown table: header + separator row.
    const nextLine = lines[index + 1] || '';
    if (line.includes('|') && /^\s*\|?[\s:|-]*-[\s:|-]*\|[\s:|-]*$/.test(nextLine)) {
      closeBlocks();
      const header = splitTableRow(line);
      const rows = [];
      index += 2;
      while (index < lines.length && lines[index].includes('|') && lines[index].trim()) {
        rows.push(splitTableRow(lines[index]));
        index += 1;
      }
      index -= 1;

      const headHtml = header.map((cell) => `<th>${inline(cell)}</th>`).join('');
      const bodyHtml = rows
        .map(
          (row) =>
            `<tr>${header.map((_, column) => `<td>${inline(row[column] || '')}</td>`).join('')}</tr>`,
        )
        .join('');

      output.push(
        `<div class="table-wrap"><table><thead><tr>${headHtml}</tr></thead><tbody>${bodyHtml}</tbody></table></div>`,
      );
      continue;
    }

    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      closeBlocks();
      const level = Math.min(5, heading[1].length + 2);
      output.push(`<h${level}>${inline(heading[2])}</h${level}>`);
      continue;
    }

    if (/^\s*([-*_])\s*\1\s*\1[\s\1]*$/.test(line)) {
      closeBlocks();
      output.push('<hr>');
      continue;
    }

    if (/^\s*>\s?/.test(line)) {
      closeBlocks();
      output.push(`<blockquote>${inline(line.replace(/^\s*>\s?/, ''))}</blockquote>`);
      continue;
    }

    const unordered = /^\s*[-*+•]\s+(.*)$/.exec(line);
    if (unordered) {
      closeParagraph();
      if (listType && listType !== 'ul') closeList();
      listType = 'ul';
      listItems.push(unordered[1]);
      continue;
    }

    const ordered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (ordered) {
      closeParagraph();
      if (listType && listType !== 'ol') closeList();
      listType = 'ol';
      listItems.push(ordered[1]);
      continue;
    }

    closeList();
    paragraph.push(line.trim());
  }

  if (codeLines !== null) {
    output.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
  }
  closeBlocks();

  return output.join('');
}
