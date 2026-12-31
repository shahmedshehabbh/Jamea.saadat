/* موقع دروس تفسير القرآن الكريم */
const TABLE = 'tafsir_lessons';
const THEME_KEY = 'tafsir_theme';
const FONT_KEY = 'tafsir_font';
const DEFAULT_SERIES = 'المحاضرات القصيرة';
const SCROLL_KEY = 'tafsir_scroll';
const PAGE_SIZE = 30;
const $ = id => document.getElementById(id);
const esc = value => escapeHtmlAttribute(value ?? '');
const toAr = value => String(value).replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[d]);
const surahByNo = new Map(SURAHS.map(s => [s.n, s]));

let lessons = [];
let bySurah = new Map();
let supabaseClient = null;
let supabaseSession = null;
let databaseReady = false;
let editing = null;
let currentLesson = null;
let shown = PAGE_SIZE;
let surahFilter = 'all';
let currentView = '';
let entry = '';
let positions = {};

/* ── البيانات ── */
function prepare(list) {
  const searchable = l => normalize([l.title, l.series, l.date, ...l.surahs.map(n => `سورة ${surahByNo.get(n)?.name} ${surahByNo.get(n)?.alt || ''}`), l.summary, ...l.points].join(' '));
  lessons = list.filter(l => !l.hidden).map(l => {
    const lesson = { series: DEFAULT_SERIES, summary: '', date: '', iso: '', ayahs: '', ...l, points: l.points || [] };
    return { ...lesson, search: searchable(lesson) };
  });
  lessons.sort((a, b) => (a.no || 999) - (b.no || 999) || a.iso.localeCompare(b.iso));
  bySurah = new Map();
  lessons.forEach(l => (l.surahs.length ? l.surahs : [0]).forEach(n => {
    if (!bySurah.has(n)) bySurah.set(n, []);
    bySurah.get(n).push(l);
  }));
}

const fromRow = r => ({
  id: Number(r.id), surahs: r.surahs || [], title: r.title, no: r.lesson_no, ayahs: r.ayahs, series: r.series || DEFAULT_SERIES,
  iso: r.iso_date, date: r.date, min: r.minutes, audio: r.audio_url, summary: r.summary, points: Array.isArray(r.points) ? r.points : [], hidden: r.hidden
});
const toRow = l => ({
  id: l.id, surahs: l.surahs, title: l.title, lesson_no: l.no || null, ayahs: l.ayahs || '', series: l.series, iso_date: l.iso || '',
  date: l.date || '', minutes: l.min || null, audio_url: l.audio, summary: l.summary || '', points: l.points || [], hidden: Boolean(l.hidden), updated_at: new Date().toISOString()
});

async function loadDatabase() {
  const config = window.SUPABASE_CONFIG;
  if (!config?.url || !window.supabase?.createClient) return;
  supabaseClient = window.supabase.createClient(config.url, config.anonKey);
  supabaseClient.auth.onAuthStateChange((_event, session) => setSession(session));
  const { data: auth } = await supabaseClient.auth.getSession();
  setSession(auth.session);
  await refreshFromDatabase();
}

async function refreshFromDatabase() {
  // Supabase يعيد 1000 صف كحد أقصى لكل طلب
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabaseClient.from(TABLE).select('*').order('id').range(from, from + 999);
    if (error) {
      // الجدول لم يُنشأ بعد: يبقى الموقع على الدروس المرفقة، ويُنبَّه المشرف عند الحفظ
      if (error.code === 'PGRST205' || error.code === '42P01') return;
      throw error;
    }
    rows.push(...data);
    if (data.length < 1000) break;
  }
  databaseReady = true;
  const merged = new Map(TAFSIR_LESSONS.map(l => [l.id, l]));
  rows.forEach(r => merged.set(Number(r.id), fromRow(r)));
  prepare([...merged.values()]);
}

