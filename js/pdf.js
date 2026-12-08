// =====================================================================
//  Uspomene -> PDF (A4). Radi u pregledniku, bez interneta za izradu:
//  jsPDF i fontovi su u samoj aplikaciji (js/vendor, fonts/).
// =====================================================================

const C = {
  brown: [67, 49, 15],
  olive: [63, 77, 20],
  gold: [159, 140, 77],
  cream: [246, 241, 230],
  cream2: [237, 228, 208],
  line: [228, 217, 191],
  muted: [108, 98, 76],
  ink: [0, 0, 0],
  white: [255, 255, 255],
};
const W = 210, H = 297, M = 16;

let libPromise = null;
/** Učitaj jsPDF + fontove + logo (samo prvi put). */
function loadLib() {
  if (libPromise) return libPromise;
  libPromise = (async () => {
    if (!window.jspdf) {
      await new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'js/vendor/jspdf.umd.min.js';
        s.onload = resolve;
        s.onerror = () => reject(new Error('PDF alat se nije učitao.'));
        document.head.append(s);
      });
    }
    const [regular, bold, logo] = await Promise.all([
      fetchBase64('fonts/Nunito-Regular.ttf'),
      fetchBase64('fonts/Nunito-ExtraBold.ttf'),
      fetchDataUrl('icons/cat-cream.png'),
    ]);
    return { jsPDF: window.jspdf.jsPDF, regular, bold, logo };
  })();
  libPromise.catch(() => { libPromise = null; }); // sljedeći put pokušaj opet
  return libPromise;
}

