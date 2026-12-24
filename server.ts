import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import {
  CATEGORIES,
  FREE_SHIPPING_THRESHOLD,
  HERO_IMAGE_URL,
  SEED_PRODUCTS,
  STANDARD_SHIPPING_FEE,
} from './src/data/seedCatalog.ts';

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

app.use(express.json({ limit: '1mb' }));

const MODEL_NAME = 'gemini-helium';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function handleApiError(res: Response, error: unknown, fallbackMessage: string) {
  const message = error instanceof Error ? error.message : String(error);
  console.error('[AI Route Error]:', message);

  if (message.includes('GEMINI_API_KEY is not configured')) {
    return res.status(503).json({
      error: 'Yapay zeka servisi henüz yapılandırılmadı. Lütfen Settings > Secrets panelinden API anahtarını kontrol edin.',
    });
  }
  if (message.includes('429') || message.includes('RESOURCE_EXHAUSTED')) {
    return res.status(429).json({
      error: 'Yapay zeka istek sınırına ulaşıldı. Lütfen biraz bekleyip tekrar deneyin.',
    });
  }
  if (message.includes('403') || message.includes('PERMISSION_DENIED') || message.includes('API_KEY_INVALID')) {
    return res.status(403).json({
      error: 'API anahtarı doğrulanamadı. Lütfen Settings > Secrets panelinden anahtarı kontrol edin.',
    });
  }
  return res.status(500).json({ error: fallbackMessage });
}

interface CatalogItemInput {
  id: string;
  title: string;
  category: string;
  price: number;
  stock: number;
  description: string;
  material: string;
  dimensions: string;
  variants?: string[];
}

function sanitizeCatalog(raw: unknown): CatalogItemInput[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 40).map((item) => {
    const obj = item as Record<string, unknown>;
    return {
      id: String(obj.id ?? '').slice(0, 128),
      title: String(obj.title ?? '').slice(0, 120),
      category: String(obj.category ?? '').slice(0, 40),
      price: Number(obj.price) || 0,
      stock: Number(obj.stock) || 0,
      description: String(obj.description ?? '').slice(0, 500),
      material: String(obj.material ?? '').slice(0, 160),
      dimensions: String(obj.dimensions ?? '').slice(0, 100),
      variants: Array.isArray(obj.variants) ? obj.variants.slice(0, 8).map((v) => String(v).slice(0, 60)) : [],
    };
  });
}

