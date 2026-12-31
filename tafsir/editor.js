/* محرّر الملخصات وتحويل Markdown — منقول كما هو من app.js في موقع جامع السعادات */
// ── دالة تحليل وتنسيق الملخص (Markdown & Tables Parser) ──
function escapeHtmlAttribute(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[char]);
}

function getSafeMarkdownUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
}

function getMarkdownImageUrl(value) {
  const safeUrl = getSafeMarkdownUrl(value);
  if (!safeUrl) return '';
  try {
    const url = new URL(safeUrl);
    if (url.hostname === 'drive.google.com') {
      const fileId = url.pathname.match(/\/file\/d\/([^/]+)/)?.[1] || url.searchParams.get('id');
      if (fileId) {
        return `https://drive.google.com/thumbnail?id=${encodeURIComponent(fileId)}&sz=w1200`;
      }
    }
    return safeUrl;
  } catch {
    return '';
  }
}

function parseMarkdown(text) {
  if (!text) return '';
  text = text
    .replace(/<br\s*\/?>/gi, '\u0000')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\u0000/g, '<br>');
  
  // تحويل الجداول بنمط Markdown
  const lines = text.split('\n');
  let inTable = false;
  let tableHtml = '';
  let resultLines = [];

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].trim();
    
    // التحقق من سطر الجدول
    if (line.startsWith('|') && line.endsWith('|')) {
      const cells = line.split('|').slice(1, -1).map(c => c.trim());
      
      // سطر الفاصل |---|---|
      if (cells.every(c => /^[-:]+$/.test(c))) {
        continue;
      }

      if (!inTable) {
        inTable = true;
        tableHtml = '<div class="table-wrapper" dir="rtl"><table class="detail-table" dir="rtl"><thead><tr>';
        cells.forEach(c => { tableHtml += `<th>${c}</th>`; });
        tableHtml += '</tr></thead><tbody>';
      } else {
        tableHtml += '<tr>';
        cells.forEach(c => { tableHtml += `<td>${c}</td>`; });
        tableHtml += '</tr>';
      }
    } else {
      if (inTable) {
        inTable = false;
        tableHtml += '</tbody></table></div>';
        resultLines.push(tableHtml);
        tableHtml = '';
      }
      resultLines.push(line);
    }
  }
  if (inTable) {
    tableHtml += '</tbody></table></div>';
    resultLines.push(tableHtml);
  }

  let parsed = resultLines.join('\n');

  parsed = parsed.replace(/!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/g, (match, alt, rawUrl) => {
    const url = getMarkdownImageUrl(rawUrl);
    if (!url) return match;
    const caption = alt ? `<figcaption>${escapeHtmlAttribute(alt)}</figcaption>` : '';
    return `<figure class="summary-image"><img src="${escapeHtmlAttribute(url)}" alt="${escapeHtmlAttribute(alt)}" loading="lazy">${caption}</figure>`;
  });

  // العناوين ## و ###
  parsed = parsed.replace(/^### (.*$)/gim, '<h3>$1</h3>');
  parsed = parsed.replace(/^## (.*$)/gim, '<h3>$1</h3>');
  
  // الخط العريض والمائل
  parsed = parsed.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
  parsed = parsed.replace(/\*(.*?)\*/g, '<em>$1</em>');

  parsed = parsed.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (match, label, rawUrl) => {
    const url = getSafeMarkdownUrl(rawUrl);
    if (!url) return match;
    return `<a href="${escapeHtmlAttribute(url)}" target="_blank" rel="noopener noreferrer">${escapeHtmlAttribute(label)}</a>`;
  });

  parsed = parsed.replace(/^(?:[-*] .+(?:\n|$))+/gm, block => {
    const items = block.trim().split('\n').map(line => `<li>${line.replace(/^[-*]\s+/, '')}</li>`).join('');
    return `<ul>${items}</ul>`;
  });
  parsed = parsed.replace(/^(?:\d+[.)] .+(?:\n|$))+/gm, block => {
    const items = block.trim().split('\n').map(line => `<li>${line.replace(/^\d+[.)]\s+/, '')}</li>`).join('');
    return `<ol>${items}</ol>`;
  });

  // الاقتباسات >
  parsed = parsed.replace(/^> (.*$)/gim, '<blockquote>$1</blockquote>');

  // عزل العناوين والقوائم والجداول حتى يبقى النص الذي يليها داخل فقرة
  parsed = parsed.replace(/<h3>.*?<\/h3>|<ul>.*?<\/ul>|<ol>.*?<\/ol>|<blockquote>.*?<\/blockquote>|<div class="table-wrapper".*?<\/table><\/div>/g, '\n\n$&\n\n');

  // تحويل الأسطر إلى فقرات
  const blocks = parsed.split(/\n\n+/);
  return blocks.map(b => {
    b = b.trim();
    if (!b) return '';
    if (b.startsWith('<div class="table-wrapper"') || b.startsWith('<figure class="summary-image"') || b.startsWith('<ul>') || b.startsWith('<ol>') || b.startsWith('<h3>') || b.startsWith('<blockquote>')) {
      return b;
    }
    return `<p>${b.replace(/\n/g, '<br>')}</p>`;
  }).join('');
}