async function saveLesson(lesson) {
  if (!isAdminAuthenticated()) throw new Error('سجّل الدخول بحساب المشرف أولاً.');
  if (!databaseReady) throw new Error('جدول الدروس غير منشأ. شغّل الملف supabase/setup.sql في Supabase ثم أعد تحميل الصفحة.');
  const { error } = await supabaseClient.from(TABLE).upsert(toRow(lesson));
  if (error) throw error;
  await refreshFromDatabase();
}

/* ── أدوات العرض ── */
function normalize(text) {
  return String(text || '').normalize('NFKC').replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).toLowerCase().replace(/\s+/g, ' ').trim();
}
function countLabel(n) {
  if (n === 1) return 'درس واحد';
  if (n === 2) return 'درسان';
  return `${toAr(n)} ${n % 100 >= 3 && n % 100 <= 10 ? 'دروس' : 'درسًا'}`;
}
const ayahLabel = n => `${toAr(n)} ${n % 100 >= 3 && n % 100 <= 10 ? 'آيات' : 'آية'}`;
const hasText = l => Boolean(l.summary || l.points.length);
const surahNames = l => l.surahs.map(n => surahByNo.get(n)?.name).join(' و');
const meta = l => [l.ayahs && `الآيات ${l.ayahs}`, l.date, l.min && `${l.min} دقيقة`].filter(Boolean).map(toAr).join('، ');

function lessonRow(l) {
  return `<li><a class="lesson-row" href="#lesson/${l.id}">
    <span class="play"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4v16l13-8z"/></svg></span>
    <span><b>${esc(toAr(l.title))}</b><small>${esc(meta(l))}</small></span>
    ${hasText(l) ? '<span class="has-summary">ملخص ونقاط</span>' : ''}</a></li>`;
}
function surahCard(s) {
  const n = (bySurah.get(s.n) || []).length;
  const inner = `<span class="surah-no">${toAr(s.n)}</span><span><b>${s.name}</b><small>${s.alt ? `(${s.alt}) ` : ''}${s.type}، ${ayahLabel(s.ayahs)}</small></span>`;
  return n
    ? `<a class="surah" href="#surah/${s.n}">${inner}<span class="count">${countLabel(n)}</span></a>`
    : `<div class="surah empty">${inner}<span class="count">لا دروس بعد</span></div>`;
}
function audioPlayer(url) {
  const safe = getSafeMarkdownUrl(url);
  if (!safe) return '<p class="no-summary">لا يوجد تسجيل صوتي لهذا الدرس.</p>';
  const host = new URL(safe).hostname;
  if (host !== 'soundcloud.com' && !host.endsWith('.soundcloud.com')) return `<audio controls preload="none" src="${esc(safe)}"></audio>`;
  const player = `https://w.soundcloud.com/player/?url=${encodeURIComponent(safe)}&color=%230c4a3c&auto_play=false&hide_related=true&show_comments=false&show_reposts=false&show_teaser=false`;
  const link = host.startsWith('api.') ? '' : `<a href="${esc(safe)}" target="_blank" rel="noopener noreferrer">فتح التسجيل في SoundCloud</a>`;
  return `<iframe title="التسجيل الصوتي للدرس" allow="autoplay; encrypted-media" src="${esc(player)}"></iframe>${link}`;
}

/* ── الصفحات ── */
function renderHome() {
  $('statLessons').textContent = toAr(lessons.length);
  $('statSurahs').textContent = toAr([...bySurah.keys()].filter(Boolean).length);
  $('statSummaries').textContent = toAr(lessons.filter(hasText).length);
  $('latestList').innerHTML = [...lessons].sort((a, b) => b.iso.localeCompare(a.iso)).slice(0, 5).map(lessonRow).join('');
  $('homeSurahs').innerHTML = SURAHS.filter(s => bySurah.has(s.n)).slice(0, 12).map(surahCard).join('');
}