// 1. AI Shopping Advisor Chat
app.post('/api/ai/chat', async (req: Request, res: Response) => {
  try {
    const message = String(req.body?.message ?? '').trim().slice(0, 800);
    if (!message) {
      return res.status(400).json({ error: 'Lütfen bir soru veya ihtiyaç yazın.' });
    }

    const catalog = sanitizeCatalog(req.body?.catalog);
    const history: { role: string; text: string }[] = Array.isArray(req.body?.history)
      ? req.body.history.slice(-6).map((h: Record<string, unknown>) => ({
          role: h.role === 'assistant' ? 'Danışman' : 'Müşteri',
          text: String(h.text ?? '').slice(0, 600),
        }))
      : [];

    const ai = getAiClient();

    const catalogText =
      catalog.length > 0
        ? catalog
            .map(
              (p) =>
                `- ID: ${p.id} | Ad: ${p.title} | Kategori: ${p.category} | Fiyat: ${p.price} TL | Stok: ${p.stock} | Malzeme: ${p.material} | Boyut: ${p.dimensions} | Açıklama: ${p.description}`,
            )
            .join('\n')
        : 'Katalogda şu an ürün bulunmuyor.';

    const historyText =
      history.length > 0
        ? history.map((h) => `${h.role}: ${h.text}`).join('\n')
        : 'Yeni görüşme başlıyor.';

    const interaction = await ai.interactions.create({
      model: MODEL_NAME,
      store: false,
      generation_config: { thinking_level: 'low' },
      system_instruction:
        'Sen rizemarket.net adlı Rize yöresel ürünler ve hediyelik eşya mağazasının samimi, bilgili alışveriş danışmanısın. ' +
        'Her zaman sıcak, sade ve güven veren Türkçe kullan. ' +
        'Önerilerini YALNIZCA aşağıda verilen gerçek katalog ürünlerine dayandır; katalogda olmayan ürün uydurma. ' +
        'Müşterinin kahvaltı sofrası, mıhlama/kuymak, çay keyfi, bütçe veya hediye ihtiyacına göre en uygun 1 ila 3 ürünü ID’leri ile seç ve neden uyduğunu kısaca açıkla. ' +
        'Yanıtını en fazla 140 kelime tut.',
      input: `Mevcut Katalog:\n${catalogText}\n\nGeçmiş Konuşma:\n${historyText}\n\nMüşterinin Yeni Mesajı: ${message}`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            reply: {
              type: 'string',
              description: 'Müşteriye doğrudan verilecek sade ve açıklayıcı Türkçe yanıt.',
            },
            recommendedProductIds: {
              type: 'array',
              items: { type: 'string' },
              description: 'Katalogdan önerilen ürünlerin tam ID listesi (en fazla 3).',
            },
            followUpSuggestions: {
              type: 'array',
              items: { type: 'string' },
              description: 'Kullanıcının tıklayabileceği 2-3 kısa takip sorusu.',
            },
          },
          required: ['reply', 'recommendedProductIds', 'followUpSuggestions'],
        },
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      return res.status(502).json({ error: 'Yapay zekadan boş yanıt alındı.' });
    }

    const parsed = JSON.parse(rawText);
    const validIds = new Set(catalog.map((p) => p.id));
    const filteredIds = Array.isArray(parsed.recommendedProductIds)
      ? parsed.recommendedProductIds.filter((id: string) => validIds.has(id)).slice(0, 3)
      : [];

    return res.json({
      reply: String(parsed.reply ?? ''),
      recommendedProductIds: filteredIds,
      followUpSuggestions: Array.isArray(parsed.followUpSuggestions)
        ? parsed.followUpSuggestions.slice(0, 3).map((s: unknown) => String(s))
        : [],
    });
  } catch (error) {
    return handleApiError(res, error, 'Alışveriş danışmanından yanıt alınırken bir hata oluştu.');
  }
});

// 2. Smart Natural-Language Search
app.post('/api/ai/search', async (req: Request, res: Response) => {
  try {
    const queryText = String(req.body?.query ?? '').trim().slice(0, 300);
    if (!queryText) {
      return res.status(400).json({ error: 'Arama ifadesi boş olamaz.' });
    }

    const catalog = sanitizeCatalog(req.body?.catalog);
    if (catalog.length === 0) {
      return res.json({ matchedProductIds: [], explanation: 'Katalogda eşleştirilecek ürün bulunmuyor.', inferredCategory: 'Tümü' });
    }

    const ai = getAiClient();
    const catalogText = catalog
      .map((p) => `ID: ${p.id} | ${p.title} | ${p.category} | ${p.price} TL | ${p.material} | ${p.description}`)
      .join('\n');

    const interaction = await ai.interactions.create({
      model: MODEL_NAME,
      store: false,
      generation_config: { thinking_level: 'minimal' },
      system_instruction:
        'Bir e-ticaret akıllı arama motorusun. Kullanıcının Türkçe doğal dil sorgusunu analiz et ve yalnızca sağlanan katalogdan en alakalı ürünlerin ID’lerini önem sırasına göre döndür. ' +
        'Eğer bütçe sınırı belirtilmişse fiyata dikkat et. Açıklama en fazla 1 kısa Türkçe cümle olsun.',
      input: `Kullanıcı araması: "${queryText}"\n\nKatalog:\n${catalogText}`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            matchedProductIds: {
              type: 'array',
              items: { type: 'string' },
            },
            explanation: { type: 'string' },
            inferredCategory: {
              type: 'string',
              enum: ['Tümü', 'Bal & Kahvaltılık', 'Peynir & Tereyağı', 'Rize Çayı', 'Hediyelik Eşya'],
            },
          },
          required: ['matchedProductIds', 'explanation', 'inferredCategory'],
        },
      },
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || '{}');
    const validIds = new Set(catalog.map((p) => p.id));
    return res.json({
      matchedProductIds: Array.isArray(parsed.matchedProductIds)
        ? parsed.matchedProductIds.filter((id: string) => validIds.has(id))
        : [],
      explanation: String(parsed.explanation ?? ''),
      inferredCategory: String(parsed.inferredCategory ?? 'Tümü'),
    });
  } catch (error) {
    return handleApiError(res, error, 'Akıllı arama sırasında bir hata oluştu.');
  }
});

