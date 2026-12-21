// Porta de apps/daemon/src/brands/kit-render.ts:1,50,166.
// The OD template is shipped locally so preview rendering never calls OD.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TEMPLATE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'templates', 'brand-kit.html');
const PAYLOAD_TOKEN = '__OD_BRAND_PAYLOAD__';
const FONTFACE_TOKEN = '__OD_BRAND_FONTFACE__';
const LANG_TOKEN = '__OD_BRAND_LANG__';
const TITLE_TOKEN = '__OD_BRAND_TITLE__';
let cachedTemplate;

const EN = {
  lang: 'en', title: 'Brand Kit', logo: 'Logo', typography: 'Typography', palette: 'Palette',
  voiceTone: 'Voice & tone', imageryLayout: 'Imagery & layout', images: 'Images',
  brandAssets: 'Brand assets', extracting: 'Extracting...', brandReady: 'Brand ready',
  draftSaved: 'Draft saved', extractionFailed: 'Extraction failed', stopExtraction: 'Stop extraction',
  lookingForLogo: 'Looking for a logo...', noLogoFound: 'No logo found', previewLogoAria: 'Preview logo',
  logoAlt: 'logo', previewHeroImageAria: 'Preview hero image', display: 'Display', body: 'Body',
  mono: 'Mono', noTypographyCaptured: 'No typography captured.',
  typographyFallbackNote: 'proprietary, shown via fallback', noPaletteCaptured: 'No palette captured.',
  noVoiceNotesCaptured: 'No voice notes captured.', use: 'Use', avoid: 'Avoid',
  layoutPosture: 'Layout posture', noImageryOrLayoutCaptured: 'No imagery or layout notes captured.',
  subjects: 'Subjects', treatment: 'Treatment', designSystem: 'Design system',
  designSystemDescription: 'Deterministic light / dark / compact tokens and a component kit derived from this one brand seed.',
  light: 'Light', dark: 'Dark', componentKitTitle: 'Component kit',
  assetsExtracting: 'Generated once extraction finishes - click any tile to preview the full page.',
  assetsReady: 'Click any tile to preview the full page; everything is colored from this one brand.',
  preview: 'Preview', viewAll: 'View all', noDescription: '',
};

const ZH_CN = {
  ...EN, lang: 'zh-CN', title: '品牌设计体系', logo: '标志', brandReady: '设计体系已就绪',
  draftSaved: '草稿已保存', extractionFailed: '提取失败',
};
const ZH_TW = {
  ...ZH_CN, lang: 'zh-TW', title: '品牌設計系統', logo: '標誌',
  brandReady: '設計系統已就緒', draftSaved: '草稿已儲存', extractionFailed: '擷取失敗',
};

const ASSET_DEFS = {
  en: [
    ['landing', 'Landing page', "Hero, features, CTA - the brand's web face"],
    ['deck', 'Pitch deck', '16:9 slides with keyboard navigation'],
    ['poster', 'Poster', 'Print-style key-art poster'],
    ['email', 'Email', 'Bulletproof table-layout HTML email'],
    ['newsletter', 'Newsletter', 'Multi-story email digest'],
    ['form', 'Form page', 'Signup / contact form, brand-styled'],
  ],
  'zh-CN': [
    ['landing', '落地页', 'Hero、功能区和 CTA - 品牌的网站门面'],
    ['deck', '演示文稿', '16:9 幻灯片，支持键盘导航'],
    ['poster', '海报', '印刷风关键视觉海报'],
    ['email', '邮件', '兼容性优先的表格布局 HTML 邮件'],
    ['newsletter', 'Newsletter', '多故事邮件摘要'],
    ['form', '表单页', '品牌化注册 / 联系表单'],
  ],
  'zh-TW': [
    ['landing', '落地頁', 'Hero、功能區和 CTA - 品牌的網站門面'],
    ['deck', '簡報', '16:9 投影片，支援鍵盤導覽'],
    ['poster', '海報', '印刷風關鍵視覺海報'],
    ['email', '郵件', '相容性優先的表格版 HTML 郵件'],
    ['newsletter', 'Newsletter', '多故事郵件摘要'],
    ['form', '表單頁', '品牌化註冊 / 聯絡表單'],
  ],
};

