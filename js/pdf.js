// Branded A4 PDF builder for MobKit AI study notes.
// Uses the locally vendored jsPDF UMD build (window.jspdf).

const REPLACEMENTS = [
  [/[\u2018\u2019\u201A\u201B\u2032]/g, "'"],
  [/[\u201C\u201D\u201E\u201F\u2033]/g, '"'],
  [/[\u2010-\u2015\u2212]/g, '-'],
  [/\u2026/g, '...'],
  [/[\u2022\u25CF\u25AA\u2023]/g, '-'],
  [/\u2192/g, '->'],
  [/\u2190/g, '<-'],
  [/\u2194/g, '<->'],
  [/\u21D2/g, '=>'],
  [/\u21D0/g, '<='],
  [/\u00D7/g, 'x'],
  [/\u00F7/g, '/'],
  [/\u2264/g, '<='],
  [/\u2265/g, '>='],
  [/\u2260/g, '!='],
  [/\u2248/g, '~'],
  [/\u00B1/g, '+/-'],
  [/\u221E/g, 'infinity'],
  [/\u221A/g, 'sqrt'],
  [/\u2211/g, 'sum'],
  [/\u222B/g, 'integral'],
  [/\u20B9/g, 'Rs. '],
  [/\u00B0/g, ' deg'],
  [/\u0394/g, 'delta '],
  [/\u03B1/g, 'alpha'],
  [/\u03B2/g, 'beta'],
  [/\u03B3/g, 'gamma'],
  [/\u03B8/g, 'theta'],
  [/\u03BB/g, 'lambda'],
  [/\u03BC/g, 'mu'],
  [/\u03A9/g, 'ohm'],
  [/\u03C0/g, 'pi'],
  [/\u2080/g, '0'],
  [/\u2081/g, '1'],
  [/\u2082/g, '2'],
  [/\u2083/g, '3'],
  [/\u2084/g, '4'],
  [/\u2085/g, '5'],
  [/\u2086/g, '6'],
  [/\u2087/g, '7'],
  [/\u2088/g, '8'],
  [/\u2089/g, '9'],
  [/\u00B9/g, '1'],
  [/\u00B2/g, '2'],
  [/\u00B3/g, '3'],
  [/\u00BD/g, '1/2'],
  [/\u00BC/g, '1/4'],
  [/\u00BE/g, '3/4'],
  [/[\u2713\u2714\u2715\u2716\u2717\u2718]/g, ''],
  [/[\u2000-\u200F\u202F\u205F\u2060\uFEFF]/g, ' '],
  [/\u00AD/g, ''],
  [/\u00A0/g, ' '],
];

function pdfClean(value) {
  let text = String(value ?? '');

  for (const [pattern, replacement] of REPLACEMENTS) {
    text = text.replace(pattern, replacement);
  }

  text = text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  text = text.replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '');
  text = text.replace(/\*\*/g, '').replace(/[ \t]+/g, ' ');

  return text.trim();
}

function formatLongDate(value) {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

let logoCache = null;

function loadLogoDataUrl() {
  if (logoCache) return logoCache;

  logoCache = new Promise((resolve) => {
    try {
      const image = new Image();
      image.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = 640;
          canvas.height = 640;
          const context = canvas.getContext('2d');
          context.clearRect(0, 0, 640, 640);
          context.drawImage(image, 0, 0, 640, 640);
          resolve(canvas.toDataURL('image/png'));
        } catch {
          resolve(null);
        }
      };
      image.onerror = () => resolve(null);
      image.src = 'logo.svg';
    } catch {
      resolve(null);
    }
  });

  return logoCache;
}

function slugify(value) {
  return (
    pdfClean(value)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'mobkit-notes'
  );
}