async function fetchBuffer(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('Nije se učitalo: ' + url);
  return res.arrayBuffer();
}
async function fetchBase64(url) {
  const bytes = new Uint8Array(await fetchBuffer(url));
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
async function fetchDataUrl(url) {
  return 'data:image/png;base64,' + await fetchBase64(url);
}

// Font ima latinicu (sa č ć đ š ž), € i osnovne znakove. Sve ostalo (npr. emoji) se izbaci.
const EXTRA = new Set([0x2013, 0x2014, 0x2018, 0x2019, 0x201a, 0x201c, 0x201d, 0x201e, 0x2022, 0x2026, 0x20ac, 0x2122, 0x2212]);
export function pdfText(s) {
  return [...String(s ?? '').normalize('NFC')]
    .filter((ch) => {
      const c = ch.codePointAt(0);
      return (c >= 0x20 && c < 0x7f) || (c >= 0xa0 && c < 0x180) || EXTRA.has(c);
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Napravi PDF za jedan mjesec.
 * @param {object} month  rezultat buildMonth()
 * @param {object} o      { whoName, groupColor, categories, fmtScore, fmtEur, shortDate, visitsWord, madeOn }
 * @returns {Promise<Blob>}
 */
export async function monthPdf(month, o) {
  const { jsPDF, regular, bold, logo } = await loadLib();
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  doc.addFileToVFS('Nunito-Regular.ttf', regular);
  doc.addFont('Nunito-Regular.ttf', 'Nunito', 'normal');
  doc.addFileToVFS('Nunito-ExtraBold.ttf', bold);
  doc.addFont('Nunito-ExtraBold.ttf', 'Nunito', 'bold');
  doc.setProperties({ title: `Kavica – ${month.label}`, subject: 'Uspomene', creator: 'Kavica' });

  const font = (style, size, color = C.ink) => { doc.setFont('Nunito', style); doc.setFontSize(size); doc.setTextColor(...color); };
  const fill = (c) => doc.setFillColor(...c);
  const text = (s, x, y, opt) => doc.text(pdfText(s), x, y, opt);
  const fit = (s, width) => doc.splitTextToSize(pdfText(s), width);
  const BOTTOM = H - 16;
  let y = 0;

  // ---- naslovna traka ----
  fill(C.brown); doc.rect(0, 0, W, 46, 'F');
  const logoH = 20, logoW = logoH * 256 / 230;
  doc.addImage(logo, 'PNG', M, 13, logoW, logoH);
  const tx = M + logoW + 7;
  font('bold', 9, C.gold); doc.setCharSpace(0.6); text('USPOMENE', tx, 19); doc.setCharSpace(0);
  font('bold', 24, C.cream); text(month.label, tx, 30);
  font('normal', 10, C.gold); text(o.subtitle, tx, 37.5);

  const continuationHeader = () => {
    fill(C.brown); doc.rect(0, 0, W, 14, 'F');
    doc.addImage(logo, 'PNG', M, 3.2, 8.5, 7.6);
    font('bold', 10.5, C.cream); text(`Kavica · ${month.label}`, M + 12, 9.1);
    y = 26;
  };
  let repeatHead = null; // zaglavlje tablice koje se ponovi na novoj stranici
  const ensure = (h) => { if (y + h > BOTTOM) { doc.addPage(); continuationHeader(); if (repeatHead) repeatHead(); } };

  // ---- 4 broja ----
  y = 56;
  const stats = [
    [String(month.visitCount), month.visitCount % 10 === 1 && month.visitCount % 100 !== 11 ? 'posjet' : 'posjeta'],
    [String(month.placeCount), month.placeCount === 1 ? 'kafić' : 'kafića'],
    [String(month.newPlaces.length), month.newPlaces.length === 1 ? 'novi kafić' : 'novih kafića'],
    [o.fmtEur(month.spent), 'potrošeno'],
  ];
  const gap = 4, bw = (W - 2 * M - gap * 3) / 4;
  stats.forEach(([val, label], i) => {
    const x = M + i * (bw + gap);
    fill(C.cream); doc.roundedRect(x, y, bw, 22, 3, 3, 'F');
    font('bold', val.length > 8 ? 13 : 17, C.brown); text(val, x + 5, y + 11);
    font('normal', 8.5, C.muted); text(label, x + 5, y + 17.5);
  });
  y += 30;

  // ---- kafić mjeseca ----
  if (month.best) {
    const b = month.best;
    fill(C.olive); doc.roundedRect(M, y, W - 2 * M, 24, 3, 3, 'F');
    font('bold', 8, C.gold); doc.setCharSpace(0.5); text('KAFIĆ MJESECA', M + 6, y + 7.5); doc.setCharSpace(0);
    font('bold', 15, C.cream); text(fit(b.name, W - 2 * M - 45)[0], M + 6, y + 15);
    font('normal', 9, C.cream2); text([b.city, o.shortDate(b.date), o.whoName(b.who)].filter(Boolean).join(' · '), M + 6, y + 20.5);
    font('bold', 22, C.cream); text(o.fmtScore(b.score), W - M - 6, y + 15.5, { align: 'right' });
    font('normal', 8, C.cream2); text('ocjena', W - M - 6, y + 20.5, { align: 'right' });
    y += 31;
  }

  // ---- gradovi + novi kafići ----
  const infoLine = (label, value) => {
    if (!value) return;
    const lines = fit(value, W - 2 * M - 28);
    ensure(lines.length * 4.6 + 3);
    font('bold', 9.5, C.brown); text(label, M, y);
    font('normal', 9.5, C.ink); doc.text(lines, M + 28, y);
    y += lines.length * 4.6 + 2;
  };
  infoLine('Gradovi', month.cities.map((c) => (c.n > 1 ? `${c.city} (${c.n})` : c.city)).join(', '));
  infoLine('Novi kafići', month.newPlaces.join(', '));
  y += 4;

  // ---- po osobama ----
  const COL_DATE = M + 3, COL_NAME = M + 22, COL_SCORE = W - M - 30, COL_AMT = W - M - 3;
  const NAME_W = COL_SCORE - COL_NAME - 12;

  const sectionHead = (title, right, color) => {
    repeatHead = null;
    ensure(26);
    fill(color); doc.roundedRect(M, y - 5.5, 2.2, 8, 1.1, 1.1, 'F');
    font('bold', 14, C.brown); text(title, M + 5.5, y + 0.8);
    font('normal', 9.5, C.muted); text(right, W - M, y + 0.8, { align: 'right' });
    y += 7;
  };
  const tableHead = (cols) => {
    repeatHead = () => tableHead(cols);
    font('bold', 7.5, C.muted); doc.setCharSpace(0.4);
    cols.forEach(([label, x, align]) => text(label, x, y, align ? { align } : undefined));
    doc.setCharSpace(0);
    y += 2.5;
    doc.setDrawColor(...C.line); doc.setLineWidth(0.3); doc.line(M, y, W - M, y);
    y += 1;
  };

  for (const g of month.groups) {
    const right = g.count
      ? `${o.visitsWord(g.count)}${g.spent ? ' · ' + o.fmtEur(g.spent) : ''}`
      : (g.spent ? o.fmtEur(g.spent) : '');
    sectionHead(o.whoName(g.key), right, o.groupColor(g.key));
    if (!g.items.length) {
      font('normal', 9.5, C.muted); text('Ovaj mjesec bez posjeta.', M + 3, y + 3); y += 14;
      continue;
    }
    tableHead([['DATUM', COL_DATE], ['KAFIĆ', COL_NAME], ['OCJENA', COL_SCORE, 'right'], ['IZNOS', COL_AMT, 'right']]);
    g.items.forEach((it, idx) => {
      font('bold', 10.5); const nameLines = fit(it.name, NAME_W);
      const detail = [it.city, ...o.categories.filter((c) => it.ratings[c.key]).map((c) => `${c.label} ${it.ratings[c.key]}`)].filter(Boolean).join(' · ');
      font('normal', 8); const detailLines = detail ? fit(detail, NAME_W) : [];
      const noteLines = it.note ? fit(`„${it.note}“`, NAME_W) : [];
      const h = 4 + nameLines.length * 4.6 + (detailLines.length + noteLines.length) * 3.6 + 2;
      ensure(h);
      if (idx % 2 === 0) { fill(C.cream); doc.rect(M, y, W - 2 * M, h, 'F'); }
      const top = y + 5.2;
      font('normal', 9.5, C.muted); text(o.shortDate(it.date), COL_DATE, top);
      font('bold', 10.5, C.ink); doc.text(nameLines, COL_NAME, top);
      if (detailLines.length) { font('normal', 8, C.muted); doc.text(detailLines, COL_NAME, top + nameLines.length * 4.6 - 0.6); }
      if (noteLines.length) { font('normal', 8, C.olive); doc.text(noteLines, COL_NAME, top + nameLines.length * 4.6 - 0.6 + detailLines.length * 3.6); }
      font('bold', 10.5, C.brown); text(o.fmtScore(it.score), COL_SCORE, top, { align: 'right' });
      font('normal', 9.5, C.ink); text(it.amount ? o.fmtEur(it.amount) : '–', COL_AMT, top, { align: 'right' });
      y += h;
    });
    y += 9;
  }

  // ---- ostali troškovi ----
  if (month.extras.length) {
    const sum = month.extras.reduce((a, e) => a + e.amount, 0);
    sectionHead('Ostali troškovi', o.fmtEur(Math.round(sum * 100) / 100), C.gold);
    const COL_WHO = W - M - 30;
    tableHead([['DATUM', COL_DATE], ['ŠTO', COL_NAME], ['TKO', COL_WHO, 'right'], ['IZNOS', COL_AMT, 'right']]);
    month.extras.forEach((e, idx) => {
      font('normal', 10); const lines = fit([e.note, e.place].filter(Boolean).join(' · ') || 'Trošak', COL_WHO - COL_NAME - 22);
      const h = 4 + lines.length * 4.4 + 2;
      ensure(h);
      if (idx % 2 === 0) { fill(C.cream); doc.rect(M, y, W - 2 * M, h, 'F'); }
      const top = y + 5.2;
      font('normal', 9.5, C.muted); text(o.shortDate(e.date), COL_DATE, top);
      font('normal', 10, C.ink); doc.text(lines, COL_NAME, top);
      font('normal', 9, C.muted); text(o.whoName(e.who), COL_WHO, top, { align: 'right' });
      font('normal', 9.5, C.ink); text(o.fmtEur(e.amount), COL_AMT, top, { align: 'right' });
      y += h;
    });
    y += 9;
  }

  // ---- podnožje na svakoj stranici ----
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    font('normal', 8, C.muted);
    text(`Kavica · Uspomene · ${month.label} · napravljeno ${o.madeOn}`, M, H - 9);
    text(`Stranica ${i} / ${pages}`, W - M, H - 9, { align: 'right' });
  }
  return doc.output('blob');
}

/** Spremi / podijeli PDF na mobitelu. */
export async function savePdf(blob, filename) {
  // samo u pregledu na claude.ai (u pravoj aplikaciji window.claude ne postoji)
  if (window.claude?.use) {
    const dl = await window.claude.use('downloads').catch(() => null);
    if (dl) {
      try {
        await dl.save({ filename, data: blob });
        return 'downloaded';
      } catch (err) {
        if (err?.code === 'declined') return 'cancelled';
        throw err;
      }
    }
  }
  const file = typeof File === 'function' ? new File([blob], filename, { type: 'application/pdf' }) : null;
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
  // aplikacija dodana na početni zaslon (posebno iPhone): "Podijeli" -> Spremi u Datoteke
  if (standalone && file && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename });
      return 'shared';
    } catch (err) {
      if (err?.name === 'AbortError') return 'cancelled';
      // inače probaj običnim preuzimanjem
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return 'downloaded';
}