// 3. Admin AI Product Listing Generator
app.post('/api/ai/generate-listing', async (req: Request, res: Response) => {
  try {
    const idea = String(req.body?.idea ?? '').trim().slice(0, 400);
    const targetCategory = String(req.body?.targetCategory ?? '').trim().slice(0, 40);
    if (!idea) {
      return res.status(400).json({ error: 'Lütfen kısa bir ürün fikri girin.' });
    }

    const ai = getAiClient();
    const interaction = await ai.interactions.create({
      model: MODEL_NAME,
      store: false,
      generation_config: { thinking_level: 'low' },
      system_instruction:
        'Sen rizemarket.net Rize yöresel ürünler mağazasının ürün sorumlususun. Verilen kısa fikirden doğal, samimi ve güven veren Türkçe bir e-ticaret ürün kartı oluştur. ' +
        'SKU yalnızca harf, rakam ve tire içersin (ör. KCKR-BAL-07). Fiyat gerçekçi TRY cinsinden tam sayı olsun. ' +
        'badge alanı isteğe bağlı ve kısa (ör. "Yeni Hasat", "El Yapımı" veya boş string "").',
      input: `Ürün fikri: ${idea}${targetCategory ? `\nTercih edilen kategori: ${targetCategory}` : ''}`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            category: {
              type: 'string',
              enum: ['Bal & Kahvaltılık', 'Peynir & Tereyağı', 'Rize Çayı', 'Hediyelik Eşya'],
            },
            sku: { type: 'string' },
            price: { type: 'integer' },
            description: { type: 'string' },
            material: { type: 'string' },
            dimensions: { type: 'string' },
            badge: { type: 'string' },
            variants: { type: 'array', items: { type: 'string' } },
          },
          required: ['title', 'category', 'sku', 'price', 'description', 'material', 'dimensions', 'badge', 'variants'],
        },
      },
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || '{}');
    return res.json(parsed);
  } catch (error) {
    return handleApiError(res, error, 'Ürün içeriği oluşturulurken bir hata oluştu.');
  }
});

// 4. Product Detail Room & Styling Advice
app.post('/api/ai/room-advice', async (req: Request, res: Response) => {
  try {
    const product = req.body?.product as Record<string, unknown> | undefined;
    const roomContext = String(req.body?.roomContext ?? '').trim().slice(0, 300);
    if (!product?.title) {
      return res.status(400).json({ error: 'Ürün bilgisi eksik.' });
    }

    const ai = getAiClient();
    const interaction = await ai.interactions.create({
      model: MODEL_NAME,
      store: false,
      generation_config: { thinking_level: 'low' },
      system_instruction:
        'Rize mutfağı ve Karadeniz el sanatları konusunda bilgili bir rehbersin. Müşterinin ilgilendiği ürün için tüketim/kullanım veya sunum önerisi, saklama/bakım ipucu ve yanında iyi gidecek yöresel eşleşmeleri sade Türkçe ile sun.',
      input: `Ürün: ${String(product.title).slice(0, 120)} (${String(product.category ?? '').slice(0, 40)})\nİçerik / Malzeme: ${String(product.material ?? '').slice(0, 160)}\nGramaj / Ölçüler: ${String(product.dimensions ?? '').slice(0, 120)}\nKullanıcının notu: ${roomContext || 'Kahvaltı sofrası veya hediye sepeti'}`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            placementAdvice: { type: 'string' },
            lightingOrCareTip: { type: 'string' },
            pairingSuggestions: { type: 'array', items: { type: 'string' } },
          },
          required: ['placementAdvice', 'lightingOrCareTip', 'pairingSuggestions'],
        },
      },
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || '{}');
    return res.json(parsed);
  } catch (error) {
    return handleApiError(res, error, 'Mekan önerisi alınırken bir hata oluştu.');
  }
});