function renderIndex() {
  const q = normalize($('surahFilter').value).replace(/^سوره /, '');
  const list = SURAHS.filter(s =>
    (surahFilter === 'all' || (surahFilter === 'ready' ? bySurah.has(s.n) : s.type === surahFilter)) &&
    (!q || normalize(`${s.name} ${s.alt || ''}`).includes(q) || String(s.n) === q));
  $('indexCount').textContent = `${toAr(list.length)} من ${toAr(114)} سورة`;
  $('surahGrid').innerHTML = list.map(surahCard).join('') || '<p class="no-summary">لا توجد سورة بهذا الاسم أو الرقم.</p>';
  const general = (bySurah.get(0) || []).length;
  $('generalLink').hidden = !general;
  $('generalLink').textContent = `دروس عامة في التفسير غير مرتبطة بسورة محددة: ${countLabel(general)} ←`;
}

function renderSurah(n) {
  const s = surahByNo.get(n);
  const list = bySurah.get(n) || [];
  const heading = s ? `سورة ${s.name}` : 'دروس عامة في التفسير';
  $('surahHead').innerHTML = `<h1>${heading}</h1><p>${s ? `${s.type}، ${ayahLabel(s.ayahs)}، ` : ''}${countLabel(list.length)}</p>`;
  const groups = Map.groupBy ? Map.groupBy(list, l => l.series) : list.reduce((m, l) => m.set(l.series, [...(m.get(l.series) || []), l]), new Map());
  const ordered = [...groups].sort(([a], [b]) => (b === DEFAULT_SERIES) - (a === DEFAULT_SERIES));
  $('surahLessons').innerHTML = list.length
    ? ordered.map(([name, items]) => `<section><h2 class="series-title">${esc(toAr(name))}</h2><ol class="lesson-list">${items.map(lessonRow).join('')}</ol></section>`).join('')
    : '<p class="no-summary">لا توجد دروس لهذه السورة بعد.</p>';
  const ready = SURAHS.filter(x => bySurah.has(x.n));
  const prev = s && ready.findLast(x => x.n < n);
  const next = s && ready.find(x => x.n > n);
  $('surahPager').innerHTML = (prev ? `<a href="#surah/${prev.n}">→ سورة ${prev.name}</a>` : '') + (next ? `<a href="#surah/${next.n}">سورة ${next.name} ←</a>` : '<span></span>');
  document.title = `${heading} | دروس التفسير`;
}

function renderSearch() {
  const words = normalize($('searchInput').value).split(' ').filter(Boolean);
  const only = $('onlySummaries').checked;
  const found = lessons.filter(l => (!only || hasText(l)) && words.every(w => l.search.includes(w)))
    .sort((a, b) => b.iso.localeCompare(a.iso));
  $('searchCount').textContent = found.length ? countLabel(found.length) : '';
  $('searchList').innerHTML = found.slice(0, shown).map(lessonRow).join('') || '<li class="no-summary">لا توجد دروس مطابقة. جرّب كلمة أخرى أو اسم السورة.</li>';
  $('moreBtn').hidden = found.length <= shown;
}

