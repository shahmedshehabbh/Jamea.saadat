// يضيف دروس التفسير الجديدة من حساب SoundCloud إلى data/lessons.js.
// التشغيل: node tafsir/tools/sync-soundcloud.mjs [--dry-run]
// صفحة المقاطع فيها آخر 10 تسجيلات كاملة، وخلاصة RSS أطول لكنها تُسقط بعض الدروس، لذلك يُقرأ المصدران.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const PROFILE = 'https://soundcloud.com/shahmedshehab';
const FEED = 'https://feeds.soundcloud.com/users/soundcloud:users:92792926/sounds.rss';
const SERIES = 'المحاضرات القصيرة';
const RECENT_DAYS = 14;
const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const path = p => fileURLToPath(new URL(p, import.meta.url));

export const normalize = s => s.replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
  .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/\s+/g, ' ').trim();
const decode = s => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(d))
  .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

export const loadSurahs = () => JSON.parse(readFileSync(path('../data/surahs.js'), 'utf8').replace(/^[\s\S]*?=\s*/, '').replace(/,?\s*\];\s*$/, ']'));

// يعيد null إن لم يطابق العنوان الصيغة المعتمدة، حتى لا يُضاف درس ببيانات خاطئة
export function parseTitle(title, surahs) {
  const months = MONTHS.map(normalize);
  const m = normalize(title).match(new RegExp(`^المحاضرات القصيره \\((\\d+)\\) في تفسير سوره\\s*["<«“”]\\s*(.+?)\\s*[">»“”]\\s*(?:بتاريخ )?(\\d{1,2}) (${months.join('|')}) (\\d{4})\\s*م?\\.?$`));
  if (!m) return null;
  const surah = surahs.find(s => [s.name, s.alt].filter(Boolean).some(n => normalize(n) === m[2]));
  const [no, day, month, year] = [Number(m[1]), Number(m[3]), months.indexOf(m[4]) + 1, Number(m[5])];
  const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const date = new Date(`${iso}T00:00:00Z`);
  if (!surah || !no || Number.isNaN(date.getTime()) || date.getUTCDate() !== day) return null;
  return { surahs: [surah.n], title: `تفسير سورة ${surah.name} - الدرس (${no})`, no, series: SERIES, iso, date: `${day} ${MONTHS[month - 1]} ${year}م` };
}

async function get(url, options = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      const r = await fetch(url, { ...options, headers: { 'User-Agent': 'Mozilla/5.0', ...options.headers }, signal: AbortSignal.timeout(20000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.text();
    } catch (error) {
      if (attempt === 3) throw new Error(`${url}: ${error.message}`);
      await new Promise(done => setTimeout(done, attempt * 2000));
    }
  }
}

export function readTracksPage(html) {
  return [...html.matchAll(/<article[\s\S]*?<\/article>/g)].map(([a]) => {
    const link = a.match(/<a itemprop="url" href="(\/shahmedshehab\/[\w-]+)">([^<]*)<\/a>/);
    return link && { url: `https://soundcloud.com${link[1]}`, title: decode(link[2]), published: a.match(/<time[^>]*>([^<]+)<\/time>/)?.[1] };
  }).filter(Boolean);
}
export function readFeed(xml) {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, i]) => {
    const field = name => decode(i.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1] || '');
    const [h, m, s] = field('itunes:duration').split(':').map(Number);
    return { id: Number(i.match(/tracks\/(\d+)</)?.[1]), url: field('link'), title: field('title'), published: field('pubDate'), min: Math.round((h * 3600 + m * 60 + s) / 60) || undefined };
  });
}
async function fetchTrack(url) {
  const html = await get(url);
  const id = Number(html.match(/soundcloud:\/\/sounds:(\d+)/)?.[1]);
  const [, h = 0, m = 0, s = 0] = html.match(/itemprop="duration" content="PT(\d+)H(\d+)M(\d+)S"/) || [];
  if (!id) throw new Error(`${url}: لم يُعثر على رقم المقطع`);
  return { id, min: Math.round((h * 3600 + m * 60 + Number(s)) / 60) || undefined };
}
// درس أضافه المشرف بنفسه من لوحة الموقع لا يُضاف مرة ثانية
async function databaseLessons() {
  const config = readFileSync(path('../../config.js'), 'utf8');
  const url = config.match(/https:\/\/[a-z0-9]+\.supabase\.co/)?.[0];
  const key = config.match(/sb_publishable_[\w-]+|eyJ[\w.-]+/)?.[0];
  if (!url || !key) return [];
  const rows = JSON.parse(await get(`${url}/rest/v1/tafsir_lessons?select=id,surahs,lesson_no,series`, { headers: { apikey: key } }));
  return rows.map(r => ({ id: Number(r.id), surahs: r.surahs, no: r.lesson_no, series: r.series }));
}

