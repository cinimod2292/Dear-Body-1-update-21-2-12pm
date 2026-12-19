// Build-time SEO prerender.
//
// The storefront is a client-rendered SPA, so every URL used to return the same
// index.html (generic title, "Shop All Products" H1, no canonical). Google saw
// product and blog URLs as duplicates and left them out of the index.
//
// After `vite build`, this script fetches public catalogue/blog data and writes
// dist/<route>/index.html for each product, blog article and the shop page, with
// route-specific <title>, meta description, canonical, Open Graph tags, an H1,
// body copy and crawlable internal links. React still mounts and replaces #root.
//
// The build never fails because of this step: on any API error it logs and exits 0,
// leaving the plain SPA fallback in place.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(here, "..", "dist");
const SITE_URL = (process.env.SITE_URL || "https://mydearbody.co.za").replace(/\/$/, "");
const API_BASE = (process.env.VITE_API_BASE_URL || "https://dear-body-1-update-21-2-12pm-w25v.onrender.com").replace(/\/$/, "");
const API_PREFIX = process.env.VITE_API_PREFIX || "/api";
const SITE_NAME = "Dear Body";

const esc = (s) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const clip = (s, n = 158) => {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  if (t.length <= n) return t;
  const cut = t.slice(0, n - 1);
  return cut.slice(0, Math.max(cut.lastIndexOf(" "), n - 20)).replace(/[\s,.;:–-]+$/, "") + "…";
};

async function getJson(url, attempts = 3) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60000), headers: { accept: "application/json" } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 3000 * (i + 1)));
    }
  }
  throw new Error(`${url}: ${lastErr?.message ?? lastErr}`);
}

async function fetchProducts() {
  const all = [];
  for (let page = 1; page <= 50; page++) {
    const json = await getJson(`${API_BASE}${API_PREFIX}/store/products?page=${page}&perPage=100`);
    const data = json?.data ?? {};
    all.push(...(data.items ?? []));
    if (!data.totalPages || page >= data.totalPages) break;
  }
  return all.filter((p) => p?.slug && p?.name);
}

async function fetchArticles() {
  const json = await getJson(`${API_BASE}${API_PREFIX}/store/blog?limit=100`);
  return (json?.data?.articles ?? []).filter((a) => a?.slug && a?.title);
}

function setHead(html, { title, description, canonical, image, ogType = "website", robots, jsonLd }) {
  let out = html;
  const replaceOrInsert = (re, tag) => {
    out = re.test(out) ? out.replace(re, tag) : out.replace("</head>", `  ${tag}\n</head>`);
  };
  replaceOrInsert(/<title>[\s\S]*?<\/title>/, `<title>${esc(title)}</title>`);
  replaceOrInsert(/<meta name="description"[^>]*>/, `<meta name="description" content="${esc(description)}" />`);
  replaceOrInsert(/<meta property="og:type"[^>]*>/, `<meta property="og:type" content="${esc(ogType)}" />`);
  replaceOrInsert(/<meta property="og:title"[^>]*>/, `<meta property="og:title" content="${esc(title)}" />`);
  replaceOrInsert(/<meta property="og:description"[^>]*>/, `<meta property="og:description" content="${esc(description)}" />`);
  replaceOrInsert(/<meta name="twitter:title"[^>]*>/, `<meta name="twitter:title" content="${esc(title)}" />`);
  replaceOrInsert(/<meta name="twitter:description"[^>]*>/, `<meta name="twitter:description" content="${esc(description)}" />`);
  if (robots) replaceOrInsert(/<meta name="robots"[^>]*>/, `<meta name="robots" content="${esc(robots)}" />`);
  // data-seo="true" lets the client-side useSEO hook reuse this tag instead of adding a second one.
  const extra = [
    `<link rel="canonical" href="${esc(canonical)}" data-seo="true" />`,
    `<meta property="og:url" content="${esc(canonical)}" />`,
    image ? `<meta property="og:image" content="${esc(image)}" />` : "",
    image ? `<meta name="twitter:image" content="${esc(image)}" />` : "",
    jsonLd ? `<script type="application/ld+json" data-prerender-schema="true">${JSON.stringify(jsonLd).replace(/</g, "\\u003c")}</script>` : "",
  ].filter(Boolean);
  out = out.replace("</head>", `  ${extra.join("\n  ")}\n</head>`);
  return out;
}