function renderLesson(id) {
  const l = lessons.find(x => x.id === id);
  if (!l) { location.replace('#index'); return false; }
  // لا يُعاد بناء المشغّل إن كان الدرس نفسه معروضًا، حتى لا ينقطع الصوت
  if (currentLesson?.id !== l.id || currentLesson.audio !== l.audio) $('lessonAudio').innerHTML = audioPlayer(l.audio);
  currentLesson = l;
  const home = l.surahs[0] || 0;
  $('lessonBack').href = `#surah/${home}`;
  $('lessonBack').textContent = home ? `→ دروس سورة ${surahByNo.get(home).name}` : '→ دروس عامة في التفسير';
  $('lessonTitle').textContent = toAr(l.title);
  $('lessonMeta').textContent = ['سماحة الشيخ أحمد الشهابي', l.surahs.length > 1 && `سور: ${surahNames(l)}`, meta(l)].filter(Boolean).join('، ');
  $('lessonBody').innerHTML = lessonHtml(l) || '<p class="no-summary">لم يُضف ملخص هذا الدرس بعد. يمكنك الاستماع إلى التسجيل أعلاه.</p>';
  $('printBtn').hidden = !hasText(l);
  const siblings = (bySurah.get(home) || []).filter(x => x.series === l.series);
  const i = siblings.indexOf(l);
  const link = (x, before, after) => x ? `<a href="#lesson/${x.id}">${before}${x.no ? `الدرس ${toAr(x.no)}` : esc(x.title)}${after}</a>` : '<span></span>';
  $('lessonPager').innerHTML = link(siblings[i - 1], '→ ', '') + link(siblings[i + 1], '', ' ←');
  document.title = `${l.title} | دروس التفسير`;
  return true;
}
// الآيات بين القوسين المزهّرين تُعرض بخط المصحف
const markVerses = html => html
  .replace(/﴿[^﴾<]*﴾/g, verse => `<span class="verse">${verse.replace(/ (?=[\u06D6-\u06DC])/g, '\u00A0')}</span>`)
  .replace(/<\/span> (\([^()<]{3,30}: ?[\d٠-٩ ،-]+\))/g, '</span> <span class="verse-ref">$1</span>');
function lessonHtml(l) {
  return markVerses((l.points.length ? `<h2>أهم النقاط</h2><ul class="points-list">${l.points.map(p => `<li>${esc(p)}</li>`).join('')}</ul>` : '')
    + (l.summary ? `<h2>ملخص الدرس</h2>${parseMarkdown(l.summary)}` : ''));
}

/* ── موضع التمرير: الرجوع يعيد الزائر إلى مكانه في القائمة ── */
function savePosition() {
  if (!entry) return;
  positions[entry] = { y: window.scrollY, shown };
  try { sessionStorage.setItem(SCROLL_KEY, JSON.stringify(positions)); } catch { /* يبقى الموضع في الذاكرة */ }
}
function enterHistory() {
  entry = history.state?.entry || '';
  if (entry) return positions[entry];
  entry = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  history.replaceState({ entry }, '');
}
function markNav(view) {
  const target = `#${view === 'surah' || view === 'lesson' ? 'index' : view}`;
  document.querySelectorAll('.links a, .mobile-nav a').forEach(a => {
    const active = a.getAttribute('href') === target;
    a.classList.toggle('active', active);
    if (active) a.setAttribute('aria-current', view === target.slice(1) ? 'page' : 'true'); else a.removeAttribute('aria-current');
  });
}