function updateSummaryPreview() {
  const input = document.getElementById('fSummary');
  const preview = document.getElementById('summaryPreview');
  if (!input || !preview) return;

  preview.innerHTML = input.value.trim()
    ? parseMarkdown(input.value)
    : '<span class="hint">ستظهر المعاينة هنا أثناء الكتابة.</span>';
}

function pastedInlineMarkdown(node) {
  if (node.nodeType === Node.TEXT_NODE) return node.nodeValue || '';
  if (!(node instanceof Element)) return '';
  if (node.tagName === 'BR') return '\n';

  const content = Array.from(node.childNodes).map(pastedInlineMarkdown).join('');
  if (node.tagName === 'B' || node.tagName === 'STRONG') return `**${content}**`;
  if (node.tagName === 'I' || node.tagName === 'EM') return `*${content}*`;
  if (node.tagName === 'A') {
    const url = getSafeMarkdownUrl(node.getAttribute('href') || '');
    return url ? `[${content}](${url.replace(/\)/g, '%29')})` : content;
  }
  return content;
}

function pastedTableMarkdown(table) {
  const rows = Array.from(table.rows).map(row =>
    Array.from(row.cells).map(cell =>
      pastedInlineMarkdown(cell).trim().replace(/\n+/g, '<br>').replace(/\|/g, '&#124;')
    )
  ).filter(row => row.length);
  if (!rows.length) return '';

  const header = rows[0];
  const separator = header.map(() => '---');
  return [header, separator, ...rows.slice(1)]
    .map(row => `| ${row.join(' | ')} |`)
    .join('\n');
}

function pastedHtmlToMarkdown(html) {
  const documentCopy = new DOMParser().parseFromString(html, 'text/html');
  const blockTags = new Set(['DIV', 'P', 'H1', 'H2', 'H3', 'H4', 'UL', 'OL', 'TABLE', 'BLOCKQUOTE']);

  function renderBlock(node) {
    if (node.nodeType === Node.TEXT_NODE) return node.nodeValue || '';
    if (!(node instanceof Element)) return '';
    if (node.tagName === 'TABLE') return `${pastedTableMarkdown(node)}\n\n`;
    if (node.tagName === 'UL' || node.tagName === 'OL') {
      const items = Array.from(node.children).filter(child => child.tagName === 'LI');
      return `${items.map((item, index) => {
        const marker = node.tagName === 'OL' ? `${index + 1}.` : '-';
        return `${marker} ${pastedInlineMarkdown(item).trim()}`;
      }).join('\n')}\n\n`;
    }
    if (node.tagName === 'BLOCKQUOTE') {
      return `${pastedInlineMarkdown(node).trim().split('\n').map(line => `> ${line}`).join('\n')}\n\n`;
    }
    if (node.tagName === 'DIV' && Array.from(node.children).some(child => blockTags.has(child.tagName))) {
      return Array.from(node.childNodes).map(renderBlock).join('');
    }
    if (/^H[1-4]$/.test(node.tagName)) return `## ${pastedInlineMarkdown(node).trim()}\n\n`;
    if (node.tagName === 'P' || node.tagName === 'DIV') {
      return `${pastedInlineMarkdown(node).trim()}\n\n`;
    }
    return pastedInlineMarkdown(node);
  }

  return Array.from(documentCopy.body.childNodes)
    .map(renderBlock)
    .join('')
    .replace(/\r/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function getSummaryFormatErrorMessage(error) {
  if (!error || typeof error !== 'object') return String(error);

  if (error.name === 'FunctionsHttpError' && error.context instanceof Response) {
    try {
      const responseBody = await error.context.clone().json();
      if (responseBody && typeof responseBody.error === 'string') return responseBody.error;
    } catch {
      // The Edge Function may return a non-JSON error response.
    }
  }

  if (error.name === 'FunctionsFetchError' || error.name === 'FunctionsRelayError') {
    return 'تعذر الاتصال بدالة format-summary. تأكد من نشرها على مشروع Supabase المحدد في config.js (spxafptqlfojwzgeepjq)، ثم تحقق من السماح بنطاق الموقع في allowedOrigins ومن اتصال الإنترنت.';
  }
  return typeof error.message === 'string' ? error.message : String(error);
}

function replaceSummarySelection(textarea, value, selectionStart, selectionEnd) {
  const start = textarea.selectionStart;
  textarea.setRangeText(value, start, textarea.selectionEnd, 'end');
  textarea.setSelectionRange(start + selectionStart, start + selectionEnd);
  textarea.focus();
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
}

function autoFormatSummary(text) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const output = [];
  let previousWasList = false;

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index].trim();
    if (!line) {
      if (output.length && output[output.length - 1] !== '') output.push('');
      previousWasList = false;
      continue;
    }

    if (/^(?:#{1,3}\s|>\s|[-*]\s|\d+[.)]\s|\|.*\|)/.test(line)) {
      output.push(line);
      previousWasList = /^([-*]\s|\d+[.)]\s)/.test(line);
      continue;
    }

    const nextLine = lines.slice(index + 1).find(candidate => candidate.trim());
    const looksLikeHeading = line.length <= 80 && (line.endsWith(':') || line.endsWith('：'));
    const firstLineLooksLikeTitle = output.length === 0 && nextLine && line.length <= 70 && !/[.!؟،؛]$/.test(line);
    if (looksLikeHeading || firstLineLooksLikeTitle) {
      output.push(`## ${line.replace(/[:：]$/, '')}`);
      previousWasList = false;
      continue;
    }

    const item = line.match(/^(?:[-*•]\s*|\d+[.)]\s*)(.+)$/);
    if (item) {
      output.push(`- ${item[1]}`);
      previousWasList = true;
      continue;
    }

    if (previousWasList) output.push('');
    output.push(line);
    previousWasList = false;
  }

  return output.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