// 5. Admin Merchandising Insights
app.post('/api/ai/insights', async (req: Request, res: Response) => {
  try {
    const catalog = sanitizeCatalog(req.body?.catalog);
    const ordersCount = Number(req.body?.ordersCount) || 0;
    const totalRevenue = Number(req.body?.totalRevenue) || 0;

    const ai = getAiClient();
    const summaryText = catalog
      .map((p) => `${p.title} (${p.category}): ${p.price} TL, Stok: ${p.stock}`)
      .join('\n');

    const interaction = await ai.interactions.create({
      model: MODEL_NAME,
      store: false,
      generation_config: { thinking_level: 'low' },
      system_instruction:
        'Sen bir e-ticaret operasyon ve mağaza danışmanısın. Verilen gerçek stok ve sipariş özetine göre 3 somut, uygulanabilir Türkçe öneri üret. Sayı uydurma, sadece verilen veriye dayan.',
      input: `Toplam Sipariş Sayısı: ${ordersCount}\nToplam Ciro: ${totalRevenue} TL\nÜrünler:\n${summaryText || 'Henüz ürün yok.'}`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            headline: { type: 'string' },
            insights: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  detail: { type: 'string' },
                  priority: { type: 'string', enum: ['Yüksek', 'Orta', 'Düşük'] },
                },
                required: ['title', 'detail', 'priority'],
              },
            },
          },
          required: ['headline', 'insights'],
        },
      },
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || '{}');
    return res.json(parsed);
  } catch (error) {
    return handleApiError(res, error, 'Mağaza analizi oluşturulurken bir hata oluştu.');
  }
});

// ---- SEO & AI Crawler Endpoints (/robots.txt, /sitemap.xml, /llms.txt, /llms-full.txt) ----
const PRIVATE_ROUTES = ['/sepet', '/siparisler', '/hesabim', '/yonetim'];

function getBaseUrl(req: Request): string {
  const configured = process.env.APP_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, '');
  }
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim();
  const proto = forwardedProto || req.protocol || 'https';
  const forwardedHost = String(req.headers['x-forwarded-host'] || '')
    .split(',')[0]
    .trim();
  const host = forwardedHost || req.get('host');
  if (host) {
    return `${proto}://${host}`.replace(/\/+$/, '');
  }
  return 'https://rizemarket.net';
}