function route(event) {
  if (event) savePosition();
  const saved = !event || event.type === 'hashchange' ? enterHistory() : null;
  const [path, query = ''] = location.hash.slice(1).split('?');
  const [name, arg] = path.split('/');
  let view = ['home', 'index', 'surah', 'search', 'lesson'].includes(name) ? name : 'home';
  if (view === 'surah' && !surahByNo.has(Number(arg)) && arg !== '0') view = 'index';
  document.title = 'دروس تفسير القرآن الكريم | سماحة الشيخ أحمد الشهابي';
  if (view !== 'lesson') { currentLesson = null; $('lessonAudio').innerHTML = ''; }
  if (view === 'index') document.title = 'فهرس السور | دروس التفسير';
  if (view === 'search') document.title = 'الدروس | دروس التفسير';
  if (view === 'home') renderHome();
  if (view === 'index') renderIndex();
  if (view === 'surah') renderSurah(Number(arg));
  if (view === 'search') {
    if (event) { $('searchInput').value = new URLSearchParams(query).get('q') || ''; shown = saved?.shown || PAGE_SIZE; }
    renderSearch();
  }
  if (view === 'lesson' && !renderLesson(Number(arg))) return;
  document.querySelectorAll('.view').forEach(v => { v.hidden = v.id !== `view-${view}`; });
  $('loading').hidden = true;
  markNav(view);
  closeMenu();
  if (event) {
    window.scrollTo({ top: saved?.y || 0, behavior: 'instant' });
    // قارئ الشاشة ولوحة المفاتيح يبدآن من عنوان الصفحة الجديدة
    if (!saved && (currentView !== view || view === 'surah' || view === 'lesson')) {
      const heading = document.querySelector(`#view-${view} h1`);
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
  }
  currentView = view;
}

/* ── تفضيلات القراءة والطباعة ── */
function store(key, value) { try { localStorage.setItem(key, value); } catch { /* التخزين معطّل: يبقى التفضيل لهذه الزيارة */ } }
function read(key) { try { return localStorage.getItem(key); } catch { return null; } }
function applyPreferences(dark, large) {
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.body.classList.toggle('large-text', large);
  $('themeToggle').textContent = dark ? 'الوضع الفاتح' : 'الوضع الداكن';
  $('themeToggle').setAttribute('aria-pressed', dark);
  $('fontSizeToggle').textContent = large ? 'تصغير الخط' : 'تكبير الخط';
  $('fontSizeToggle').setAttribute('aria-pressed', large);
}
function printLesson(l) {
  const w = window.open('', '_blank');
  if (!w) { showToast('اسمح بالنوافذ المنبثقة ثم حاول مرة أخرى.', 5000); return; }
  w.document.write(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${esc(l.title)}</title><style>
    body{max-width:820px;margin:32px auto;padding:0 28px;font:18px/2 "Noto Naskh Arabic",Arial,sans-serif;color:#222}h1,h2,h3{color:#0c4a3c;line-height:1.6;break-after:avoid}
    li,blockquote,tr{break-inside:avoid}table{width:100%;border-collapse:collapse}th,td{border:1px solid #ccc;padding:8px}@page{size:A4;margin:16mm}@media print{body{margin:0;padding:0}}
    </style></head><body><h1>${esc(l.title)}</h1><p>سماحة الشيخ أحمد الشهابي، ${esc(meta(l))}</p>${lessonHtml(l)}</body></html>`);
  w.document.close();
  w.focus();
  w.print();
}
let toastTimer;
function showToast(message, duration = 3500) {
  $('toast').textContent = message;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), duration);
}
function toggleMenu(open) {
  $('mobileNav').classList.toggle('open', open);
  $('menuBtn').setAttribute('aria-expanded', open);
  document.querySelectorAll('.nav, main, .footer').forEach(el => { el.inert = open; });
  document.body.classList.toggle('menu-open', open);
}
function openMenu() { toggleMenu(true); $('closeMenuBtn').focus(); }
function closeMenu() {
  if (!$('mobileNav').classList.contains('open')) return;
  toggleMenu(false);
  $('menuBtn').focus({ preventScroll: true });
}

/* ── المشرف ── */
function isAdminAuthenticated() { return supabaseSession?.user?.app_metadata?.role === 'admin'; }
function setSession(session) {
  supabaseSession = session?.user?.app_metadata?.role === 'admin' ? session : null;
  document.body.classList.toggle('is-admin', isAdminAuthenticated());
  document.querySelectorAll('[data-admin-login]').forEach(b => { b.textContent = isAdminAuthenticated() ? 'خروج المشرف' : 'دخول المشرف'; });
}
async function toggleLogin() {
  if (!supabaseClient) { showToast('تعذر الاتصال بقاعدة البيانات. تحقق من الإنترنت ثم أعد تحميل الصفحة.', 6000); return; }
  if (!isAdminAuthenticated()) { $('loginError').textContent = ''; $('loginDialog').showModal(); return; }
  const { error } = await supabaseClient.auth.signOut();
  showToast(error ? `تعذر تسجيل الخروج: ${error.message}` : 'تم تسجيل الخروج.');
}
async function submitLogin(event) {
  event.preventDefault();
  const { data, error } = await supabaseClient.auth.signInWithPassword({ email: $('lEmail').value.trim(), password: $('lPass').value });
  $('lPass').value = '';
  if (error) { $('loginError').textContent = `تعذر الدخول: ${error.message}`; return; }
  if (data.session?.user?.app_metadata?.role !== 'admin') {
    await supabaseClient.auth.signOut();
    $('loginError').textContent = 'هذا الحساب غير مخوّل لإدارة الدروس.';
    return;
  }
  setSession(data.session);
  $('loginDialog').close();
  showToast('تم تسجيل الدخول.');
}
function openEditor(lesson) {
  editing = lesson;
  $('adminTitle').textContent = lesson ? 'تعديل الدرس' : 'إضافة درس';
  $('adminForm').reset();
  const v = lesson || { surahs: [], series: DEFAULT_SERIES, points: [] };
  $('fTitle').value = v.title || '';
  [...$('fSurahs').options].forEach(o => { o.selected = v.surahs.includes(Number(o.value)) || (lesson && !v.surahs.length && o.value === '0'); });
  $('fSurahs').selectedOptions[0]?.scrollIntoView({ block: 'nearest' });
  $('fAyahs').value = v.ayahs || '';
  $('fNo').value = v.no || '';
  $('fDate').value = v.iso || '';
  $('fMin').value = v.min || '';
  $('fSeries').value = v.series;
  $('fAudio').value = v.audio || '';
  $('fSummary').value = v.summary || '';
  $('fPoints').value = v.points.join('\n');
  updateSummaryPreview();
  $('adminOverlay').classList.add('open');
  $('fTitle').focus();
}
function closeEditor() { $('adminOverlay').classList.remove('open'); }
async function submitEditor(event) {
  event.preventDefault();
  const button = event.submitter;
  const iso = $('fDate').value;
  const selected = [...$('fSurahs').selectedOptions].map(o => Number(o.value));
  if (!selected.length) { showToast('اختر السورة، أو «درس عام».', 5000); $('fSurahs').focus(); return; }
  const { search, ...base } = editing || { id: Date.now() };
  const lesson = {
    ...base,
    title: $('fTitle').value.trim(), surahs: selected.filter(Boolean), ayahs: $('fAyahs').value.trim(), no: Number($('fNo').value) || null,
    iso, min: Number($('fMin').value) || null, series: $('fSeries').value.trim() || DEFAULT_SERIES,
    date: iso === (base.iso || '') ? base.date || '' : iso ? new Intl.DateTimeFormat('ar-BH-u-nu-latn-ca-gregory', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(iso)) + 'م' : '',
    audio: $('fAudio').value.trim(), summary: $('fSummary').value.trim(), points: $('fPoints').value.split('\n').map(p => p.trim()).filter(Boolean)
  };
  button.disabled = true;
  try {
    await saveLesson(lesson);
    closeEditor();
    showToast('تم حفظ الدرس.');
    if (location.hash === `#lesson/${lesson.id}`) route();
    else location.hash = `#lesson/${lesson.id}`;
  } catch (error) {
    console.error('Failed to save lesson:', error);
    showToast(`تعذر حفظ الدرس: ${error.message}`, 8000);
  } finally { button.disabled = false; }
}
async function hideLesson() {
  const { search, ...lesson } = currentLesson;
  if (!confirm('إخفاء هذا الدرس عن الزوار؟ يبقى محفوظًا في قاعدة البيانات.')) return;
  try {
    await saveLesson({ ...lesson, hidden: true });
    showToast('تم إخفاء الدرس.');
    location.hash = `#surah/${lesson.surahs[0] || 0}`;
  } catch (error) { showToast(`تعذر إخفاء الدرس: ${error.message}`, 8000); }
}

/* ── التشغيل ── */
prepare(TAFSIR_LESSONS);
applyPreferences(read(THEME_KEY) === 'dark', read(FONT_KEY) === 'large');
$('fSurahs').innerHTML = '<option value="0">درس عام</option>' + SURAHS.map(s => `<option value="${s.n}">${s.n}. ${s.name}</option>`).join('');
$('seriesList').innerHTML = [...new Set(lessons.map(l => l.series))].map(s => `<option value="${esc(s)}">`).join('');

window.addEventListener('hashchange', route);
document.querySelectorAll('[data-search-form]').forEach(form => form.addEventListener('submit', event => {
  event.preventDefault();
  const target = `#search?${new URLSearchParams({ q: form.querySelector('input').value.trim() })}`;
  if (location.hash === target) route(event); else location.hash = target;
}));
$('surahFilter').addEventListener('input', renderIndex);
$('onlySummaries').addEventListener('change', () => { shown = PAGE_SIZE; renderSearch(); });
$('moreBtn').addEventListener('click', () => { shown += PAGE_SIZE; renderSearch(); });
document.querySelectorAll('[data-filter]').forEach(b => b.addEventListener('click', () => {
  surahFilter = b.dataset.filter;
  document.querySelectorAll('[data-filter]').forEach(x => { x.classList.toggle('active', x === b); x.setAttribute('aria-pressed', x === b); });
  renderIndex();
}));
$('menuBtn').addEventListener('click', openMenu);
window.matchMedia('(min-width: 801px)').addEventListener('change', closeMenu);
$('mobileNav').addEventListener('click', closeMenu);
document.addEventListener('keydown', event => { if (event.key === 'Escape') closeMenu(); });
$('themeToggle').addEventListener('click', () => {
  const dark = document.documentElement.dataset.theme !== 'dark';
  store(THEME_KEY, dark ? 'dark' : 'light');
  applyPreferences(dark, document.body.classList.contains('large-text'));
});
$('fontSizeToggle').addEventListener('click', () => {
  const large = !document.body.classList.contains('large-text');
  store(FONT_KEY, large ? 'large' : 'normal');
  applyPreferences(document.documentElement.dataset.theme === 'dark', large);
});
$('copyLink').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(location.href); showToast('تم نسخ رابط الدرس.'); }
  catch { window.prompt('انسخ رابط الدرس:', location.href); }
});
$('printBtn').addEventListener('click', () => printLesson(currentLesson));
document.querySelectorAll('[data-admin-login]').forEach(b => b.addEventListener('click', toggleLogin));
$('loginForm').addEventListener('submit', submitLogin);
$('loginCancel').addEventListener('click', () => $('loginDialog').close());
$('addBtn').addEventListener('click', () => openEditor(null));
$('editBtn').addEventListener('click', () => openEditor(currentLesson));
$('hideBtn').addEventListener('click', hideLesson);
document.querySelectorAll('[data-close-admin]').forEach(b => b.addEventListener('click', closeEditor));
$('adminForm').addEventListener('submit', submitEditor);
$('fSummary').addEventListener('input', updateSummaryPreview);
document.querySelector('.format-toolbar').addEventListener('click', event => {
  const button = event.target.closest('[data-format]');
  if (button) applySummaryFormat(button.dataset.format, $('fSummary'));
});
$('formatWithAI').addEventListener('click', event => improveSummaryWithAI(event.currentTarget));

history.scrollRestoration = 'manual';
try { positions = JSON.parse(sessionStorage.getItem(SCROLL_KEY)) || {}; } catch { /* لا مواضع محفوظة */ }
window.addEventListener('pagehide', savePosition);
route(new Event('hashchange'));
loadDatabase().then(() => { if (databaseReady) route(); }).catch(error => {
  console.error('Failed to load tafsir lessons from Supabase:', error);
  showToast('تعذر تحميل آخر التعديلات من قاعدة البيانات. الدروس المعروضة هي النسخة المرفقة بالموقع.', 7000);
});