async function improveSummaryWithAI(button) {
  const textarea = document.getElementById('fSummary');
  if (!textarea || !supabaseClient) {
    showToast('يلزم إعداد Supabase قبل استخدام التحسين بالذكاء الاصطناعي.', 5000);
    return;
  }
  if (!isAdminAuthenticated()) {
    showToast('سجّل الدخول بحساب المشرف لاستخدام التحسين بالذكاء الاصطناعي.', 5000);
    return;
  }
  if (!textarea.value.trim()) {
    showToast('أدخل نص الملخص أولاً.', 4000);
    textarea.focus();
    return;
  }

  const originalLabel = button.textContent;
  button.disabled = true;
  button.textContent = 'جارٍ التحسين…';
  try {
    const { data, error } = await supabaseClient.functions.invoke('format-summary', {
      body: { text: textarea.value }
    });
    if (error) throw error;
    if (!data || typeof data.text !== 'string' || !data.text.trim()) {
      throw new Error('لم تُرجع خدمة التنسيق نصاً صالحاً.');
    }
    textarea.value = data.text.trim();
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    showToast('تم ترتيب النص بالذكاء الاصطناعي. راجع المعلومات ثم احفظ التغييرات.');
  } catch (error) {
    console.error('AI summary formatting failed:', error);
    showToast(`تعذر تحسين الملخص: ${await getSummaryFormatErrorMessage(error)}`, 7000);
  } finally {
    button.disabled = false;
    button.textContent = originalLabel;
  }
}

function applySummaryFormat(format, textarea) {
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  const selected = textarea.value.slice(start, end);

  if (format === 'bold' || format === 'italic') {
    const marker = format === 'bold' ? '**' : '*';
    const content = selected || (format === 'bold' ? 'نص عريض' : 'نص مائل');
    const replacement = `${marker}${content}${marker}`;
    replaceSummarySelection(textarea, replacement, marker.length, marker.length + content.length);
    return;
  }

  if (format === 'heading') {
    const content = selected || 'عنوان فرعي';
    const replacement = `## ${content}`;
    replaceSummarySelection(textarea, replacement, 3, replacement.length);
    return;
  }

  if (format === 'table') {
    const template = '| العنوان | التفاصيل |\n|---|---|\n| بند أول | اكتب التفاصيل هنا |';
    const replacement = selected || template;
    replaceSummarySelection(textarea, replacement, 0, replacement.length);
    return;
  }

  if (format === 'auto') {
    const original = selected || textarea.value;
    if (!original.trim()) {
      showToast('اكتب محتوى الموضوع أولاً لترتيبه.', 4000);
      return;
    }
    const formatted = autoFormatSummary(original);
    if (!selected) {
      textarea.value = formatted;
      textarea.setSelectionRange(formatted.length, formatted.length);
      textarea.focus();
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    } else {
      replaceSummarySelection(textarea, formatted, 0, formatted.length);
    }
    showToast('✨ تم ترتيب العناوين والفقرات والقوائم تلقائياً.');
    return;
  }

  if (format === 'list' || format === 'quote') {
    const prefix = format === 'list' ? '- ' : '> ';
    const content = selected || (format === 'list' ? 'نقطة جديدة' : 'نص الاقتباس');
    const replacement = content.split('\n').map(line => `${prefix}${line}`).join('\n');
    replaceSummarySelection(textarea, replacement, 0, replacement.length);
    return;
  }

  if (format === 'link' || format === 'image') {
    if (format === 'image') {
      document.getElementById('summaryImageUrl')?.focus();
      return;
    }

    const url = window.prompt('أدخل رابط الصفحة:');
    if (!url) return;
    const safeUrl = getSafeMarkdownUrl(url.trim());
    if (!safeUrl) {
      showToast('أدخل رابطاً صحيحاً يبدأ بـ https:// أو http://.', 5000);
      return;
    }

    const label = selected || 'نص الرابط';
    const replacement = `[${label.replace(/[\]]/g, '')}](${safeUrl})`;
    replaceSummarySelection(textarea, replacement, 1, 1 + label.length);
  }
}