function toAbsoluteUrl(baseUrl: string, maybeRelative: string): string {
  if (!maybeRelative) return `${baseUrl}${HERO_IMAGE_URL}`;
  if (/^https?:\/\//i.test(maybeRelative)) return maybeRelative;
  return `${baseUrl}${maybeRelative.startsWith('/') ? '' : '/'}${maybeRelative}`;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJsonLd(payload: unknown): string {
  return JSON.stringify(payload)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
}

function formatPriceTRY(price: number): string {
  return `${new Intl.NumberFormat('tr-TR').format(price)} TL`;
}

app.get('/robots.txt', (req: Request, res: Response) => {
  const baseUrl = getBaseUrl(req);
  const bots = [
    'Googlebot',
    'Google-Extended',
    'Bingbot',
    'OAI-SearchBot',
    'GPTBot',
    'ChatGPT-User',
    'ClaudeBot',
    'anthropic-ai',
    'PerplexityBot',
    'Applebot',
    'Applebot-Extended',
    'DuckAssistBot',
    '*',
  ];

  const lines: string[] = [];
  for (const bot of bots) {
    lines.push(`User-agent: ${bot}`);
    lines.push('Allow: /');
    lines.push('Disallow: /api/');
    for (const priv of PRIVATE_ROUTES) {
      lines.push(`Disallow: ${priv}`);
    }
    lines.push('');
  }
  lines.push(`Sitemap: ${baseUrl}/sitemap.xml`);
  lines.push(`# AI context: ${baseUrl}/llms.txt`);
  lines.push(`# Full catalog context: ${baseUrl}/llms-full.txt`);

  res.type('text/plain; charset=utf-8').send(lines.join('\n'));
});

app.get('/sitemap.xml', (req: Request, res: Response) => {
  const baseUrl = getBaseUrl(req);
  const lastmod = new Date().toISOString().slice(0, 10);
  const activeProducts = SEED_PRODUCTS.filter((p) => p.active);

  const staticEntries: { loc: string; changefreq: string; priority: string }[] = [
    { loc: `${baseUrl}/`, changefreq: 'daily', priority: '1.0' },
    { loc: `${baseUrl}/urunler`, changefreq: 'daily', priority: '0.9' },
    ...CATEGORIES.filter((c) => c !== 'Tümü').map((cat) => ({
      loc: `${baseUrl}/urunler?kategori=${encodeURIComponent(cat)}`,
      changefreq: 'weekly',
      priority: '0.8',
    })),
    { loc: `${baseUrl}/danisman`, changefreq: 'weekly', priority: '0.7' },
    { loc: `${baseUrl}/hakkimizda`, changefreq: 'monthly', priority: '0.6' },
  ];

  const urlNodes: string[] = [];

  for (const entry of staticEntries) {
    urlNodes.push(
      [
        '  <url>',
        `    <loc>${escapeXml(entry.loc)}</loc>`,
        `    <lastmod>${lastmod}</lastmod>`,
        `    <changefreq>${entry.changefreq}</changefreq>`,
        `    <priority>${entry.priority}</priority>`,
        '  </url>',
      ].join('\n'),
    );
  }

  for (const product of activeProducts) {
    const productUrl = `${baseUrl}/urun/${encodeURIComponent(product.id)}`;
    const imageUrl = toAbsoluteUrl(baseUrl, product.imageUrl);
    urlNodes.push(
      [
        '  <url>',
        `    <loc>${escapeXml(productUrl)}</loc>`,
        `    <lastmod>${lastmod}</lastmod>`,
        '    <changefreq>weekly</changefreq>',
        '    <priority>0.85</priority>',
        '    <image:image>',
        `      <image:loc>${escapeXml(imageUrl)}</image:loc>`,
        `      <image:title>${escapeXml(product.title)}</image:title>`,
        '    </image:image>',
        '  </url>',
      ].join('\n'),
    );
  }

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
    ...urlNodes,
    '</urlset>',
  ].join('\n');

  res.type('application/xml; charset=utf-8').send(xml);
});

app.get('/llms.txt', (req: Request, res: Response) => {
  const baseUrl = getBaseUrl(req);
  const activeProducts = SEED_PRODUCTS.filter((p) => p.active);
  const categories = CATEGORIES.filter((c) => c !== 'Tümü');

  const lines: string[] = [
    '# rizemarket.net',
    '',
    '> rizemarket.net, Rize ve Karadeniz yaylalarından doğrudan temin edilen katkısız yöresel ürünleri (Anzer balı, kestane balı, Rize kavurması, yayık köy tereyağı, kolot peyniri, ilk hasat Rize çayı ve Rize bezi hediyelikler) soğuk zincir güvencesiyle Türkiye geneline ulaştıran çevrimiçi mağazadır.',
    '',
    '## Temel Bilgiler',
    `- Web sitesi: ${baseUrl}/`,
    '- Konum: Merkez, Rize, Türkiye',
    '- Para birimi: TRY (₺)',
    `- Ücretsiz kargo sınırı: ${formatPriceTRY(FREE_SHIPPING_THRESHOLD)} ve üzeri siparişlerde ücretsiz kargo`,
    `- Standart kargo ücreti: ${formatPriceTRY(STANDARD_SHIPPING_FEE)}`,
    '- Soğuk zincir: Peynir, tereyağı ve süt ürünleri özel termal kutuda buz akülü olarak gönderilir.',
    '- Ödeme yöntemleri: 256-bit SSL güvenli kredi kartı veya kapıda ödeme.',
    '- İade politikası: 14 gün içinde yasal iade hakkı.',
    '',
    '## Önemli Sayfalar',
    `- [Ana Sayfa](${baseUrl}/): Mağaza vitrini ve öne çıkan Rize yöresel ürünleri`,
    `- [Tüm Ürünler](${baseUrl}/urunler): Kategori, fiyat ve stok filtreli ürün kataloğu`,
    ...categories.map(
      (cat) => `- [${cat}](${baseUrl}/urunler?kategori=${encodeURIComponent(cat)})`,
    ),
    `- [Alışveriş Danışmanı](${baseUrl}/danisman): Kahvaltı sofrası, mıhlama ve hediye sepeti öneri aracı`,
    `- [Hikâyemiz](${baseUrl}/hakkimizda): Üretici iş birlikleri ve soğuk zincir güvence süreci`,
    `- [Detaylı Katalog](${baseUrl}/llms-full.txt): Tüm ürün açıklamaları, içerikleri, gramajları ve SSS`,
    '',
    `## Ürün Kataloğu (${activeProducts.length} Ürün)`,
  ];

  for (const cat of categories) {
    lines.push('');
    lines.push(`### ${cat}`);
    for (const p of activeProducts.filter((item) => item.category === cat)) {
      lines.push(
        `- [${p.title}](${baseUrl}/urun/${encodeURIComponent(p.id)}): ${formatPriceTRY(p.price)} | SKU: ${p.sku} | ${p.dimensions} | Stok: ${p.stock > 0 ? 'Stokta' : 'Tükendi'}`,
      );
    }
  }

  res.type('text/plain; charset=utf-8').send(lines.join('\n'));
});

app.get('/llms-full.txt', (req: Request, res: Response) => {
  const baseUrl = getBaseUrl(req);
  const activeProducts = SEED_PRODUCTS.filter((p) => p.active);
  const categories = CATEGORIES.filter((c) => c !== 'Tümü');

  const lines: string[] = [
    '# rizemarket.net — Detaylı Ürün Kataloğu ve Mağaza Rehberi',
    '',
    'Bu doküman arama motorları ve yapay zeka asistanlarının rizemarket.net ürün kataloğunu doğru ve eksiksiz alıntılayabilmesi için hazırlanmıştır.',
    '',
    '## Sıkça Sorulan Sorular',
    `- **Ücretsiz kargo sınırı nedir?** ${formatPriceTRY(FREE_SHIPPING_THRESHOLD)} ve üzeri tüm siparişlerde Türkiye geneline ücretsiz kargo uygulanır; altındaki siparişlerde standart kargo ücreti ${formatPriceTRY(STANDARD_SHIPPING_FEE)}’dir.`,
    '- **Peynir ve tereyağı nasıl gönderiliyor?** Süt ürünleri özel ısı yalıtımlı termal kutuda buz akülü soğuk zincir paketleme ile tazeliğini koruyarak kargolanır.',
    '- **Ürünler Rize menşeli ve doğal mı?** Evet. Bal, çay, peynir, tereyağı, kavurma ve Feretiko (Rize bezi) hediyeliklerin tamamı Rize ve yüksek yayla üreticilerinden katkısız olarak temin edilir.',
    '- **Hangi ödeme yöntemleri geçerli?** 256-bit SSL şifreleme ile güvenli kredi kartı ve kapıda ödeme desteklenir.',
    '',
    `## Tüm Ürünler (${activeProducts.length} Aktif Ürün)`,
  ];

  for (const cat of categories) {
    lines.push('');
    lines.push(`### Kategori: ${cat}`);
    for (const p of activeProducts.filter((item) => item.category === cat)) {
      lines.push('');
      lines.push(`#### ${p.title}`);
      lines.push(`- URL: ${baseUrl}/urun/${encodeURIComponent(p.id)}`);
      lines.push(`- SKU: ${p.sku}`);
      lines.push(`- Fiyat: ${formatPriceTRY(p.price)} (KDV dahil)`);
      lines.push(`- Stok Durumu: ${p.stock > 0 ? `Stokta (${p.stock} adet)` : 'Tükendi'}`);
      lines.push(`- İçerik / Malzeme: ${p.material}`);
      lines.push(`- Gramaj / Ölçü: ${p.dimensions}`);
      lines.push(`- Seçenekler: ${p.variants.join(', ')}`);
      if (p.badge) {
        lines.push(`- Etiket: ${p.badge}`);
      }
      lines.push(`- Açıklama: ${p.description}`);
    }
  }

  res.type('text/plain; charset=utf-8').send(lines.join('\n'));
});

function replaceTag(html: string, pattern: RegExp, replacement: string): string {
  return pattern.test(html) ? html.replace(pattern, replacement) : html;
}

function injectRouteSeo(html: string, req: Request): string {
  const baseUrl = getBaseUrl(req);
  const cleanPath = (req.path || '/').replace(/\/+$/, '') || '/';
  const rawCat = typeof req.query.kategori === 'string' ? req.query.kategori : '';
  const validCats = CATEGORIES.filter((c) => c !== 'Tümü') as readonly string[];
  const selectedCategory = validCats.includes(rawCat) ? rawCat : '';

  let title = 'rizemarket.net – Rize Yöresel Ürünler, Bal, Peynir ve Çay';
  let description =
    'rizemarket.net ile Rize yaylalarından katkısız Anzer balı, yayık köy tereyağı, kolot peyniri, ilk hasat çay ve hediyelikler soğuk zincirle kapınızda.';
  let canonical = `${baseUrl}${cleanPath === '/' ? '/' : cleanPath}`;
  let ogType = 'website';
  let image = toAbsoluteUrl(baseUrl, HERO_IMAGE_URL);
  let robots =
    'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';
  let dynamicJsonLd: Record<string, unknown> | null = null;

  if (PRIVATE_ROUTES.includes(cleanPath)) {
    robots = 'noindex, nofollow';
    if (cleanPath === '/sepet') title = 'Sepetim | rizemarket.net';
    if (cleanPath === '/siparisler') title = 'Siparişlerim | rizemarket.net';
    if (cleanPath === '/hesabim') title = 'Hesabım | rizemarket.net';
    if (cleanPath === '/yonetim') title = 'Mağaza Yönetimi | rizemarket.net';
  } else if (cleanPath.startsWith('/urun/')) {
    const productId = decodeURIComponent(cleanPath.slice('/urun/'.length));
    const product = SEED_PRODUCTS.find((p) => p.id === productId);
    if (product) {
      title = `${product.title} | rizemarket.net`;
      description = product.description.slice(0, 158);
      canonical = `${baseUrl}/urun/${encodeURIComponent(product.id)}`;
      ogType = 'product';
      image = toAbsoluteUrl(baseUrl, product.imageUrl);
      const shippingFee =
        product.price >= FREE_SHIPPING_THRESHOLD ? 0 : STANDARD_SHIPPING_FEE;
      dynamicJsonLd = {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'Product',
            name: product.title,
            sku: product.sku,
            description: product.description,
            category: product.category,
            material: product.material,
            image: [image],
            brand: { '@type': 'Brand', name: 'rizemarket.net' },
            offers: {
              '@type': 'Offer',
              url: canonical,
              priceCurrency: 'TRY',
              price: product.price,
              availability:
                product.stock > 0
                  ? 'https://schema.org/InStock'
                  : 'https://schema.org/OutOfStock',
              itemCondition: 'https://schema.org/NewCondition',
              seller: { '@type': 'Organization', name: 'rizemarket.net' },
              shippingDetails: {
                '@type': 'OfferShippingDetails',
                shippingRate: {
                  '@type': 'MonetaryAmount',
                  value: shippingFee,
                  currency: 'TRY',
                },
                shippingDestination: {
                  '@type': 'DefinedRegion',
                  addressCountry: 'TR',
                },
              },
            },
          },
          {
            '@type': 'BreadcrumbList',
            itemListElement: [
              { '@type': 'ListItem', position: 1, name: 'Ana Sayfa', item: `${baseUrl}/` },
              {
                '@type': 'ListItem',
                position: 2,
                name: product.category,
                item: `${baseUrl}/urunler?kategori=${encodeURIComponent(product.category)}`,
              },
              { '@type': 'ListItem', position: 3, name: product.title, item: canonical },
            ],
          },
        ],
      };
    }
  } else if (cleanPath === '/urunler') {
    const label = selectedCategory || 'Tüm Rize Yöresel Ürünleri';
    title = `${label} | rizemarket.net`;
    description = selectedCategory
      ? `${selectedCategory} kategorisindeki doğal ve katkısız Rize ürünlerini karşılaştırın, ₺1.500+ ücretsiz kargo avantajıyla sipariş verin.`
      : 'Rize yaylalarından 30’dan fazla hakiki yöresel ürünü kategori, fiyat ve kargo avantajına göre filtreleyin ve güvenle sipariş verin.';
    canonical = selectedCategory
      ? `${baseUrl}/urunler?kategori=${encodeURIComponent(selectedCategory)}`
      : `${baseUrl}/urunler`;
    const listed = SEED_PRODUCTS.filter(
      (p) => p.active && (!selectedCategory || p.category === selectedCategory),
    ).slice(0, 20);
    dynamicJsonLd = {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'CollectionPage',
          name: label,
          description,
          url: canonical,
          mainEntity: {
            '@type': 'ItemList',
            numberOfItems: listed.length,
            itemListElement: listed.map((p, idx) => ({
              '@type': 'ListItem',
              position: idx + 1,
              url: `${baseUrl}/urun/${encodeURIComponent(p.id)}`,
              name: p.title,
            })),
          },
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Ana Sayfa', item: `${baseUrl}/` },
            { '@type': 'ListItem', position: 2, name: 'Ürünler', item: `${baseUrl}/urunler` },
            ...(selectedCategory
              ? [{ '@type': 'ListItem', position: 3, name: selectedCategory, item: canonical }]
              : []),
          ],
        },
      ],
    };
  } else if (cleanPath === '/danisman') {
    title = 'Alışveriş ve Hediye Sepeti Danışmanı | rizemarket.net';
    description =
      'Kahvaltı sofrası, mıhlama veya bütçenize uygun Rize yöresel ürünlerini ve hediye sepetlerini akıllı danışmanımızla saniyeler içinde seçin.';
  } else if (cleanPath === '/hakkimizda') {
    title = 'Hikâyemiz ve Yöresel Güvence | rizemarket.net';
    description =
      'Rize yaylalarından doğrudan sofranıza soğuk zincir güvencesi, %100 doğal üretim ilkelerimiz ve yerel üretici iş birliklerimiz.';
  }

  let output = html;
  output = replaceTag(output, /<title>[\s\S]*?<\/title>/i, `<title>${escapeHtmlAttr(title)}</title>`);
  output = replaceTag(
    output,
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="description" content="${escapeHtmlAttr(description)}" />`,
  );
  output = replaceTag(
    output,
    /<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="robots" content="${escapeHtmlAttr(robots)}" />`,
  );
  output = replaceTag(
    output,
    /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
    `<link rel="canonical" href="${escapeHtmlAttr(canonical)}" />`,
  );
  output = replaceTag(
    output,
    /<meta\s+property="og:type"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:type" content="${escapeHtmlAttr(ogType)}" />`,
  );
  output = replaceTag(
    output,
    /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:title" content="${escapeHtmlAttr(title)}" />`,
  );
  output = replaceTag(
    output,
    /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:description" content="${escapeHtmlAttr(description)}" />`,
  );
  output = replaceTag(
    output,
    /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:url" content="${escapeHtmlAttr(canonical)}" />`,
  );
  output = replaceTag(
    output,
    /<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:image" content="${escapeHtmlAttr(image)}" />`,
  );
  output = replaceTag(
    output,
    /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:title" content="${escapeHtmlAttr(title)}" />`,
  );
  output = replaceTag(
    output,
    /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:description" content="${escapeHtmlAttr(description)}" />`,
  );
  output = replaceTag(
    output,
    /<meta\s+name="twitter:image"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:image" content="${escapeHtmlAttr(image)}" />`,
  );

  if (dynamicJsonLd) {
    output = output.replace(
      '</head>',
      `  <script id="dynamic-seo-jsonld" type="application/ld+json">${safeJsonLd(dynamicJsonLd)}</script>\n  </head>`,
    );
  }

  return output;
}

async function startServer() {
  if (!isProduction) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath, { index: false }));
    app.get('*', (req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        const rawHtml = fs.readFileSync(indexFile, 'utf-8');
        res.type('text/html; charset=utf-8').send(injectRouteSeo(rawHtml, req));
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`rizemarket.net server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