export async function downloadNotesPdf(notes, meta = {}) {
  if (!notes?.title || !Array.isArray(notes.sections)) {
    throw new Error('There are no notes to export yet.');
  }
  if (!window.jspdf?.jsPDF) {
    throw new Error('The PDF engine did not load. Refresh the page and try again.');
  }

  const { jsPDF } = window.jspdf;
  const logo = await loadLogoDataUrl();

  const doc = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 46;
  const contentWidth = pageWidth - margin * 2;
  const contentBottom = pageHeight - 78;

  const C = {
    ink: [16, 24, 40],
    body: [71, 84, 103],
    muted: [102, 112, 133],
    faint: [152, 162, 179],
    line: [231, 234, 243],
    tint: [245, 248, 255],
    indigo: [78, 107, 255],
    indigoSoft: [238, 241, 255],
    indigoDark: [58, 82, 224],
    teal: [15, 191, 163],
    tealDark: [7, 138, 118],
    mint: [238, 252, 248],
    white: [255, 255, 255],
  };

  const setFill = ([r, g, b]) => doc.setFillColor(r, g, b);
  const setText = ([r, g, b]) => doc.setTextColor(r, g, b);
  const setDraw = ([r, g, b]) => doc.setDrawColor(r, g, b);

  let y = 0;

  const wrap = (value, width) => {
    const text = pdfClean(value);
    if (!text) return [];

    const lines = [];
    for (const paragraph of text.split(/\n+/)) {
      if (!paragraph.trim()) continue;
      lines.push(...doc.splitTextToSize(paragraph.trim(), width));
    }
    return lines;
  };

  const drawLogo = (x, top, size) => {
    if (logo) {
      doc.addImage(logo, 'PNG', x, top, size, size);
      return;
    }

    setFill(C.indigo);
    doc.roundedRect(x, top, size, size, size * 0.23, size * 0.23, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(size * 0.38);
    doc.setTextColor(255, 255, 255);
    doc.text('M', x + size / 2, top + size * 0.64, { align: 'center' });
  };

  const runningHeader = () => {
    drawLogo(margin, 30, 17);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    setText(C.ink);
    doc.text('MobKit AI', margin + 22, 41);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    setText(C.faint);
    doc.text('STUDY NOTES', pageWidth - margin, 41, { align: 'right' });

    setDraw(C.line);
    doc.setLineWidth(0.7);
    doc.line(margin, 52, pageWidth - margin, 52);

    setDraw(C.indigo);
    doc.setLineWidth(2);
    doc.line(margin, 52, margin + 32, 52);

    setDraw(C.teal);
    doc.line(margin + 32, 52, margin + 46, 52);

    y = 80;
  };

  const ensure = (space) => {
    if (y + space <= contentBottom) return;
    doc.addPage();
    runningHeader();
  };

  const firstHeader = () => {
    drawLogo(margin, 38, 30);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    setText(C.ink);
    doc.text('MobKit AI', margin + 40, 51);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    setText(C.muted);
    doc.text('STUDY WORKSPACE', margin + 40, 63);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    setText(C.muted);
    doc.text('STUDY NOTES', pageWidth - margin, 51, { align: 'right' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    setText(C.faint);
    doc.text(formatLongDate(meta.generatedAt), pageWidth - margin, 63, { align: 'right' });

    setDraw(C.line);
    doc.setLineWidth(0.8);
    doc.line(margin, 82, pageWidth - margin, 82);

    setDraw(C.indigo);
    doc.setLineWidth(2.4);
    doc.line(margin, 82, margin + 44, 82);

    setDraw(C.teal);
    doc.line(margin + 44, 82, margin + 62, 82);

    y = 112;
  };

  const drawTitleAndMeta = () => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(23);

    const titleLines = wrap(notes.title || 'Study notes', contentWidth);
    if (titleLines.length > 4) {
      titleLines.length = 4;
      titleLines[3] = `${titleLines[3].replace(/\s+\S*$/, '')}...`;
    }

    setText(C.ink);
    for (const line of titleLines) {
      doc.text(line, margin, y + 20);
      y += 28;
    }
    y += 3;

    const subject = pdfClean(notes.subject || 'General').slice(0, 52) || 'General';
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    const pillWidth = Math.min(contentWidth - 140, doc.getTextWidth(subject) + 16);

    setFill(C.mint);
    doc.roundedRect(margin, y, pillWidth, 17, 8.5, 8.5, 'F');
    setText(C.tealDark);
    doc.text(subject, margin + 8, y + 11.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    setText(C.muted);
    const details = [meta.level, formatLongDate(meta.generatedAt)].filter(Boolean).join('  |  ');
    doc.text(pdfClean(details), margin + pillWidth + 10, y + 11.5);

    y += 29;
  };

  const drawSummary = () => {
    if (!notes.summary) return;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    const lines = wrap(notes.summary, contentWidth - 34);
    if (!lines.length) return;

    const boxHeight = lines.length * 14.6 + 22;
    ensure(boxHeight + 6);

    setFill(C.tint);
    doc.roundedRect(margin, y, contentWidth, boxHeight, 8, 8, 'F');

    setFill(C.indigo);
    doc.rect(margin, y + 1, 3, boxHeight - 2, 'F');

    setText(C.body);
    lines.forEach((line, index) => doc.text(line, margin + 17, y + 16 + index * 14.6));

    y += boxHeight + 22;
  };

  const drawSectionHeading = (number, heading) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    const headingLines = wrap(heading, contentWidth - 32).slice(0, 3);
    if (!headingLines.length) return;

    const height = Math.max(20, headingLines.length * 16);
    ensure(height + 14);

    setFill(C.indigoSoft);
    doc.roundedRect(margin, y, 20, 20, 5, 5, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    setText(C.indigoDark);
    doc.text(String(number), margin + 10, y + 13.5, { align: 'center' });

    doc.setFontSize(13);
    setText(C.ink);
    headingLines.forEach((line, index) => {
      doc.text(line, margin + 29, y + 13 + index * 16);
    });

    y += height + 8;
  };

  const drawBullets = (bullets) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10.2);

    for (const bullet of bullets || []) {
      const lines = wrap(bullet, contentWidth - 22);
      if (!lines.length) continue;

      const height = lines.length * 14.4;
      ensure(height + 6);

      setFill([170, 182, 248]);
      doc.circle(margin + 4, y + 5, 1.7, 'F');

      setText(C.body);
      lines.forEach((line, index) => doc.text(line, margin + 14, y + 9 + index * 14.4));

      y += height + 5;
    }

    y += 9;
  };

  const drawKeyTerms = (terms) => {
    if (!Array.isArray(terms) || !terms.length) return;

    drawSectionHeading('Aa', 'Key terms');

    for (let index = 0; index < terms.length; index += 1) {
      const term = terms[index]?.term || '';
      const definition = terms[index]?.definition || '';

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.8);
      const termLines = wrap(term, 92);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      const definitionLines = wrap(definition, contentWidth - 126);

      if (!termLines.length && !definitionLines.length) continue;

      const rowHeight = Math.max(termLines.length, definitionLines.length, 1) * 13.2 + 13;
      ensure(rowHeight + 1);

      if (index % 2 === 0) {
        setFill([249, 250, 253]);
        doc.rect(margin, y, contentWidth, rowHeight, 'F');
      }

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.8);
      setText(C.ink);
      termLines.forEach((line, lineIndex) => {
        doc.text(line, margin + 2, y + 12 + lineIndex * 13.2);
      });

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      setText(C.muted);
      definitionLines.forEach((line, lineIndex) => {
        doc.text(line, margin + 120, y + 12 + lineIndex * 13.2);
      });

      setDraw(C.line);
      doc.setLineWidth(0.6);
      doc.line(margin, y + rowHeight, pageWidth - margin, y + rowHeight);

      y += rowHeight;
    }

    y += 16;
  };

  const drawRecap = (items) => {
    if (!Array.isArray(items) || !items.length) return;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.8);
    const prepared = items
      .map((item) => wrap(item, contentWidth - 46))
      .filter((lines) => lines.length);
    if (!prepared.length) return;

    const bodyHeight = prepared.reduce((total, lines) => total + lines.length * 13.2 + 4, 0);
    const boxHeight = 32 + bodyHeight + 8;
    ensure(boxHeight + 10);

    setFill(C.mint);
    doc.roundedRect(margin, y, contentWidth, boxHeight, 10, 10, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    setText(C.tealDark);
    doc.text('QUICK RECAP', margin + 16, y + 18);

    let lineTop = y + 32;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.8);
    setText([63, 92, 85]);

    for (const lines of prepared) {
      setFill(C.teal);
      doc.circle(margin + 20, lineTop + 4.5, 1.7, 'F');
      lines.forEach((line, index) => {
        doc.text(line, margin + 30, lineTop + 8 + index * 13.2);
      });
      lineTop += lines.length * 13.2 + 4;
    }

    y += boxHeight + 20;
  };

  const drawClosing = () => {
    ensure(146);

    setDraw(C.line);
    doc.setLineWidth(0.8);
    doc.line(margin, y, pageWidth - margin, y);
    y += 24;

    const size = 42;
    drawLogo((pageWidth - size) / 2, y, size);
    y += size + 17;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    setText(C.ink);
    doc.text('Made with MobKit AI', pageWidth / 2, y, { align: 'center' });

    y += 14;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    setText(C.muted);
    doc.text('Clear notes. Better revision.', pageWidth / 2, y, { align: 'center' });

    y += 11;
    doc.setFontSize(7.5);
    setText(C.faint);
    doc.text(`Generated ${formatLongDate(meta.generatedAt)}`, pageWidth / 2, y, { align: 'center' });
  };

  const drawFooters = () => {
    const totalPages = doc.getNumberOfPages();

    for (let page = 1; page <= totalPages; page += 1) {
      doc.setPage(page);

      const footerBaseline = pageHeight - 33;
      setDraw(C.line);
      doc.setLineWidth(0.6);
      doc.line(margin, footerBaseline - 13, pageWidth - margin, footerBaseline - 13);

      drawLogo(margin, footerBaseline - 9, 11);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      setText(C.muted);
      doc.text('Made with MobKit AI', margin + 16, footerBaseline + 1);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      setText(C.faint);
      doc.text(`Page ${page} of ${totalPages}`, pageWidth - margin, footerBaseline + 1, {
        align: 'right',
      });
    }
  };

  // ---- build the document ----
  firstHeader();
  drawTitleAndMeta();
  drawSummary();

  (notes.sections || []).forEach((section, index) => {
    drawSectionHeading(String(index + 1).padStart(2, '0'), section.heading || 'Key ideas');
    drawBullets(section.bullets);
  });

  drawKeyTerms(notes.keyTerms);
  drawRecap(notes.recap);
  drawClosing();
  drawFooters();

  doc.setProperties({
    title: pdfClean(notes.title) || 'MobKit AI study notes',
    subject: `${pdfClean(notes.subject) || 'General'} study notes`,
    author: 'MobKit AI',
    creator: 'MobKit AI — Study Workspace',
    keywords: 'MobKit AI, study notes, revision',
  });

  doc.save(`${slugify(notes.title)}-mobkit-ai.pdf`);
}
