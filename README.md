# side-angle-side.github.io

Minimalist technical blog built with Markdown + server-side KaTeX math rendering.

## Writing a New Post

Add a `.md` file under `posts/` with YAML frontmatter:

```markdown
---
title: "Post Title"
subtitle: "Optional one-line subtitle"
date: "2026-11-29"
slug: "post-slug"
---

## TL;DR

Summary paragraphs...

---

Main essay content with inline math $W \in \mathbb{R}^{d \times k}$ and display math:

$$W' = W - \alpha u u^\top W.$$
```

## Local Development

```bash
npm install
npm run build
npm run preview
```

Pushing to `main` triggers `.github/workflows/deploy.yml` and publishes to `https://side-angle-side.github.io/`.