function setRoot(html, inner) {
  const start = html.indexOf('<div id="root">');
  const noscript = html.indexOf("<noscript>", start);
  const end = html.lastIndexOf("</div>", noscript === -1 ? html.indexOf('<script type="module"', start) : noscript);
  if (start === -1 || end === -1) return html;
  // Drop the generic <noscript> block so each page has a single, route-specific H1.
  const rest = html.slice(end + "</div>".length).replace(/<noscript>[\s\S]*?<\/noscript>/, "");
  return `${html.slice(0, start)}<div id="root">${inner}</div>${rest}`;
}

const wrap = (body, route) =>
  `<div data-prerender-path="${esc(route)}" style="font-family:'Montserrat',sans-serif;max-width:1100px;margin:0 auto;padding:24px 16px 64px;color:#111827">` +
  `<nav aria-label="Main"><a href="/" style="font-weight:900;font-size:1.5rem;color:#111827;text-decoration:none">${SITE_NAME}</a> · <a href="/shop">Shop</a> · <a href="/blog">Blog</a> · <a href="/about">About</a> · <a href="/contact">Contact</a></nav>` +
  body +
  `</div>`;

const productUrl = (p) => `${SITE_URL}/product/${encodeURIComponent(p.slug)}`;
const productImage = (p) => p.galleries?.[0]?.mediaAsset?.publicUrl || null;
const productPrice = (p) => {
  const v = (p.variants ?? []).find((x) => x?.isActive !== false) ?? p.variants?.[0];
  const price = Number(v?.salePrice ?? v?.price);
  return Number.isFinite(price) && price > 0 ? price : null;
};

function productLinks(products, exclude) {
  const items = products
    .filter((p) => p.slug !== exclude)
    .map((p) => `<li><a href="/product/${encodeURIComponent(p.slug)}">${esc(p.name)}</a></li>`)
    .join("");
  return items ? `<ul>${items}</ul>` : "";
}

function renderProduct(shell, p, all) {
  const canonical = productUrl(p);
  const category = p.category?.name;
  const description = clip(p.shortDescription || p.description || `${p.name} from ${SITE_NAME}. Premium South African fragrance and body care, delivered to your door.`);
  const image = productImage(p);
  const price = productPrice(p);
  const related = all.filter((x) => x.slug !== p.slug && category && x.category?.name === category);
  const others = all.filter((x) => x.slug !== p.slug && !related.includes(x));
  const paragraphs = String(p.description || "")
    .split(/\n+/)
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => `<p>${esc(t)}</p>`)
    .join("");
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: `${SITE_URL}/` },
      { "@type": "ListItem", position: 2, name: "Shop", item: `${SITE_URL}/shop` },
      { "@type": "ListItem", position: 3, name: p.name, item: canonical },
    ],
  };
  const body = wrap(
    `<p><a href="/">Home</a> › <a href="/shop">Shop</a>${category ? ` › ${esc(category)}` : ""}</p>` +
      `<main><h1>${esc(p.name)}</h1>` +
      (image ? `<img src="${esc(image)}" alt="${esc(p.name)}" width="480" height="480" style="max-width:100%;height:auto" />` : "") +
      (price ? `<p><strong>R${price.toFixed(2)}</strong></p>` : "") +
      paragraphs +
      (related.length ? `<h2>More ${esc(category)}</h2>${productLinks(related, p.slug)}` : "") +
      (others.length ? `<h2>Explore the Dear Body range</h2>${productLinks(others, p.slug)}` : "") +
      `</main>`,
    `/product/${p.slug}`,
  );
  return setRoot(setHead(shell, { title: `${p.name} | ${SITE_NAME}`, description, canonical, image, ogType: "product", jsonLd }), body);
}

function blogText(block) {
  if (!block) return "";
  if (block.type === "heading2" || block.type === "heading") return `<h2>${esc(block.text)}</h2>`;
  if (block.type === "heading3") return `<h3>${esc(block.text)}</h3>`;
  if (block.type === "list" && Array.isArray(block.items)) return `<ul>${block.items.map((i) => `<li>${esc(typeof i === "string" ? i : i?.text)}</li>`).join("")}</ul>`;
  if (typeof block.text === "string" && block.text.trim()) return `<p>${esc(block.text)}</p>`;
  return "";
}

