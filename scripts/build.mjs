import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import matter from "gray-matter";
import { Marked } from "marked";
import katex from "katex";
import site from "../site.config.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const POSTS_DIR = path.join(ROOT, "posts");
const DIST_DIR = path.join(ROOT, "dist");
const ASSETS_DIR = path.join(DIST_DIR, "assets");

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function slugifyHeading(text, seen) {
  const clean = text
    .replace(/<[^>]+>/g, "")
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "") || "section";
  const count = seen.get(clean) || 0;
  seen.set(clean, count + 1);
  return count === 0 ? clean : `${clean}-${count + 1}`;
}

function estimateReadingMinutes(markdown) {
  const stripped = markdown
    .replace(/\$\$[\s\S]*?\$\$/g, " ")
    .replace(/\$[^$\n]+\$/g, " ")
    .replace(/`[^`]+`/g, " ");
  const cjk = (stripped.match(/[\u4e00-\u9fff]/g) || []).length;
  const latinWords = (stripped.replace(/[\u4e00-\u9fff]/g, " ").match(/[A-Za-z0-9_]+/g) || []).length;
  return Math.max(1, Math.round(cjk / 380 + latinWords / 220));
}

function formatDateEn(dateInput) {
  const d = new Date(dateInput);
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

/**
 * Protect math ($...$ and $$...$$) and code spans before Marked runs so
 * underscores/asterisks inside LaTeX are never mangled by Markdown.
 */
function renderMarkdownWithMath(mdSource) {
  const codePlaceholders = [];
  const mathPlaceholders = [];

  // 1. Temporarily shield fenced code blocks and inline code spans
  let text = mdSource.replace(/```[\s\S]*?```|`[^`\n]+`/g, (match) => {
    const token = `@@CODE_BLOCK_${codePlaceholders.length}@@`;
    codePlaceholders.push(match);
    return token;
  });

  // 2. Extract display math $$...$$
  text = text.replace(/\$\$([\s\S]+?)\$\$/g, (_, tex) => {
    const html = katex.renderToString(tex.trim(), {
      displayMode: true,
      throwOnError: false,
      strict: false,
    });
    const token = `@@MATH_BLOCK_${mathPlaceholders.length}@@`;
    mathPlaceholders.push(`<div class="math-display">${html}</div>`);
    return `\n\n${token}\n\n`;
  });

  // 3. Extract inline math $...$
  text = text.replace(/(?<!\\)\$([^\$\n]+?)(?<!\\)\$/g, (_, tex) => {
    const html = katex.renderToString(tex.trim(), {
      displayMode: false,
      throwOnError: false,
      strict: false,
    });
    const token = `@@MATH_BLOCK_${mathPlaceholders.length}@@`;
    mathPlaceholders.push(html);
    return token;
  });

  // 4. Restore code spans/blocks before Markdown parsing
  text = text.replace(/@@CODE_BLOCK_(\d+)@@/g, (_, idx) => codePlaceholders[Number(idx)]);

  // 5. Parse Markdown while collecting TOC headings
  const toc = [];
  const seenIds = new Map();
  const marked = new Marked();

  marked.use({
    renderer: {
      heading({ tokens, depth }) {
        const innerHtml = this.parser.parseInline(tokens);
        const plainText = innerHtml
          .replace(/@@MATH_BLOCK_(\d+)@@/g, "")
          .replace(/<[^>]+>/g, "")
          .trim();
        const id = slugifyHeading(plainText, seenIds);
        if ((depth === 2 || depth === 3) && plainText.toUpperCase() !== "TL;DR") {
          toc.push({ depth, id, text: plainText });
        }
        return `<h${depth} id="${id}">${innerHtml}</h${depth}>\n`;
      },
    },
  });

  let html = marked.parse(text);

  // 6. Restore rendered KaTeX HTML (unwrap <p> around display math)
  html = html.replace(/<p>\s*(@@MATH_BLOCK_\d+@@)\s*<\/p>/g, (_, token) => {
    const idx = Number(token.match(/\d+/)[0]);
    const rendered = mathPlaceholders[idx];
    return rendered.startsWith('<div class="math-display">') ? rendered : `<p>${rendered}</p>`;
  });
  html = html.replace(/@@MATH_BLOCK_(\d+)@@/g, (_, idx) => mathPlaceholders[Number(idx)]);

  // 7. Transform leading TL;DR section + horizontal rule into `.tldr-box`
  html = html.replace(
    /<h2 id="[^"]*">TL;DR<\/h2>\s*([\s\S]*?)\s*<hr\s*\/?>/i,
    (_, tldrBody) => `<aside class="tldr-box" aria-label="Summary"><p class="tldr-heading">TL;DR</p>${tldrBody.trim()}</aside>`
  );

  // 8. Wrap trailing References section cleanly
  html = html.replace(
    /<hr\s*\/?>\s*(<h2 id="references">References<\/h2>[\s\S]*)$/i,
    (_, refBlock) => `<section class="references-section">${refBlock}</section>`
  );

  return { html, toc };
}

