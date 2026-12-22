// Receipts from the US, UK and Europe: "NAME 3.48", "NAME £1.50", "NAME 1,29 B". Simpler
// rows than the Karachi layouts in parse.ts, but nothing marks where the items start, amounts
// may use a decimal comma or a sign on either side, and a tax letter often follows the price.
// parse.ts decides which reader a receipt goes to. Plain TS.
//
//   "GV WHOLE MILK 007874235187 F 3.48 X"        — barcode, flags
//   "1234567 KS ORG EGGS 7.99 A"                 — item number first
//   "BANANAS 0.73" + "1.24 lb @ 0.59 /lb"        — weight below (or above) the item
//   "COLA 2 x 1,29 2,58 A" / "COLA 1,29 x 2 2,58" — quantity in the row
//   "2 LECHE ENTERA 0,90 1,80"                   — quantity, price, total
import { parseSize } from '../compare/productName.ts';
import { findDate } from './dates.ts';
import type { ReceiptDate } from './dates.ts';
import type { ParsedReceipt, ReceiptItem, SummaryKind, SummaryLine } from './parse.ts';
import { money } from './text.ts';
import type { TextLine } from './text.ts';

const SIGN = '(?:[$£€]|(?:us|ca|c|au|a|nz)\\$|eur|gbp|usd|cad|aud|nzd)';
/** Always two decimals: "3.48", ".73", "1,29", "1,234.56", "1.234,56". */
const NUM = '(?:\\d{1,3}(?:,\\d{3})+\\.\\d{2}|\\d{1,3}(?:\\.\\d{3})+,\\d{2}|\\d{0,5}[.,]\\d{2})';
const AMOUNT = new RegExp(`^(\\(|-)?${SIGN}?(-)?(${NUM})${SIGN}?(-|\\))?(?:-?[a-z*])?$`, 'i');
const SIGN_ONLY = new RegExp(`^-?${SIGN}$`, 'i');
const HAS_SIGN = new RegExp(`(?:^|[\\s(-])${SIGN}\\s?-?\\d*[.,]\\d{2}(?!\\d)|\\d[.,]\\d{2}\\s?(?:[$£€]|eur|gbp|usd)(?![a-z])`, 'i');
const DECIMAL_COMMA = /(?:^|\s)-?€?\d{1,4},\d{2}(?!\d)/;
/** Tax letters and codes after a price: "3.48 X", "1,29 A *", "1,20 2". */
const FLAG = /^(?:[a-z]{1,2}|[a-z]\d|\d|\*+|#)$/i;
const UNIT = '(?:lbs?|kgs?|oz|g|ea(?:ch)?|st(?:k|ck)?|pcs?|pz|ud)';
const UNIT_ONLY = new RegExp(`^${UNIT}$`, 'i');

/** "2 @ 1.50", "1.24 lb @ $0.59 /lb", "0,456 kg x 1,59 EUR/kg", "2 @ 2/5.00", "0,456 kg 1,99 €/kg" + what follows. */
const DETAIL = new RegExp(
  `^(?:qty:?\\s*)?(\\d{1,3}(?:[.,]\\d{1,3})?)\\s*(${UNIT})?\\s*(@|x|×|\\*|\\bat\\b)?\\s*(?:(\\d{1,2})\\s*(?:lb|kg)?\\s*(?:/|for)\\s*)?${SIGN}?\\s*(\\d{0,4}[.,]\\d{2,3})\\s*(${SIGN}?\\s*(?:/|per\\b)\\s*${UNIT}\\b|${SIGN}?\\s*(?:ea|each)\\b)?\\s*${SIGN}?(?=\\s|$)`,
  'i',
);
/** The same inside a row, before the total: "2 x 1,29" or "1,29 x 2". */
const INLINE = new RegExp(`\\s(?:(\\d{1,2})\\s*[x×@*]\\s*${SIGN}?\\s*(${NUM})|${SIGN}?(${NUM})\\s*${SIGN}?\\s*[x×*]\\s*(\\d{1,2}))$`, 'i');

const COUNT = /^(?:total\s*(?:number\s*of\s*)?(?:items?|qty)|(?:number|no\.?|#)\s*(?:of\s*)?items|items?\s*(?:sold|count)|\d+\s*items?\b(?!.*[a-z]{3}.*\d[.,]\d{2}))/i;
// Products that start like one of these stay items: Total Greek yogurt, Tip Top bread, bar soap.
const SUMMARY: [SummaryKind, RegExp][] = [
  ['subtotal', /^(?:sub\s*-?\s*tot(?:al|aal|ale)?|zwischensumme|sous\s*-?\s*total|summe\s*netto)\b/i],
  ['discount', /^(?:total\s*(?:savings?|discounts?)|(?:[a-z']+\s+)?savings\b|discounts?\b|coupons?\b|(?:mfr|store|manufacturer)\s*coupon|promo(?:tion)?s?\b|vouchers?\b|you\s*saved|rabatt|preisvorteil|remise|descuento|sconto|korting)/i],
  ['tax', /^(?:(?:total\s*)?(?:sales\s*)?tax\b|(?:state|city|county|local)\s*tax|tax\s*\d|(?:incl\.?\s*)?(?:vat|mwst|ust|tva|iva|btw|gst|hst|pst|qst)\b)/i],
  ['fee', /^(?:(?:carrier\s*|paper\s*|plastic\s*|shopping\s*)?bags?\s*(?:fee|charge|tax)|carrier\s*bags?\b|(?:bottle\s*|btl\s*)?deposit|btl\s*dep\b|crv\b|ca\s*redemp|(?:einweg|mehrweg)?\s*-?pfand|statiegeld|delivery\b(?!\s*pizza)|service\s*(?:fee|charge)|small\s*order|tip\b(?!\s*top))/i],
  ['total', /^(?:grand\s*total|order\s*total|totale?\b(?!\s*(?:\d+(?:[.,]\d+)?\s*%|fage|greek|yog))|totaal\b|gesamt(?:betrag|summe)?\b|summe\b|(?:zu\s*zahlen|zahlbetrag)\b|(?:net\s*)?(?:a|à)\s*payer|(?:amount|balance)\s*(?:due|to\s*pay)|balance\b(?!\s*bars?\b)|to\s*pay\b|te\s*betalen|importe\b)/i],
  ['payment', /^(?:cash\b(?!\s*(?:&|and\b))|change\b(?!\s*mat)|(?:debit|credit|gift|bank)\s*(?:card|tend)?\b|card\b(?!\s*holder)|visa\b|master\s*card|amex|american\s*express|maestro|girocard|ec[\s-]*(?:cash|karte)|kartenzahlung|contactless|paid\b|payment|tender|bar(?=\s*(?:$|[$£€]|eur\b|-?\d+[.,]\d{2}))|gegeben|r[uü]ckgeld|carte\b|cb\b|esp[eè]ces|rendu|efectivo|tarjeta|cambio|contant[ei]|resto\b|bancomat|pin\b|wisselgeld)/i],
];
/** Never an item, even with a price-like number on the line. */
const META = /^(?:tel\b|phone|fax|store\s*(?:#|no|number)|st\s*#|op\s*#|te\s*#|tr\s*#|tc\s*#|ref\s*#|trans(?:action)?\b|receipt\b|invoice|order\s*(?:#|no|number|date)|date\b|time\b|datum|uhrzeit|cashier|manager|served\s*by|vat\s*(?:no|reg|number)|www\.|https?:|thank|points\b|member\s*(?:#|no|id)|auth|account|approval|aid\b|void\b|regular\s*price|reg\s*price|was\b)/i;
const DATE_OR_TIME = /\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b|\b\d{1,2}:\d{2}\b/;
const SECTION = /^(?:grocery|groceries|produce|dairy|meat|deli|bakery|frozen|beverages?|pharmacy|household|health\s*(?:&|and)\s*beauty|general\s*merchandise|home|pets?)\s*:?$/i;
/** US state and ZIP ("Bentonville, AR 72712"): numeric dates are month first. */
const US_ADDRESS = /\b(?:A[KLRZ]|C[AOT]|D[CE]|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ADEINOST]|N[CDEHJMVY]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|V[AT]|W[AIVY])\.?,?\s+\d{5}(?:-\d{4})?\b/;

/** What a receipt's own text says about where it's from. */
export function looksWestern(lines: string[]): 'yes' | 'no' | 'unsure' {
  const all = lines.join('\n');
  if (/(?:^|[^a-z])(?:rs|pkr)\.?\s*\d|₨|\b(?:ntn|strn|fbr|pakistan|karachi|lahore|islamabad)\b/i.test(all)) return 'no';
  if (lines.some((l) => HAS_SIGN.test(l)) || lines.filter((l) => DECIMAL_COMMA.test(l)).length >= 2) return 'yes';
  return 'unsure';
}

function readAmount(token: string): number | null {
  const m = token.match(AMOUNT);
  if (!m) return null;
  const digits = m[3];
  const n = Number(`${digits.slice(0, -3).replace(/[.,]/g, '') || '0'}.${digits.slice(-2)}`);
  return m[1] || m[2] || m[4] ? -n : n;
}

const toNumber = (s: string) => Number(s.replace(',', '.'));
const words = (s: string) => /\p{L}{2}/u.test(s);
const near = (a: number, b: number, tol = 0.02) => Math.abs(a - b) <= tol + 1e-9;

interface Row {
  /** The line up to its trailing amounts. */
  name: string;
  amounts: number[];
}

/** A line as a name and the amounts that end it (tax flags after the price dropped). */
function readRow(text: string): Row {
  const t = text.split(' ').filter((p) => p && !SIGN_ONLY.test(p));
  // A sign with its minus apart: "- £1.00", "-£ 1.00"
  const minus = /(?:^|\s)-\s?[$£€]?\s?\d*[.,]\d{2}\S*(?:\s\S{1,2})?$/.test(text);
  let end = t.length;
  for (let k = 0; k < 2 && end > 1 && readAmount(t[end - 1]) == null && FLAG.test(t[end - 1]) && !UNIT_ONLY.test(t[end - 1]); k++) end--;
  if (!end || readAmount(t[end - 1]) == null) return { name: text, amounts: [] };
  let start = end;
  while (start > 0 && readAmount(t[start - 1]) != null) start--;
  const amounts = t.slice(start, end).map((p) => readAmount(p) as number);
  if (minus) amounts[amounts.length - 1] = -Math.abs(amounts[amounts.length - 1]);
  if (t[start - 1] === '-') start--;
  return { name: t.slice(0, start).join(' '), amounts };
}

/** Barcodes, item numbers and the flags beside them out of a name. */
function splitCode(raw: string): { name: string; code: string | null } {
  let code: string | null = null;
  let s = raw.replace(/^[^\p{L}\d]+/u, '');
  const lead = s.match(/^(?:[a-z]\s+)?(\d{4,14})\s+(?=\S*\p{L})/iu);
  if (lead) {
    code = lead[1];
    s = s.slice(lead[0].length);
  }
  const bar = s.match(/\s(\d{8,14})(?:\s*[a-z]{1,2})?(?=\s|$)/i);
  if (bar) {
    code = code ?? bar[1];
    s = s.replace(bar[0], '');
  }
  // Flags left between a coded name and its price: "284020123 GG MILK FN $3.79"
  if (code) s = s.replace(/\s(?:FN|NF|[FNTX])$/, '');
  return { name: s.replace(/[\s\-|:.]+$/g, '').trim(), code };
}

interface Detail {
  qty: number;
  /** "lb" / "kg" when it was weighed: the price is for one of these. */
  weight: 'lb' | 'kg' | null;
  rate: number;
  rest: string;
  text: string;
  confidence: number | null;
}

function readDetail(text: string, confidence: number | null): Detail | null {
  const m = text.match(DETAIL);
  if (!m) return null;
  const unit = (m[2] ?? '').toLowerCase();
  const weight = unit.startsWith('lb') ? 'lb' : unit.startsWith('kg') ? 'kg' : null;
  // Without "@" or "x" only a weight and a rate says so ("0,456 kg 1,99 €/kg").
  if (!m[3] && !(weight && m[6])) return null;
  const qty = toNumber(m[1]);
  const rate = toNumber(m[5].replace(/^[.,]/, '0.')) / (m[4] ? Number(m[4]) : 1);
  if (!(qty > 0) || !(rate > 0) || (!weight && !Number.isInteger(qty))) return null;
  return { qty, weight, rate, rest: text.slice(m[0].length).trim(), text, confidence };
}

const minConf = (a: number | null, b: number | null) => (a == null ? b : b == null ? a : Math.min(a, b));

/** Read a US, UK or European receipt. `lines` are already cleaned (`toLines`). */
export function parseWestern(lines: TextLine[], now: Date): ParsedReceipt {
  const items: ReceiptItem[] = [];
  const summary: SummaryLine[] = [];
  const header: string[] = [];
  const texts = lines.map((l) => l.text);
  // "2 Milk 3.00" is a quantity only where the receipt has a quantity column.
  const rows = texts.map(readRow).filter((r) => r.amounts.length && words(r.name) && !kindOf(r.name));
  const qtyColumn = rows.length >= 2 && rows.filter((r) => /^\d{1,2}\s+\D/.test(r.name)).length >= rows.length * 0.6;

  let section: string | null = null;
  let done = false;
  let pending: { text: string; confidence: number | null } | null = null;
  let detail: Detail | null = null;
  // The item above a weight or quantity that fits neither it nor the next one: a number was
  // misread, so its price may be for the whole weight. Checked, not trusted.
  let doubt: ReceiptItem | null = null;

  const applyDetail = (item: ReceiptItem, d: Detail): boolean => {
    if (item.quantity !== 1 || !near(d.qty * d.rate, item.lineTotal)) return false;
    item.unitPrice = money(d.rate);
    // Weighed: the price is for one lb or kg, and the name says so.
    if (d.weight) item.name = parseSize(item.name) ? item.name : `${item.name} 1 ${d.weight}`;
    else {
      item.quantity = d.qty;
      // "2 TOASTIE 2.80" + "2 @ 1.40": the 2 in front is the same quantity
      if (item.name.startsWith(`${d.qty} `)) item.name = item.name.slice(String(d.qty).length + 1);
    }
    item.consistent = true;
    item.lines.push(d.text);
    item.confidence = minConf(item.confidence, d.confidence);
    return true;
  };

  const add = (rawName: string, amounts: number[], line: string, confidence: number | null) => {
    const total = amounts[amounts.length - 1];
    let raw = rawName;
    let qty: number | null = null;
    let consistent = true;
    let rate = amounts.length > 1 ? amounts[amounts.length - 2] : null;
    // "COLA 1,29 x 2 2,58" / "COLA 2 x 1,29 2,58": the row reader may have taken the price
    const inline = `${raw}${rate != null && /[x×@*]$/i.test(raw) ? ` ${rate.toFixed(2)}` : ''}`.match(INLINE);
    if (inline) {
      qty = Number(inline[1] ?? inline[4]);
      rate = readAmount(inline[2] ?? inline[3]);
      raw = raw.slice(0, inline.index).trim();
    }
    const { name: named, code } = splitCode(raw);
    let name = named;
    if (qty == null) {
      const x = name.match(/^(\d{1,2})\s*[x×]\s+/i);
      const plain = name.match(/^(\d{1,2})\s+(?=\p{L})/u);
      if (x) {
        qty = Number(x[1]);
        name = name.slice(x[0].length);
      } else if (plain && !/^7\s*-?up\b/i.test(name)) {
        const n = Number(plain[1]);
        if (qtyColumn || (rate != null && near(n * rate, total))) {
          qty = n;
          name = name.slice(plain[0].length);
        } else if (!parseSize(name)) consistent = false; // "2 MILK 3.00": two, or part of the name
      }
    }
    if (qty == null && rate != null && rate > 0) {
      const n = Math.round(total / rate);
      if (n >= 1 && n <= 50 && near(n * rate, total)) {
        qty = n;
        const tail = name.match(/\s(\d{1,2})$/);
        if (tail && Number(tail[1]) === n) name = name.slice(0, tail.index);
      } else consistent = false;
    } else if (qty != null && rate != null && !near(qty * rate, total)) consistent = false;
    if (!words(name) || !(total > 0)) return;
    const q = qty && qty > 0 ? qty : 1;
    const item: ReceiptItem = {
      id: `r${items.length}`,
      name: name.trim(),
      lines: [line],
      quantity: q,
      unitPrice: money(total / q),
      lineTotal: money(total),
      discountPct: null,
      truncated: false,
      section,
      code,
      confidence,
      consistent,
    };
    if (detail && !applyDetail(item, detail)) {
      item.consistent = false;
      if (doubt) doubt.consistent = false;
    }
    detail = null;
    doubt = null;
    pending = null;
    items.push(item);
  };

  for (let i = 0; i < lines.length; i++) {
    const text = texts[i];
    const confidence = lines[i].confidence ?? null;
    const bare = text.replace(/^[^\p{L}\d$£€(.-]+/u, '');
    const row = readRow(bare);

    if (COUNT.test(bare)) continue;
    const kind = kindOf(bare);
    if (kind) {
      let amount = row.amounts[row.amounts.length - 1];
      // The amount alone on the next line
      if (amount == null && i + 1 < lines.length) {
        const below = readRow(texts[i + 1]);
        if (below.amounts.length && !words(below.name)) {
          amount = below.amounts[below.amounts.length - 1];
          i++;
        }
      }
      if (amount != null) summary.push({ kind, label: row.name.replace(/[\s:.-]+$/, '') || bare, amount: Math.abs(amount) });
      if ((kind === 'subtotal' || kind === 'total') && items.length && amount != null) done = true;
      continue;
    }
    if (done) continue;
    if (SECTION.test(bare)) {
      section = bare.replace(/\s*:$/, '').toLowerCase();
      pending = null;
      continue;
    }

    const d = readDetail(bare, confidence);
    if (d) {
      const rest = d.rest ? readRow(d.rest) : null;
      if (rest?.amounts.length && words(rest.name)) {
        // "1.24 lb @ 1 lb /0.59 BANANAS .73"
        detail = d;
        add(rest.name, rest.amounts, text, confidence);
      } else if (rest?.amounts.length && pending) {
        const name: string = (pending as { text: string }).text;
        detail = d;
        add(name, rest.amounts, name, confidence);
      } else {
        const last = items[items.length - 1];
        if (!last || !applyDetail(last, d)) {
          detail = d; // for the item below
          doubt = last ?? null;
        }
      }
      continue;
    }

    if (row.amounts.length) {
      const total = row.amounts[row.amounts.length - 1];
      if (META.test(bare) || DATE_OR_TIME.test(bare)) {
        if (!items.length) header.push(text);
        continue;
      }
      if (total < 0) {
        // Money off the item above or the whole shop
        if (items.length) summary.push({ kind: 'discount', label: row.name || 'Discount', amount: Math.abs(total) });
        continue;
      }
      const held: { text: string } | null = pending;
      if (!words(row.name)) {
        if (held) add((held as { text: string }).text, row.amounts, (held as { text: string }).text, confidence);
        continue;
      }
      // A size alone in front of the price ends the name above: "WHOLE MILK" + "1 GAL 3.48"
      const sizeOnly = /^\d+(?:[.,]\d+)?\s*(?:gal|oz|fl\s*oz|lbs?|kg|g|ml|cl|l|ct|pk|pack|st)$/i.test(row.name);
      add(sizeOnly && held ? `${(held as { text: string }).text} ${row.name}` : row.name, row.amounts, text, confidence);
      continue;
    }

    if (!items.length) header.push(text);
    if (words(bare) && !META.test(bare) && !DATE_OR_TIME.test(bare)) pending = { text: bare, confidence };
  }

  if (doubt) (doubt as ReceiptItem).consistent = false;

  const itemsSum = money(items.reduce((a, it) => a + it.lineTotal, 0));
  return { items, summary, header, itemsSum, ...checkTotal(itemsSum, summary), date: purchaseDate(texts, now), lineCount: lines.length };
}

function kindOf(line: string): SummaryKind | null {
  // "3 BALANCE DUE": how many items, then the total
  const text = line.replace(/^\d{1,3}\s+(?=(?:balance|total|sub\s*-?total)\b)/i, '');
  for (const [k, re] of SUMMARY) if (re.test(text)) return k;
  return null;
}

/** Do the items match a printed subtotal or total, to the cent (with or without tax, fees and discounts)? */
function checkTotal(itemsSum: number, summary: SummaryLine[]): { addsUp: boolean | null; checkedAgainst: number | null } {
  const of = (...kinds: SummaryKind[]) => summary.filter((s) => kinds.includes(s.kind)).map((s) => s.amount);
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  const targets = of('subtotal', 'total');
  if (!targets.length) return { addsUp: null, checkedAgainst: null };
  const fees = sum(of('fee'));
  const tax = sum(of('tax'));
  const off = sum(of('discount'));
  if (itemsSum > 0) {
    for (const t of targets) {
      for (const f of [0, fees]) for (const x of [0, tax]) for (const o of [0, off]) if (near(itemsSum + f + x - o, t)) return { addsUp: true, checkedAgainst: t };
    }
  }
  return { addsUp: false, checkedAgainst: targets[0] };
}

/** A day/month guess turned round on a US receipt; still flagged, so the review asks. */
function purchaseDate(lines: string[], now: Date): ReceiptDate | null {
  const d = findDate(lines, now);
  if (!d?.ambiguous || !d.alternative || !lines.some((l) => US_ADDRESS.test(l))) return d;
  const [y, m, day] = d.alternative.split('-').map(Number);
  const ageDays = Math.round((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(y, m - 1, day)) / 86_400_000);
  return { ...d, date: d.alternative, alternative: d.date, ageDays };
}