function renderArticle(shell, a, articles, products) {
  const canonical = a.canonicalUrl || `${SITE_URL}/blog/${encodeURIComponent(a.slug)}`;
  const firstPara = (Array.isArray(a.body) ? a.body : []).find((b) => b?.type === "paragraph")?.text;
  const description = clip(a.metaDescription || a.excerpt || firstPara || a.title);
  const image = a.ogImageUrl || a.heroImageUrl || null;
  const linkedProducts = (a.products ?? []).map((x) => x?.product ?? x).filter((x) => x?.slug && x?.name);
  const body = wrap(
    `<p><a href="/">Home</a> › <a href="/blog">Blog</a></p>` +
      `<main><article><h1>${esc(a.title)}</h1>` +
      (a.author?.name ? `<p>By ${esc(a.author.name)}</p>` : "") +
      (Array.isArray(a.body) ? a.body.map(blogText).join("") : "") +
      `</article>` +
      (linkedProducts.length ? `<h2>Products in this article</h2>${productLinks(linkedProducts)}` : "") +
      `<h2>More from the blog</h2><ul>${articles
        .filter((x) => x.slug !== a.slug)
        .map((x) => `<li><a href="/blog/${encodeURIComponent(x.slug)}">${esc(x.title)}</a></li>`)
        .join("")}</ul>` +
      `<h2>Shop Dear Body</h2>${productLinks(products.slice(0, 24))}` +
      `</main>`,
    `/blog/${a.slug}`,
  );
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: a.title,
    description,
    mainEntityOfPage: canonical,
    ...(image ? { image } : {}),
    ...(a.publishedAt ? { datePublished: a.publishedAt } : {}),
    ...(a.updatedAt ? { dateModified: a.updatedAt } : {}),
    ...(a.author?.name ? { author: { "@type": "Person", name: a.author.name } } : {}),
    publisher: { "@type": "Organization", name: SITE_NAME, url: SITE_URL },
  };
  return setRoot(
    setHead(shell, { title: a.seoTitle || `${a.title} | ${SITE_NAME}`, description, canonical, image, ogType: "article", robots: a.metaRobots || undefined, jsonLd }),
    body,
  );
}

function renderShop(shell, products) {
  const canonical = `${SITE_URL}/shop`;
  const description = "Shop Dear Body's range of Eau de Parfum, fragrance mists, deodorants, hand creams, body creams and body lotions. Premium South African fragrance, delivered to your door.";
  const byCategory = new Map();
  for (const p of products) {
    const c = p.category?.name || "More products";
    if (!byCategory.has(c)) byCategory.set(c, []);
    byCategory.get(c).push(p);
  }
  const sections = [...byCategory.entries()].map(([c, list]) => `<h2>${esc(c)}</h2>${productLinks(list)}`).join("");
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: `Shop All Products | ${SITE_NAME}`,
    description,
    url: canonical,
    isPartOf: { "@type": "WebSite", name: SITE_NAME, url: SITE_URL },
  };
  const body = wrap(`<main><h1>Shop All Products</h1><p>${esc(description)}</p>${sections}</main>`, "/shop");
  return setRoot(setHead(shell, { title: `Shop All Products | ${SITE_NAME}`, description, canonical, jsonLd }), body);
}

async function write(route, html) {
  const dir = path.join(distDir, route);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, "index.html"), html, "utf-8");
}

async function main() {
  const shell = await readFile(path.join(distDir, "index.html"), "utf-8");
  const [productsRes, articlesRes] = await Promise.allSettled([fetchProducts(), fetchArticles()]);
  const products = productsRes.status === "fulfilled" ? productsRes.value : [];
  const articles = articlesRes.status === "fulfilled" ? articlesRes.value : [];
  if (productsRes.status === "rejected") console.warn("[prerender-seo] products skipped:", productsRes.reason?.message);
  if (articlesRes.status === "rejected") console.warn("[prerender-seo] blog skipped:", articlesRes.reason?.message);

  let count = 0;
  for (const p of products) {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(p.slug)) continue;
    await write(`product/${p.slug}`, renderProduct(shell, p, products));
    count++;
  }
  for (const a of articles) {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(a.slug)) continue;
    await write(`blog/${a.slug}`, renderArticle(shell, a, articles, products));
    count++;
  }
  if (products.length) {
    await write("shop", renderShop(shell, products));
    count++;
  }
  console.log(`[prerender-seo] wrote ${count} pages (${products.length} products, ${articles.length} articles)`);
}

main().catch((err) => {
  console.warn("[prerender-seo] skipped:", err?.message ?? err);
});
