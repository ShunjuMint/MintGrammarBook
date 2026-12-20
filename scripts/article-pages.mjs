import {mkdir, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {Marked} from 'marked';
import sanitize from 'sanitize-html';

export const articlePath = id => 'articles/' + encodeURIComponent(id) + '.html';

export async function writeArticlePages(chapters, destination, base, esc) {
  await mkdir(path.join(destination, 'articles'), {recursive: true});
  const byId = new Map(chapters.flatMap(c => c.articles.map(a => [a.id, a])));
  const parser = new Marked({extensions: [{
    name: 'tumReference',
    level: 'inline',
    start: src => src.indexOf('{{'),
    tokenizer(src) {
      const match = /^\{\{(article|font|text):([^{}\n]+)\}\}/u.exec(src);
      if (match) return {type: 'tumReference', raw: match[0], mode: match[1], value: match[2]};
    },
    renderer({mode, value}) {
      if (mode === 'article') {
        const target = byId.get(value);
        return target ? '<a href="' + base + articlePath(value) + '">' + esc(target.title) + '</a>' : esc(value);
      }
      const script = '<span class="language-script">' + esc(value) + '</span>';
      return mode === 'font' ? script : '<ruby class="language-text">' + script + '<rt class="romanization">' + esc(value) + '</rt></ruby>';
    }
  }]});
  for (const chapter of chapters) {
    for (const article of chapter.articles) {
      const source = new URL(article.file, base);
      const url = base + articlePath(article.id);
      const body = sanitize(parser.parse(article.body), {
        allowedTags: [...sanitize.defaults.allowedTags, 'ruby', 'rt', 'img'],
        allowedAttributes: {a: ['href'], img: ['src','alt','title'], '*': ['class','id','colspan','rowspan']},
        transformTags: Object.fromEntries([['img','src'],['a','href']].map(([tag, attr]) => [tag, (tagName, attribs) => {
          const raw = attribs[attr];
          if (raw && !raw.startsWith('#')) {
            try { attribs[attr] = new URL(raw, source).href; } catch { delete attribs[attr]; }
          }
          return {tagName, attribs};
        }]))
      });
      const firstParagraph = body.match(/<p>([\s\S]*?)<\/p>/)?.[1] ?? '';
      const summary = sanitize(firstParagraph.replace(/<rt\b[^>]*>[\s\S]*?<\/rt>/g,''), {allowedTags: [], allowedAttributes: {}});
      const title = esc(article.title) + '｜人工言語Tum文法書';
      const html = `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><meta name="description" content="${esc(chapter.title + '「' + article.title + '」。')}${summary.replaceAll('"','&quot;').slice(0,160)}">
<link rel="canonical" href="${url}"><link rel="icon" href="../assets/icon.svg"><link rel="stylesheet" href="../assets/style.css?v=dark1"><script src="../assets/theme.js?v=shift1"></script><link rel="stylesheet" href="../assets/theme.css">
<style>html:not([data-language-font]) .reader .language-script{visibility:visible}main.reader{display:block;max-width:56rem;margin:auto;padding:1.25rem}.reader nav{margin-bottom:1.5rem}.reader footer{margin-top:2rem}</style></head>
<body><main class="reader"><nav><button type="button" id="night-entry" aria-label="Shift＋クリックでダークモード切り替え">✦</button><a href="../">Tum文法書</a> ／ <a href="../contents.html">文法記事索引</a></nav>
<p>${esc(chapter.title)} ／ ${esc(article.title)}</p><article class="markdown-body">${body}</article>
<footer><a href="../?id=${encodeURIComponent(article.id)}">文法書の検索画面で開く</a></footer></main></body></html>`;
      await writeFile(path.join(destination, 'articles', article.id + '.html'), html);
    }
  }
}