function themeInitScript() {
  return `<script>
(function() {
  var saved = localStorage.getItem('theme');
  var prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  var theme = saved || (prefersDark ? 'dark' : 'light');
  if (theme === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
})();
</script>`;
}

function clientInteractiveScript() {
  return `<script>
(function() {
  var btn = document.getElementById('themeToggle');
  function syncIcon() {
    if (!btn) return;
    var isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    btn.textContent = isDark ? '☼' : '☾';
    btn.setAttribute('aria-label', isDark ? 'Switch to light paper theme' : 'Switch to dark ink theme');
  }
  syncIcon();
  if (btn) {
    btn.addEventListener('click', function() {
      var isDark = document.documentElement.getAttribute('data-theme') === 'dark';
      if (isDark) {
        document.documentElement.removeAttribute('data-theme');
        localStorage.setItem('theme', 'light');
      } else {
        document.documentElement.setAttribute('data-theme', 'dark');
        localStorage.setItem('theme', 'dark');
      }
      syncIcon();
    });
  }

  // Active TOC scrollspy
  var links = Array.prototype.slice.call(document.querySelectorAll('.toc-rail a'));
  if (links.length && 'IntersectionObserver' in window) {
    var targets = links.map(function(a) {
      return document.getElementById(a.getAttribute('href').slice(1));
    }).filter(Boolean);

    var activate = function(id) {
      links.forEach(function(a) {
        a.classList.toggle('is-active', a.getAttribute('href') === '#' + id);
      });
    };
    if (targets[0]) activate(targets[0].id);

    var observer = new IntersectionObserver(function(entries) {
      entries.forEach(function(entry) {
        if (entry.isIntersecting) activate(entry.target.id);
      });
    }, { rootMargin: '-8% 0px -78% 0px', threshold: 0 });

    targets.forEach(function(el) { observer.observe(el); });
  }
})();
</script>`;
}

function layoutHtml({ pageTitle, description, canonicalPath, isHome, bodyContent }) {
  const fullTitle = isHome ? `${site.title} · Blog` : `${pageTitle} · ${site.title}`;
  const canonicalUrl = `${site.siteUrl}${canonicalPath}`;
  return `<!doctype html>
<html lang="${site.lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(fullTitle)}</title>
  <meta name="description" content="${escapeHtml(description || site.tagline)}">
  <meta name="author" content="${escapeHtml(site.author)}">
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}">
  <meta property="og:type" content="${isHome ? "website" : "article"}">
  <meta property="og:title" content="${escapeHtml(fullTitle)}">
  <meta property="og:description" content="${escapeHtml(description || site.tagline)}">
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}">
  <link rel="alternate" type="application/atom+xml" title="${escapeHtml(site.title)}" href="/feed.xml">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,600;1,6..72,400&family=Noto+Serif+SC:wght@400;600&family=Source+Serif+4:ital,opsz,wght@0,8..60,400;0,8..60,600;1,8..60,400&display=swap">
  <link rel="stylesheet" href="/assets/katex/katex.min.css">
  <link rel="stylesheet" href="/assets/styles.css">
  ${themeInitScript()}
</head>
<body>
  <header class="site-header">
    <a class="site-brand" href="/">${escapeHtml(site.title)}</a>
    <nav class="site-nav">
      <a href="/" ${isHome ? 'aria-current="page"' : ""}>Essays</a>
      <a href="/feed.xml">RSS</a>
      <a href="${escapeHtml(site.githubUrl)}" target="_blank" rel="noopener">GitHub</a>
      <button type="button" class="theme-btn" id="themeToggle" aria-label="Toggle theme">☾</button>
    </nav>
  </header>
  ${bodyContent}
  <footer class="site-footer">
    <span>© ${new Date().getUTCFullYear()} ${escapeHtml(site.author)}</span>
    <span><a href="/feed.xml">Atom Feed</a> · <a href="${escapeHtml(site.githubUrl)}">${escapeHtml(site.title)}</a></span>
  </footer>
  ${clientInteractiveScript()}
</body>
</html>
`;
}

function copyRecursive(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyRecursive(s, d);
    else fs.copyFileSync(s, d);
  }
}