export const readLessons = text => text.split(/\r?\n/).filter(l => l.startsWith('{')).map(l => JSON.parse(l.replace(/,$/, '')));
export function insertLesson(text, lesson) {
  const nl = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(nl);
  const isLesson = l => l.startsWith('{');
  // بعد آخر درس من السورة نفسها، وإلا ففي آخر القائمة
  let at = lines.findLastIndex(l => isLesson(l) && JSON.parse(l.replace(/,$/, '')).surahs[0] === lesson.surahs[0]);
  if (at < 0) at = lines.findLastIndex(isLesson);
  if (at < 0) throw new Error('صيغة lessons.js غير متوقعة');
  const last = !lines[at].endsWith(',');
  if (last) lines[at] += ',';
  lines.splice(at + 1, 0, JSON.stringify(lesson) + (last ? '' : ','));
  return lines.join(nl);
}

const warn = message => console.log(process.env.GITHUB_ACTIONS ? `::warning::${message.replace(/[\r\n]+/g, ' ')}` : `تنبيه: ${message}`);

async function main() {
  const file = path('../data/lessons.js');
  const surahs = loadSurahs();
  let text = readFileSync(file, 'utf8');
  const known = readLessons(text);
  if (!known.length) throw new Error('lessons.js فارغ أو صيغته غير متوقعة');

  const [page, feed, db] = await Promise.allSettled([get(`${PROFILE}/tracks`).then(readTracksPage), get(FEED).then(readFeed), databaseLessons()]);
  const tracks = new Map();
  for (const [name, result] of [['صفحة المقاطع', page], ['خلاصة RSS', feed]]) {
    if (result.status === 'rejected' || !result.value.length) { warn(`تعذرت قراءة ${name}: ${result.reason?.message || 'لا نتائج'}`); continue; }
    for (const t of result.value) tracks.set(t.url, { ...tracks.get(t.url), ...t });
  }
  if (!tracks.size) throw new Error('تعذرت قراءة SoundCloud من المصدرين');
  if (db.status === 'fulfilled') known.push(...db.value); else warn(`تعذرت قراءة قاعدة البيانات: ${db.reason.message}`);

  const same = (l, x) => l.no === x.no && l.series === x.series && l.surahs.length === 1 && l.surahs[0] === x.surahs[0];
  const added = [];
  for (const t of [...tracks.values()].sort((a, b) => new Date(a.published) - new Date(b.published))) {
    if (known.some(l => l.id === t.id)) continue;
    const recent = Date.now() - new Date(t.published) < RECENT_DAYS * 864e5;
    const lesson = parseTitle(t.title, surahs);
    if (!lesson) {
      if (recent && /تفسير/.test(t.title)) warn(`عنوان لا يطابق الصيغة المعتمدة، فلم يُضف: ${t.title}`);
      continue;
    }
    const match = known.find(l => same(l, lesson));
    if (match) {
      if (recent && match.iso && match.iso !== lesson.iso) warn(`رقم الدرس مكرر بتاريخ مختلف، فلم يُضف: ${t.title}`);
      continue;
    }
    const { id, min } = t.id ? t : await fetchTrack(t.url);
    if (known.some(l => l.id === id)) continue;
    const entry = { id, ...lesson, audio: t.url, min };
    text = insertLesson(text, entry);
    known.push(entry);
    added.push(entry);
  }
  if (readLessons(text).length !== readLessons(readFileSync(file, 'utf8')).length + added.length) throw new Error('عدد الدروس بعد الإضافة غير صحيح');
  added.forEach(l => console.log(`أُضيف: ${l.title}، ${l.date}`));
  if (!added.length) console.log('لا دروس جديدة.');
  else if (!process.argv.includes('--dry-run')) writeFileSync(file, text);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