function normalizeLocale(locale) {
  const lower = typeof locale === 'string' ? locale.trim().toLowerCase() : '';
  if (['zh-tw', 'zh-hant', 'zh-hk', 'zh-mo'].includes(lower)) return 'zh-TW';
  if (['zh-cn', 'zh-hans', 'zh'].includes(lower)) return 'zh-CN';
  return 'en';
}

function loadTemplate() {
  if (!cachedTemplate) cachedTemplate = fs.readFileSync(TEMPLATE, 'utf8');
  return cachedTemplate;
}

function fileExists(file) {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

function brandHost(brand, fallback) {
  try {
    return brand.sourceUrl
      ? new URL(brand.sourceUrl).hostname.replace(/^www\./i, '')
      : fallback;
  } catch {
    return fallback;
  }
}

function projectSystem(projectDir) {
  if (!projectDir || !fileExists(path.join(projectDir, 'system', 'kit.html'))) return null;
  let tokens = null;
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(projectDir, 'system', 'tokens.default.json'), 'utf8'));
    const subset = {};
    for (const key of ['colorPrimary', 'colorPrimaryBg', 'colorPrimaryHover', 'colorPrimaryActive']) {
      if (typeof raw[key] === 'string') subset[key] = raw[key];
    }
    for (const key of ['fontSize', 'borderRadius']) {
      if (typeof raw[key] === 'number') subset[key] = raw[key];
    }
    if (subset.colorPrimary) tokens = subset;
  } catch {
    tokens = null;
  }
  return {
    kitHref: 'system/kit.html',
    kitDarkHref: fileExists(path.join(projectDir, 'system', 'kit.dark.html'))
      ? 'system/kit.dark.html' : null,
    themes: ['default', 'dark', 'compact'],
    tokens,
  };
}

function fontFaceCss(projectDir) {
  if (!projectDir) return '';
  let files = [];
  try {
    const manifest = JSON.parse(fs.readFileSync(
      path.join(projectDir, 'fonts', 'manifest.json'),
      'utf8',
    ));
    if (Array.isArray(manifest.files)) files = manifest.files;
  } catch {
    return '';
  }
  return files.map(font => [
    '@font-face {',
    `  font-family: "${String(font.family || '').replace(/"/g, '')}";`,
    `  src: url("fonts/${font.file}") format("${font.format}");`,
    `  font-weight: ${font.weight};`,
    `  font-style: ${font.style};`,
    ...(font.unicodeRange ? [`  unicode-range: ${font.unicodeRange};`] : []),
    '  font-display: swap;',
    '}',
  ].join('\n')).join('\n');
}

function kitCopy(locale) {
  return locale === 'zh-CN' ? ZH_CN : locale === 'zh-TW' ? ZH_TW : EN;
}

function renderBrandKit(brand, state, locale) {
  const copy = kitCopy(locale);
  const projectDir = state.projectsRoot && state.projectId
    ? path.join(state.projectsRoot, state.projectId)
    : null;
  const assets = ASSET_DEFS[locale].map(([kind, label, desc]) => {
    const href = `system/artifacts/${kind}.html`;
    return { kind, label, desc, href, available: Boolean(projectDir && fileExists(path.join(projectDir, href))) };
  });
  const payload = {
    status: brand.status || 'extracting',
    host: brandHost(brand, state.host || 'Brand'),
    brand,
    assets,
    system: projectSystem(projectDir),
    brandMd: projectDir && fileExists(path.join(projectDir, 'BRAND.md')) ? { href: 'BRAND.md' } : null,
    locale,
    copy,
  };
  const fontCss = fontFaceCss(projectDir);
  const json = JSON.stringify(payload)
    .replace(/<\//g, '<\\/')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  return loadTemplate()
    .split(PAYLOAD_TOKEN).join(json)
    .split(FONTFACE_TOKEN).join(fontCss)
    .split(LANG_TOKEN).join(locale)
    .split(TITLE_TOKEN).join(copy.title);
}

// Porta de apps/daemon/src/brands/kit-render.ts:166.
export function writeBrandKitPreview(brand, state = {}) {
  return renderBrandKit(brand, state, normalizeLocale(state.locale));
}