function build() {
  fs.rmSync(DIST_DIR, { recursive: true, force: true });
  fs.mkdirSync(ASSETS_DIR, { recursive: true });

  // Copy local styles and KaTeX CSS + fonts (offline/CDN-independent math rendering)
  fs.copyFileSync(path.join(ROOT, "src", "styles.css"), path.join(ASSETS_DIR, "styles.css"));
  const katexDist = path.join(ROOT, "node_modules", "katex", "dist");
  const katexOut = path.join(ASSETS_DIR, "katex");
  fs.mkdirSync(katexOut, { recursive: true });
  fs.copyFileSync(path.join(katexDist, "katex.min.css"), path.join(katexOut, "katex.min.css"));
  copyRecursive(path.join(katexDist, "fonts"), path.join(katexOut, "fonts"));

  // Load and render all Markdown posts
  const files = fs.existsSync(POSTS_DIR)
    ? fs.readdirSync(POSTS_DIR).filter((f) => f.endsWith(".md"))
    : [];

  const posts = files.map((filename) => {
    const raw = fs.readFileSync(path.join(POSTS_DIR, filename), "utf8");
    const { data, content } = matter(raw);
    const slug = data.slug || filename.replace(/\.md$/, "");
    const minutes = estimateReadingMinutes(content);
    const { html, toc } = renderMarkdownWithMath(content);
    return {
      slug,
      title: data.title || slug,
      subtitle: data.subtitle || "",
      date: data.date || "2026-11-29",
      dateFormatted: formatDateEn(data.date || "2026-11-29"),
      minutes,
      html,
      toc,
    };
  });

  posts.sort((a, b) => new Date(b.date) - new Date(a.date));

  // Render individual essay pages
  for (const post of posts) {
    const tocItems = post.toc
      .map(
        (item) =>
          `<li class="toc-h${item.depth}"><a href="#${escapeHtml(item.id)}">${escapeHtml(item.text)}</a></li>`
      )
      .join("\n");

    const mobileToc = post.toc.length
      ? `<details class="toc-mobile"><summary>目录 · Contents</summary><ul>${tocItems}</ul></details>`
      : "";

    const railToc = post.toc.length
      ? `<aside class="toc-rail" aria-label="Table of contents"><p class="toc-label">Contents</p><ul class="toc-list">${tocItems}</ul></aside>`
      : `<div></div>`;

    const essayContent = `
  <main class="essay-shell">
    <header class="essay-header">
      <p class="essay-meta"><time datetime="${escapeHtml(post.date)}">${escapeHtml(post.dateFormatted)}</time> · ${post.minutes} min read</p>
      <h1 class="essay-title">${escapeHtml(post.title)}</h1>
      ${post.subtitle ? `<p class="essay-subtitle">${escapeHtml(post.subtitle)}</p>` : ""}
    </header>
    <div class="essay-grid">
      ${railToc}
      <article class="essay-body">
        ${mobileToc}
        ${post.html}
      </article>
    </div>
  </main>`;

    const outDir = path.join(DIST_DIR, "blog", post.slug);
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(
      path.join(outDir, "index.html"),
      layoutHtml({
        pageTitle: post.title,
        description: post.subtitle,
        canonicalPath: `/blog/${post.slug}/`,
        isHome: false,
        bodyContent: essayContent,
      })
    );
  }

  // Render Home / Essays index
  const listHtml = posts
    .map(
      (p) => `
      <li class="post-item">
        <a class="post-link" href="/blog/${escapeHtml(p.slug)}/">
          <p class="post-meta"><time datetime="${escapeHtml(p.date)}">${escapeHtml(p.dateFormatted)}</time><span>·</span><span>${p.minutes} min</span></p>
          <h2>${escapeHtml(p.title)}</h2>
          ${p.subtitle ? `<p class="post-subtitle">${escapeHtml(p.subtitle)}</p>` : ""}
        </a>
      </li>`
    )
    .join("\n");

  const indexContent = `
  <main class="index-main">
    <section class="index-intro">
      <h1>Essays</h1>
      <p>${escapeHtml(site.tagline)}</p>
    </section>
    <ol class="post-list">
      ${listHtml}
    </ol>
  </main>`;

  fs.writeFileSync(
    path.join(DIST_DIR, "index.html"),
    layoutHtml({
      pageTitle: site.title,
      description: site.tagline,
      canonicalPath: "/",
      isHome: true,
      bodyContent: indexContent,
    })
  );

  // Render Atom feed
  const updated = posts[0] ? new Date(posts[0].date).toISOString() : new Date().toISOString();
  const feedEntries = posts
    .map(
      (p) => `  <entry>
    <title>${escapeHtml(p.title)}</title>
    <link href="${site.siteUrl}/blog/${escapeHtml(p.slug)}/"/>
    <id>${site.siteUrl}/blog/${escapeHtml(p.slug)}/</id>
    <updated>${new Date(p.date).toISOString()}</updated>
    <summary>${escapeHtml(p.subtitle)}</summary>
  </entry>`
    )
    .join("\n");

  const atomXml = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>${escapeHtml(site.title)}</title>
  <subtitle>${escapeHtml(site.tagline)}</subtitle>
  <link href="${site.siteUrl}/feed.xml" rel="self"/>
  <link href="${site.siteUrl}/"/>
  <updated>${updated}</updated>
  <id>${site.siteUrl}/</id>
  <author><name>${escapeHtml(site.author)}</name></author>
${feedEntries}
</feed>
`;
  fs.writeFileSync(path.join(DIST_DIR, "feed.xml"), atomXml);
  fs.writeFileSync(path.join(DIST_DIR, ".nojekyll"), "");

  console.log(`Built ${posts.length} post(s) into ${DIST_DIR}`);
}

build();
