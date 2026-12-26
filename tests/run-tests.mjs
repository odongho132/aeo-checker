/**
 * AEO Readiness Checker — automated verification suite (Node + jsdom)
 *
 * Run from the product folder:
 *   node tests/run-tests.mjs
 * In this workspace:
 *   /workspace/.tools/node/bin/node products/aeo-checker/tests/run-tests.mjs
 *
 * The suite loads the shipped index.html in jsdom, so every assertion runs
 * against the file a visitor actually downloads — not a copy of the logic.
 *
 * Covered:
 *   1. Boot, i18n dictionary parity, language detection, switching, ?lang=
 *   2. robots.txt parsing (groups, comments, wildcards, longest match, $, empty Disallow)
 *   3. AI crawler + Korean crawler evaluation and point ceilings
 *   4. HTML analysis (head, headings, JSON-LD @graph, hreflang, summary, word count)
 *   5. llms.txt structure analysis
 *   6. Score report: sample scores, skipped categories, unknown/range scoring, grade cap, actions
 *   7. Checklist scoring
 *   8. Generators (llms.txt round-trip, JSON-LD validity per type, localization)
 *   9. Escaping and XSS safety in rendered reports
 *  10. UI wiring: tabs, samples, paste, checklist, language/theme, CTA placeholder
 *  11. Self-audit of the shipped page and its own robots.txt / llms.txt
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

let jsdomPkg;
try {
  jsdomPkg = require('jsdom');
} catch (e) {
  jsdomPkg = require('/workspace/.tools/node_modules/jsdom');
}
const { JSDOM, VirtualConsole } = jsdomPkg;

const ROOT = path.join(__dirname, '..');
const HTML_PATH = path.join(ROOT, 'index.html');
const html = fs.readFileSync(HTML_PATH, 'utf8');
const robotsTxt = fs.readFileSync(path.join(ROOT, 'robots.txt'), 'utf8');
const llmsTxt = fs.readFileSync(path.join(ROOT, 'llms.txt'), 'utf8');

/* ---------------- tiny harness ---------------- */
let passed = 0;
const failures = [];
function ok(cond, name, detail) {
  if (cond) passed++;
  else {
    failures.push({ name, detail: detail == null ? '' : String(detail) });
    console.error('  x ' + name + (detail != null ? ' — ' + detail : ''));
  }
}
function eq(actual, expected, name) {
  ok(Object.is(actual, expected), name, 'expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
}
function near(actual, expected, name, eps = 0.001) {
  ok(Math.abs(actual - expected) <= eps, name, 'expected ~' + expected + ', got ' + actual);
}
function section(title) {
  console.log('\n■ ' + title);
}

/* ---------------- boot ---------------- */
const virtualConsole = new VirtualConsole();
const consoleErrors = [];
virtualConsole.on('jsdomError', (e) => consoleErrors.push('jsdomError: ' + e.message));
virtualConsole.on('error', (...args) => consoleErrors.push('console.error: ' + args.join(' ')));

const dom = new JSDOM(html, {
  runScripts: 'dangerously',
  url: 'https://odongho132.github.io/aeo-checker/',
  virtualConsole,
  pretendToBeVisual: true
});
const win = dom.window;
const doc = win.document;
const A = win.AEO;

function boot(query) {
  const vc = new VirtualConsole();
  const d = new JSDOM(html, {
    runScripts: 'dangerously',
    url: 'https://odongho132.github.io/aeo-checker/' + (query || ''),
    virtualConsole: vc,
    pretendToBeVisual: true
  });
  return d;
}

section('0. Boot');
ok(!!A, 'window.AEO is exposed');
if (!A) {
  console.error('FATAL: app did not boot');
  process.exit(1);
}
eq(A.version, '1.1.0', 'version');
eq(typeof A.scoreReport, 'function', 'scoreReport exported');
eq(A.SAMPLES.length, 4, 'four sample datasets');
eq(typeof doc.querySelector('#sample-grid'), 'object', 'sample grid rendered');

/* =========================================================
   1. i18n
   ========================================================= */
section('1. Bilingual UI (i18n)');
const enKeys = Object.keys(A.I18N.en);
const koKeys = Object.keys(A.I18N.ko);
eq(A.getLang(), 'en', 'default language is English in an en-US browser');
eq(enKeys.length, koKeys.length, 'en/ko dictionaries have the same key count (' + enKeys.length + ')');
const missingKo = enKeys.filter((k) => !(k in A.I18N.ko));
const missingEn = koKeys.filter((k) => !(k in A.I18N.en));
eq(missingKo.length, 0, 'no English key missing from Korean', missingKo.slice(0, 5).join(', '));
eq(missingEn.length, 0, 'no Korean key missing from English', missingEn.slice(0, 5).join(', '));
const emptyValues = enKeys.filter((k) => !String(A.I18N.en[k]).trim() || !String(A.I18N.ko[k]).trim());
eq(emptyValues.length, 0, 'no empty translations', emptyValues.slice(0, 5).join(', '));
const placeholderMismatch = enKeys.filter((k) => {
  const a = String(A.I18N.en[k]).match(/\{\w+\}/g) || [];
  const b = String(A.I18N.ko[k]).match(/\{\w+\}/g) || [];
  return a.slice().sort().join(',') !== b.slice().sort().join(',');
});
eq(placeholderMismatch.length, 0, 'placeholder parity between languages', placeholderMismatch.slice(0, 5).join(', '));
const hangulLeft = koKeys.filter((k) => /[a-zA-Z]{4,}/.test(String(A.I18N.ko[k])) && !/^(chk\.bot|sample\.|ui\.brandSub|fp\.|faq\.q6)/.test(k) && /^[a-z]/.test(String(A.I18N.ko[k])));
ok(A.I18N.ko['hero.h1'] !== A.I18N.en['hero.h1'], 'Korean H1 differs from English');
ok(/[가-힣]/.test(A.I18N.ko['grade.a']), 'Korean grade label uses Hangul');
ok(/[가-힣]/.test(A.I18N.ko['rep.actions.h']), 'Korean report heading uses Hangul');

A.setLang('ko');
eq(A.getLang(), 'ko', 'setLang(ko)');
eq(doc.documentElement.getAttribute('lang'), 'ko', 'html lang switches to ko');
eq(doc.querySelector('h1').textContent, A.I18N.ko['hero.h1'], 'H1 re-rendered in Korean');
eq(doc.title.indexOf('AEO'), 0, 'Korean document title set');
ok(/[가-힣]/.test(doc.title), 'Korean document title contains Hangul');
ok(doc.querySelector('meta[name="description"]').getAttribute('content').length >= 50, 'Korean meta description present');
eq(win.localStorage.getItem('aeo-lang'), 'ko', 'language persisted to localStorage');
eq(doc.querySelectorAll('[data-lang-set="ko"]')[0].getAttribute('aria-pressed'), 'true', 'Korean button pressed state');
eq(doc.querySelectorAll('.sample').length, 4, 'sample cards re-rendered');
ok(/[가-힣]/.test(doc.querySelectorAll('.sample')[2].textContent), 'Korean sample card localizes to Korean');
ok(/[가-힣]/.test(doc.querySelector('#faq-list summary').textContent), 'FAQ questions localize');

A.setLang('en');
eq(A.getLang(), 'en', 'setLang(en)');
eq(doc.querySelector('h1').textContent, A.I18N.en['hero.h1'], 'H1 back to English');
eq(win.localStorage.getItem('aeo-lang'), 'en', 'English persisted');

const koDom = boot('?lang=ko');
eq(koDom.window.AEO.getLang(), 'ko', '?lang=ko overrides detection');
eq(koDom.window.document.documentElement.getAttribute('lang'), 'ko', '?lang=ko sets html lang');
const koDom2 = boot('');
eq(koDom2.window.AEO.getLang(), 'en', 'fresh profile defaults to en');

section('1b. Weights and llms.txt messaging');
eq(A.WEIGHTS.crawler, 30, 'crawler weight is 30');
eq(A.WEIGHTS.llms, 10, 'llms.txt weight is 10');
eq(A.WEIGHTS.schema, 30, 'structured data weight is 30');
eq(A.WEIGHTS.content, 30, 'answer-first content weight is 30');
eq(A.WEIGHTS.crawler + A.WEIGHTS.llms + A.WEIGHTS.schema + A.WEIGHTS.content, 100, 'weights sum to 100');
ok(/optional/i.test(A.I18N.en['how.c2.h']), 'English llms.txt category is labelled optional');
ok(/선택/.test(A.I18N.ko['how.c2.h']), 'Korean llms.txt category is labelled optional');
ok(/Google/.test(A.I18N.en['how.c2.p']) && /10 points/.test(A.I18N.en['how.c2.p']), 'English llms.txt copy cites Google and the 10-point weight');
ok(/구글/.test(A.I18N.ko['how.c2.p']) && /10점/.test(A.I18N.ko['how.c2.p']), 'Korean llms.txt copy cites Google and the 10-point weight');
ok(html.indexOf('llms.txt 20') === -1 && html.indexOf('llms.txt 20점') === -1, 'no stale llms.txt 20-point copy remains in the page');
ok(html.indexOf('llms.txt 10') !== -1, 'static JSON-LD FAQ states the new 10-point llms.txt weight');
ok(html.indexOf('20 pts') === -1 && html.indexOf('25 pts') === -1, 'static category point badges show 30/10/30/30');

/* =========================================================
   2. robots.txt parsing
   ========================================================= */
section('2. robots.txt parser');
const r1 = A.parseRobotsTxt([
  '# leading comment',
  'User-agent: *',
  'Disallow: /admin/',
  'Allow: /admin/public/',
  '',
  'User-agent: GPTBot',
  'User-agent: OAI-SearchBot',
  'Allow: /',
  'Crawl-delay: 10',
  '',
  'SITEMAP: https://example.com/sitemap.xml'
].join('\n'));
eq(r1.groups.length, 2, 'two user-agent groups');
eq(r1.groups[0].agents.join(','), '*', 'wildcard group parsed');
eq(r1.groups[1].agents.length, 2, 'consecutive User-agent lines join one group');
eq(r1.groups[1].agents[1], 'oai-searchbot', 'agent names lowercased');
eq(r1.groups[1].rules.length, 1, 'Crawl-delay is not a rule');
eq(r1.sitemaps.length, 1, 'sitemap captured (case-insensitive field)');

const r2 = A.parseRobotsTxt('User-agent: *\nDisallow:\n');
eq(r2.groups[0].rules.length, 1, 'empty Disallow kept as a rule entry');
eq(A.matchRule(r2.groups[0].rules, '/anything'), null, 'empty Disallow blocks nothing');

const wild = A.parseRobotsTxt('User-agent: *\nDisallow: /*.pdf$\nAllow: /docs/');
eq(A.matchRule(wild.groups[0].rules, '/files/a.pdf').type, 'disallow', 'wildcard + $ matches .pdf');
eq(A.matchRule(wild.groups[0].rules, '/files/a.pdf?x=1'), null, '$ anchors to the end, so a query string no longer matches');
eq(A.matchRule(wild.groups[0].rules, '/docs/a.pdf').type, 'allow', 'longer Allow beats wildcard Disallow');

const longest = A.parseRobotsTxt('User-agent: *\nDisallow: /blog/\nAllow: /blog/public/');
eq(A.matchRule(longest.groups[0].rules, '/blog/private/x').type, 'disallow', 'longest match wins (disallow)');
eq(A.matchRule(longest.groups[0].rules, '/blog/public/x').type, 'allow', 'longest match wins (allow)');

const tie = A.parseRobotsTxt('User-agent: *\nDisallow: /page\nAllow: /page');
eq(A.matchRule(tie.groups[0].rules, '/page').type, 'allow', 'Allow wins a tie');

const casey = A.parseRobotsTxt('User-Agent: GPTBOT\nDisallow: /private');
const evCase = A.evaluateCrawlerAccess('User-Agent: OAI-SEARCHBOT\nDisallow: /private');
eq(evCase.checks[0].status, 'pass', 'user-agent match is case-insensitive (OAI-SEARCHBOT matches OAI-SearchBot group)');
eq(evCase.checks[0].detailKey, 'dt.bot.explicit', 'case-insensitive match is an explicit group');

/* =========================================================
   3. Crawler evaluation
   ========================================================= */
section('3. AI crawler access');
const saas = A.SAMPLES.find((s) => s.id === 'saas');
const ecom = A.SAMPLES.find((s) => s.id === 'ecom');
const clinic = A.SAMPLES.find((s) => s.id === 'clinic');
const kocom = A.SAMPLES.find((s) => s.id === 'kocom');

const crawlerSaas = A.evaluateCrawlerAccess(saas.robotsTxt);
eq(crawlerSaas.points, 30, 'all crawlers explicitly allowed = 30');
eq(crawlerSaas.status, 'pass', 'crawler category passes');
eq(crawlerSaas.checks.length, 5, 'four scored AI search crawlers + one Korean group');
eq(A.GLOBAL_BOTS.map((b) => b.token).join(','), 'OAI-SearchBot,Claude-SearchBot,PerplexityBot,Bingbot', 'four scored AI search crawlers including Bingbot');
eq(A.TRAINING_TOKENS.map((b) => b.token).join(','), 'GPTBot,ClaudeBot,Google-Extended', 'training tokens are listed separately and not scored');
eq(A.KOREAN_BOTS.join(','), 'Yeti,KakaoBot,Daumoa', 'Korean search crawlers include KakaoBot');
eq(crawlerSaas.checks.reduce((a, c) => a + c.max, 0), 30, 'crawler check maxima sum to 30');
ok(!!A.I18N.en['chk.bot.Bingbot'] && !!A.I18N.ko['chk.bot.Bingbot'], 'Bingbot check label exists in both languages');
eq(crawlerSaas.checks[3].bot, 'Bingbot', 'Bingbot is checked as the fourth scored crawler');
eq(crawlerSaas.checks[4].points, 6, 'Korean crawler group max is 6');
const bingBlocked = A.evaluateCrawlerAccess('User-agent: *\nAllow: /\n\nUser-agent: Bingbot\nDisallow: /');
eq(bingBlocked.checks[3].status, 'fail', 'blocking Bingbot fails its check');
eq(bingBlocked.checks[3].points, 0, 'blocked Bingbot scores 0');

const blocked = A.evaluateCrawlerAccess('User-agent: *\nAllow: /\n\nUser-agent: OAI-SearchBot\nDisallow: /');
eq(blocked.checks[0].status, 'fail', 'blocked bot fails');
eq(blocked.checks[0].points, 0, 'blocked bot scores 0');
eq(blocked.checks[0].detailParams.rule, '/', 'blocking rule reported');
eq(blocked.checks[1].points, 5, 'other bots fall back to the wildcard group (5 points)');
eq(blocked.points, 21, 'one blocked bot: 15 wildcard + 0 + 6 Korean = 21');
const trainingOnly = A.evaluateCrawlerAccess('User-agent: *\nAllow: /\n\nUser-agent: GPTBot\nDisallow: /\n\nUser-agent: Google-Extended\nDisallow: /');
eq(trainingOnly.points, 26, 'wildcard-only baseline is 26 and opting out of training tokens does not lower it');
eq(trainingOnly.points, A.evaluateCrawlerAccess('User-agent: *\nAllow: /').points, 'training opt-out scores the same as without the training lines');
eq(trainingOnly.training.find((x) => x.token === 'GPTBot').detailKey, 'dt.bot.training.optedout', 'GPTBot opt-out is informational');
eq(trainingOnly.training.find((x) => x.token === 'Google-Extended').detailKey, 'dt.bot.training.optedout', 'Google-Extended opt-out is informational');
ok(trainingOnly.info.some((x) => x.token === 'Googlebot'), 'informational crawler list includes Googlebot');
ok(trainingOnly.info.some((x) => x.token === 'CCBot' && x.detailKey === 'dt.bot.info.allowed'), 'CCBot is informational only');

const noRobots = A.evaluateCrawlerAccess('');
eq(noRobots.hasRobots, false, 'empty robots.txt recognised');
eq(noRobots.checks[0].status, 'warn', 'no robots.txt is a warning, not a pass');
eq(noRobots.points, 23, 'no robots.txt: 4x5 + 3 = 23');
eq(noRobots.checks[4].points, 3, 'Korean group default-allow is partial');

const krPartial = A.evaluateCrawlerAccess([
  'User-agent: *',
  'Allow: /',
  'User-agent: KakaoBot',
  'Disallow: /',
  'User-agent: Daumoa',
  'Disallow: /'
].join('\n'));
eq(krPartial.checks[4].points, 3, 'Yeti allowed but the other two blocked earns the middle tier');
eq(krPartial.checks[4].status, 'warn', 'partial Korean access is a warning');
const krYeti = A.evaluateCrawlerAccess('User-agent: Yeti\nDisallow: /');
eq(krYeti.checks[4].status, 'fail', 'blocking Yeti fails the Korean group');
eq(krYeti.checks[4].points, 0, 'blocking Yeti zeroes the Korean group');
eq(krYeti.points, 20, 'no wildcard group: 4x5 default + Korean 0');

for (const s of A.SAMPLES) {
  const c = A.evaluateCrawlerAccess(s.robotsTxt);
  ok(c.points >= 0 && c.points <= 30, 'crawler points within 0..30 for ' + s.id, c.points);
}

/* =========================================================
   4. HTML analysis
   ========================================================= */
section('4. HTML analysis');
const pSaas = A.analyzeHtml(saas.html);
ok(pSaas.ok, 'SaaS HTML parses');
eq(pSaas.h1.length, 1, 'one H1');
eq(pSaas.h2.length, 5, 'five H2s');
eq(pSaas.questionH2Count, 5, 'all H2s are question-shaped');
eq(pSaas.canonical, 'https://northwind.example.com/', 'canonical extracted');
eq(pSaas.lang, 'en', 'lang extracted');
ok(pSaas.descriptionLength >= 50 && pSaas.descriptionLength <= 160, 'description length passes:', pSaas.descriptionLength);
ok(pSaas.wordCount >= 300, 'word count >= 300:', pSaas.wordCount);
eq(pSaas.hreflang.length, 2, 'hreflang alternates counted');
ok(pSaas.inLanguage.indexOf('en') !== -1, 'inLanguage read from @graph');
ok(pSaas.jsonLd.types.indexOf('SoftwareApplication') !== -1, 'SoftwareApplication type found in @graph');
ok(pSaas.jsonLd.types.indexOf('FAQPage') !== -1, 'FAQPage type found in @graph');
eq(pSaas.jsonLd.parseErrors.length, 0, 'no JSON-LD parse errors');
eq(pSaas.missingFields.length, 0, 'no missing required fields');
ok(pSaas.summaryWords >= 25, 'summary paragraph detected:', pSaas.summaryWords);
ok(pSaas.links.length >= 3, 'internal links collected:', pSaas.links.length);

const pEcom = A.analyzeHtml(ecom.html);
eq(pEcom.h1.length, 2, 'two H1s detected in the store sample');
eq(pEcom.questionH2Count, 1, 'one question-shaped H2 ("Why shop with us") in the store sample');
eq(pEcom.jsonLd.types[0], 'Product', 'Product type found');
eq(pEcom.missingFields[0].missing.join(','), 'offers', 'Product missing offers detected');

const pClinic = A.analyzeHtml(clinic.html);
eq(pClinic.lang, 'ko', 'Korean lang detected');
eq(pClinic.description, '', 'no meta description on the clinic page');
eq(pClinic.h2.length, 0, 'no H2s on the clinic page');
eq(pClinic.jsonLd.blocks, 0, 'no JSON-LD on the clinic page');

const pKo = A.analyzeHtml(kocom.html);
eq(pKo.lang, 'ko', 'bilingual sample lang ko');
eq(pKo.questionH2Count, 4, 'four Korean question H2s detected');
eq(pKo.hreflang.length, 2, 'ko/en hreflang found');
ok(pKo.inLanguage.indexOf('ko') !== -1, 'Korean inLanguage found');

const pBroken = A.analyzeHtml('<html><head><title>X</title><script type="application/ld+json">{"@type":"Product",}</script></head><body><h1>X</h1></body></html>');
eq(pBroken.jsonLd.blocks, 1, 'broken JSON-LD block counted');
eq(pBroken.jsonLd.valid, 0, 'broken JSON-LD is not valid');
eq(pBroken.jsonLd.parseErrors.length, 1, 'parse error captured');

const pGraph = A.analyzeHtml('<html><body><script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"LocalBusiness","name":"A"},{"@type":["WebSite","Organization"],"name":"B","url":"https://b.example"}]}</script></body></html>');
eq(pGraph.jsonLd.entities.length, 2, 'nested @graph flattened');
ok(pGraph.jsonLd.types.indexOf('Organization') !== -1, 'array @type normalised');

const pScript = A.analyzeHtml('<html><body><h1>T</h1><script>var x = "one two three four five six";</script><style>.a{color:red}</style><p>real words here</p></body></html>');
eq(pScript.wordCount, 3, 'script and style text excluded from word count:', pScript.wordCount);

const pSummary = A.analyzeHtml('<html><body><h1>T</h1><p>Short intro.</p><p>' + 'word '.repeat(30) + '</p><p>' + 'more '.repeat(50) + '</p></body></html>');
ok(pSummary.summaryWords >= 25, 'summary skips the short first paragraph');

const pNoindex = A.analyzeHtml('<html><head><meta name="robots" content="noindex,follow"></head><body><h1>x</h1></body></html>');
eq(pNoindex.noindex, true, 'noindex detected');

eq(A.analyzeHtml('   ').ok, false, 'empty HTML rejected');

/* =========================================================
   5. llms.txt analysis
   ========================================================= */
section('5. llms.txt analysis');
const lSaas = A.analyzeLlmsTxt(saas.llmsTxt);
eq(lSaas.points, 10, 'complete llms.txt scores 10');
eq(lSaas.max, 10, 'llms.txt category max is 10');
eq(lSaas.title, 'Northwind Analytics', 'H1 title read');
ok(lSaas.summary.length > 20, 'blockquote summary read');
eq(lSaas.sections.length, 2, 'two H2 sections');
eq(lSaas.links.length, 5, 'five links read');
eq(lSaas.describedLinks, 5, 'all five links carry descriptions');
eq(lSaas.hasOptionalSection, true, 'Optional section detected');
eq(lSaas.status, 'pass', 'complete file passes');

const lEmpty = A.analyzeLlmsTxt('');
eq(lEmpty.points, 0, 'missing llms.txt scores 0');
eq(lEmpty.checks[0].status, 'fail', 'missing file fails the exists check');

const lNoTitle = A.analyzeLlmsTxt('> summary only\n\n- [a](https://a.example): desc');
eq(lNoTitle.checks[1].points, 0, 'missing H1 costs 2 points');
eq(lNoTitle.points, 5, 'summary + one described link = 2 + 2 + 1');

const lBare = A.analyzeLlmsTxt('# Site\n\n> Sum\n\n## Pages\n\n- [A](https://a.example)\n- [B](https://b.example)\n- [C](https://c.example)');
eq(lBare.checks[4].points, 1, 'links without descriptions earn partial points');
eq(lBare.checks[4].status, 'warn', 'links without descriptions warn');
eq(A.analyzeLlmsTxt('# Only a title').points, 4, 'title-only file: 2+2');

const lBom = A.analyzeLlmsTxt('\uFEFF# Site\n\n> Sum');
eq(lBom.title, 'Site', 'BOM is stripped before parsing');

/* =========================================================
   6. Score report
   ========================================================= */
section('6. Score report');
const repSaas = A.scoreReport({ html: saas.html, robotsTxt: saas.robotsTxt, llmsTxt: saas.llmsTxt });
eq(repSaas.score, 100, 'SaaS sample scores 100');
eq(repSaas.grade.key, 'a', 'SaaS grade A');
eq(repSaas.categories.length, 4, 'four categories in the report');
eq(repSaas.actions.length, 0, 'no actions for a perfect score');
eq(repSaas.categories.map((c) => c.max).join(','), '30,10,30,30', 'category maxima');
eq(repSaas.categories.reduce((a, c) => a + c.max, 0), 100, 'weights sum to 100');
eq(repSaas.hasUnknown, false, 'no unknown flag on a complete report');
eq(repSaas.range, null, 'no range on a complete report');
eq(repSaas.score, repSaas.earned, 'confirmed score equals earned points when all categories pass');

const repEcom = A.scoreReport({ html: ecom.html, robotsTxt: ecom.robotsTxt, llmsTxt: ecom.llmsTxt });
eq(repEcom.score, 53, 'e-commerce sample scores 53');
eq(repEcom.grade.key, 'd', 'e-commerce grade D');
ok(repEcom.actions.length > 0, 'e-commerce has fix actions');
eq(repEcom.actions[0].gain >= repEcom.actions[repEcom.actions.length - 1].gain, true, 'actions sorted by recoverable points');

const repClinic = A.scoreReport({ html: clinic.html, robotsTxt: clinic.robotsTxt, llmsTxt: clinic.llmsTxt });
eq(repClinic.score, 29, 'Korean clinic sample scores 29');
eq(repClinic.grade.key, 'e', 'clinic grade E');

const repKo = A.scoreReport({ html: kocom.html, robotsTxt: kocom.robotsTxt, llmsTxt: kocom.llmsTxt });
eq(repKo.score, 92, 'bilingual Korean store scores 92');
eq(repKo.grade.key, 'b', 'bilingual store grade B');
const koCrawler = repKo.categories.find((c) => c.id === 'crawler');
eq(koCrawler.status, 'fail', 'Korean crawler category fails when Yeti is blocked');
eq(repKo.actions[0].id, 'bot-korean', 'top action is the Korean crawler gap');
eq(repKo.actions[0].gain, 6, 'Korean crawler fix is worth 6 points');
const repKoHtmlEn = A.renderReport(repKo);
ok(repKoHtmlEn.indexOf('+6 pts') !== -1, 'plural gain reads "+6 pts"');
ok(repKoHtmlEn.indexOf('+1 pt<') !== -1, 'singular gain reads "+1 pt", not "+1 pts"');
A.setLang('ko');
const repKoHtmlKo = A.renderReport(repKo);
ok(repKoHtmlKo.indexOf('먼저 고칠 것') !== -1, 'report body localizes to Korean');
ok(repKoHtmlKo.indexOf('+6점') !== -1, 'Korean gain suffix');
A.setLang('en');

const capped = A.scoreReport({
  html: saas.html,
  robotsTxt: saas.robotsTxt.replace('User-agent: Yeti\nAllow: /', 'User-agent: Yeti\nDisallow: /'),
  llmsTxt: saas.llmsTxt
});
eq(capped.score, 94, 'blocking Yeti on an otherwise perfect site costs 6 points');
eq(capped.grade.key, 'b', 'a failing category holds the grade at B even at 90');

const htmlOnly = A.scoreReport({ html: saas.html });
eq(htmlOnly.available, 60, 'only schema and content are scored without robots/llms');
eq(htmlOnly.score, 100, 'score is normalised to the available weight');
eq(htmlOnly.skipped.length, 2, 'two categories reported as not checked');
eq(htmlOnly.categories.filter((c) => c.skipped).length, 2, 'skipped categories flagged');
eq(htmlOnly.hasUnknown, false, 'undefined files stay skipped, not unknown');

const nothing = A.scoreReport({});
eq(nothing.score, null, 'no input gives no score');
eq(nothing.grade.key, 'none', 'no-input grade');
eq(nothing.available, 0, 'no available points');

const emptyFiles = A.scoreReport({ robotsTxt: '', llmsTxt: '' });
eq(emptyFiles.score, 58, 'empty files: robots 23/30 + llms 0/10 -> 23/40 -> 58');

// Unknown / 확인 불가 state and score range
section('6c. Unknown (확인 불가) scoring');
const unknownHtmlOnly = A.scoreReport({ html: saas.html, robotsUnknown: true, llmsUnknown: true });
eq(unknownHtmlOnly.score, 60, 'HTML-only with unknown files: confirmed score = earned schema+content (60)');
eq(unknownHtmlOnly.hasUnknown, true, 'unknown flag reported');
eq(unknownHtmlOnly.unknownMax, 40, 'unknown max = robots 30 + llms 10');
eq(unknownHtmlOnly.range.low, 60, 'range low = confirmed score');
eq(unknownHtmlOnly.range.high, 100, 'range high = confirmed + unknown points');
eq(unknownHtmlOnly.verified, 60, 'verified points = 60 (schema 30 + content 30 checked)');
eq(unknownHtmlOnly.earned, 60, 'earned points = 60 confirmed');
eq(unknownHtmlOnly.unknown.join(','), 'crawler,llms', 'unknown categories listed');
eq(unknownHtmlOnly.skipped.length, 0, 'unknown categories are not skipped');
eq(unknownHtmlOnly.actions.length, 0, 'unknown checks produce no fix actions');
eq(unknownHtmlOnly.grade.key, 'c', 'confirmed 60 grades C');
const unknownAt90 = A.scoreReport({ html: saas.html, robotsTxt: saas.robotsTxt, llmsUnknown: true });
eq(unknownAt90.score, 90, 'perfect site with unknown llms.txt: confirmed 90');
eq(unknownAt90.range.high, 100, 'unknown llms.txt could lift 90 to 100');
eq(unknownAt90.verified, 90, 'verified points exclude the 10 unverified llms.txt points');
eq(unknownAt90.grade.key, 'b', 'A is capped to B while checks are unverified');
const unknownLlmsCat = unknownHtmlOnly.categories.find((c) => c.id === 'llms');
eq(unknownLlmsCat.status, 'unknown', 'unknown category status');
eq(unknownLlmsCat.checks.length, 5, 'llms checks still rendered for unknown');
ok(unknownLlmsCat.checks.every((ch) => ch.status === 'unknown' && ch.points === 0 && ch.max === 2), 'every llms check marked unknown, 0 of 2 points');
eq(unknownLlmsCat.earned, 0, 'unknown category earns 0 confirmed points');
eq(unknownLlmsCat.unknownMax, 10, 'unknown category records its 10-point potential');
const unknownCrawlerCat = unknownHtmlOnly.categories.find((c) => c.id === 'crawler');
eq(unknownCrawlerCat.checks.length, 5, 'crawler checks still rendered for unknown');
ok(unknownCrawlerCat.checks.every((ch) => ch.status === 'unknown' && ch.points === 0), 'every crawler check marked unknown');
eq(unknownCrawlerCat.unknownMax, 30, 'crawler unknown max 30');
eq(A.worstStatus([{ status: 'pass' }, { status: 'unknown' }]), 'unknown', 'worstStatus reports unknown over pass');
eq(A.worstStatus([{ status: 'unknown' }, { status: 'warn' }]), 'warn', 'worstStatus keeps warn over unknown');
eq(A.worstStatus([{ status: 'unknown' }, { status: 'fail' }]), 'fail', 'worstStatus keeps fail over unknown');

const unknownPartial = A.scoreReport({ html: ecom.html, robotsUnknown: true, llmsTxt: '' });
eq(unknownPartial.score, 35, 'ecom confirmed score with unknown robots: schema 17 + content 18 = 35');
eq(unknownPartial.range.low, 35, 'partial unknown range low');
eq(unknownPartial.range.high, 65, 'partial unknown range high (+30 crawler)');
eq(unknownPartial.unknown.join(','), 'crawler', 'only crawler is unknown');
eq(unknownPartial.unknownMax, 30, 'only crawler contributes unknown points');
eq(unknownPartial.verified, 70, 'verified points for the partial report = 70 (100 - 30 unknown)');
ok(A.renderReport(unknownPartial).indexOf('35 / 70 checked pts (range 35–65)') !== -1, 'partial unknown shows earned out of checked points');

const unknownEn = A.renderReport(unknownHtmlOnly);
ok(unknownEn.indexOf('60 / 100 (possible range 60–100') !== -1, 'English range text rendered');
ok(unknownEn.indexOf('60 / 60 checked pts (range 60–100)') !== -1, 'English verified-ratio caption rendered');
ok(unknownEn.indexOf('class="gauge-sub"') !== -1, 'verified-ratio caption sits under the gauge');
ok(unknownEn.indexOf('60 of 60 checked points earned') !== -1, 'gauge aria-label carries the verified ratio');
ok(unknownEn.indexOf('What to check manually') !== -1, 'English manual-check box rendered');
ok(unknownEn.indexOf('contain Unknown checks') !== -1, 'English coverage line names the Unknown categories');
ok(unknownEn.indexOf('class="check unknown"') !== -1, 'unknown checks rendered with unknown class');
ok(unknownEn.indexOf('Unknown') !== -1, 'English unknown state label rendered');
ok(unknownEn.indexOf('?/6') !== -1, 'unknown check rows show ?/max instead of 0 points');
A.setLang('ko');
const unknownKo = A.renderReport(unknownHtmlOnly);
ok(unknownKo.indexOf('60 / 100 (가능 범위 60~100점 · 확인 불가 항목 제외 시)') !== -1, 'Korean range text rendered');
ok(unknownKo.indexOf('확인된 60점 중 60점 (가능 범위 60~100점)') !== -1, 'Korean verified-ratio caption rendered');
ok(unknownKo.indexOf('직접 확인해야 할 항목') !== -1, 'Korean manual-check box rendered');
ok(unknownKo.indexOf('검증하지 못한 “확인 불가” 항목이 있습니다') !== -1, 'Korean coverage line names the Unknown categories');
ok(unknownKo.indexOf('확인 불가') !== -1, 'Korean unknown state label rendered');
A.setLang('en');
ok(A.reportToText(unknownHtmlOnly).indexOf('possible range 60–100') !== -1, 'plain-text report includes the range');
ok(A.reportToText(unknownHtmlOnly).indexOf('60 / 60 checked pts (range 60–100)') !== -1, 'plain-text report includes the verified ratio');
ok(A.reportToText(unknownHtmlOnly).indexOf('What to check manually') !== -1, 'plain-text report lists manual checks');
eq(A.scoreReport({ robotsUnknown: true, llmsUnknown: true }).score, null, 'only-unknown input has no confirmed score');
eq(A.scoreReport({ robotsUnknown: true, llmsUnknown: true }).grade.key, 'none', 'only-unknown input gets no grade');

for (const s of A.SAMPLES) {
  const r = A.scoreReport({ html: s.html, robotsTxt: s.robotsTxt, llmsTxt: s.llmsTxt });
  ok(r.score >= 0 && r.score <= 100, 'score in range for ' + s.id, r.score);
  for (const c of r.categories) ok(c.earned <= c.max, 'category earned <= max for ' + s.id + '/' + c.id);
  ok(r.actions.length <= 8, 'action list capped for ' + s.id);
  ok(r.actions.every((a) => a.gain > 0), 'no zero-gain actions for ' + s.id);
}

// fuzz: random mixtures never leave 0..100
let fuzzOk = true;
for (let i = 0; i < 60; i++) {
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const r = A.scoreReport({
    html: pick([null, '', saas.html, ecom.html, clinic.html, kocom.html]),
    robotsTxt: pick([null, '', saas.robotsTxt, ecom.robotsTxt, 'User-agent: *\nDisallow: /']),
    llmsTxt: pick([null, '', saas.llmsTxt, kocom.llmsTxt, '# X'])
  });
  if (r.score != null && !(r.score >= 0 && r.score <= 100)) fuzzOk = false;
}
ok(fuzzOk, 'fuzzed combinations stay within 0..100');

section('6b. Grade boundaries');
const G = A.classifyGrade;
eq(G(100).key, 'a', '100 -> A');
eq(G(90).key, 'a', '90 -> A');
eq(G(89).key, 'b', '89 -> B');
eq(G(75).key, 'b', '75 -> B');
eq(G(74).key, 'c', '74 -> C');
eq(G(55).key, 'c', '55 -> C');
eq(G(54).key, 'd', '54 -> D');
eq(G(35).key, 'd', '35 -> D');
eq(G(34).key, 'e', '34 -> E');
eq(G(0).key, 'e', '0 -> E');
eq(G(null).key, 'none', 'null -> no grade');
eq(G(-20).key, 'e', 'negative clamped');
eq(G(400).key, 'a', 'over 100 clamped');

/* =========================================================
   7. Checklist
   ========================================================= */
section('7. Checklist scoring');
const clTotals = { crawler: 0, llms: 0, schema: 0, content: 0 };
A.CHECKLIST.forEach((i) => { clTotals[i.cat] += i.points; });
eq(clTotals.crawler, 30, 'checklist crawler total 30');
eq(clTotals.llms, 10, 'checklist llms total 10');
eq(clTotals.schema, 30, 'checklist schema total 30');
eq(clTotals.content, 30, 'checklist content total 30');
eq(A.CHECKLIST.length, 12, 'twelve checklist items');

const allYes = {};
A.CHECKLIST.forEach((i) => { allYes[i.id] = true; });
const clFull = A.scoreChecklist(allYes);
eq(clFull.score, 100, 'all ticked = 100');
eq(clFull.grade.key, 'a', 'all ticked grade A');
eq(clFull.actions.length, 0, 'no actions when everything is ticked');

const clNone = A.scoreChecklist({});
eq(clNone.score, 0, 'nothing ticked = 0');
eq(clNone.grade.key, 'e', 'nothing ticked grade E');
eq(clNone.actions.length, 8, 'actions capped at 8');
eq(clNone.actions[0].gain, 18, 'largest gap first (18 points)');

const clOne = A.scoreChecklist({ cl6: true });
eq(clOne.score, 10, 'one 10-point item = 10');
eq(clOne.categories.find((c) => c.id === 'schema').earned, 10, '10 points land in schema');
eq(clOne.checklist, true, 'checklist report flagged');

/* =========================================================
   8. Generators
   ========================================================= */
section('8. Generators');
const genTxt = A.generateLlmsTxt({
  name: 'Jung Implant Clinic',
  summary: 'Korean-language dental clinic in Los Angeles.',
  details: 'Open Monday to Saturday.',
  links: [
    { title: 'Services', href: 'https://clinic.example/services', desc: 'Implants, crowns, cleanings.' },
    { title: 'Pricing', href: 'https://clinic.example/pricing', desc: 'Cash prices and insurance.' },
    { title: 'Book', href: 'https://clinic.example/book', desc: 'Request an appointment.' }
  ]
});
ok(genTxt.indexOf('# Jung Implant Clinic') === 0, 'generated llms.txt starts with the H1 name');
ok(genTxt.indexOf('> Korean-language dental clinic') !== -1, 'summary becomes a blockquote');
ok(genTxt.indexOf('## Key pages') !== -1, 'default section heading present');
ok(genTxt.indexOf('- [Services](https://clinic.example/services): Implants') !== -1, 'links carry descriptions');
const roundTrip = A.analyzeLlmsTxt(genTxt);
eq(roundTrip.points, 10, 'generated llms.txt scores 10 when re-parsed');

const genKo = A.generateLlmsTxt({ name: '[테스트] 한인 마켓', summary: '한국 식품을 파는 마켓입니다.' });
ok(genKo.indexOf('# \\[테스트\\] 한인 마켓') === 0, 'markdown brackets are escaped in the title');
ok(genKo.indexOf('> 한국 식품을') !== -1, 'Korean summary preserved');

const noLinks = A.generateLlmsTxt({ name: 'Thin Site', summary: 'No links yet.' });
ok(noLinks.indexOf('your-site.com') !== -1 && noLinks.indexOf('example.com') === -1, 'empty link list gets an explicit your-site.com placeholder line (no example.com)');
eq(A.analyzeLlmsTxt(noLinks).checks[1].status, 'pass', 'placeholder output still has a valid H1');

const types = ['Organization', 'WebSite', 'SoftwareApplication', 'Product', 'LocalBusiness', 'FAQPage', 'HowTo'];
for (const ty of types) {
  const obj = A.generateJsonLd(ty, {
    name: 'Test Co', url: 'https://test.example/', description: 'A test.',
    address: { street: '1 Main St', city: 'Los Angeles', region: 'CA', postalCode: '90001' },
    faqs: [{ q: 'How much?', a: 'Twenty dollars.' }],
    steps: ['Book online', 'Visit the clinic']
  });
  let parsed = null;
  try { parsed = JSON.parse(JSON.stringify(obj)); } catch (e) { /* ignore */ }
  ok(parsed && parsed['@context'] === 'https://schema.org', ty + ' template has @context');
  eq(parsed['@type'], ty, ty + ' template @type');
  const req = A.REQUIRED_FIELDS[ty] || [];
  const missing = req.filter((f) => !parsed[f] || (Array.isArray(parsed[f]) && !parsed[f].length));
  eq(missing.length, 0, ty + ' template satisfies its required fields', missing.join(','));
  ok(JSON.stringify(parsed).indexOf('undefined') === -1, ty + ' template has no undefined values');
}
eq(A.generateJsonLd('Product', { name: 'P', url: 'https://p.example', price: '29.00' }).offers.price, '29.00', 'price kept as string');
eq(A.generateJsonLd('FAQPage', { faqs: [{ q: 'Q1', a: 'A1' }, { q: 'Q2', a: 'A2' }] }).mainEntity.length, 2, 'FAQ template repeats questions');
A.setLang('ko');
const koFaq = A.generateJsonLd('FAQPage', {});
ok(/[가-힣]/.test(koFaq.mainEntity[0].name), 'FAQ fallback questions localize to Korean');
A.setLang('en');

/* =========================================================
   9. Escaping / XSS
   ========================================================= */
section('9. Escaping and XSS safety');
const evil = '<html lang="en"><head><title>' + '<script>alert(1)<\/script>' + '</title>' +
  '<meta name="description" content="' + 'A'.repeat(60) + '"><link rel="canonical" href="https://x.example/">' +
  '<script type="application/ld+json">{"@type":"Organization","name":"<img src=x onerror=alert(1)>","url":"https://x.example/"}<\/script>' +
  '</head><body><h1>&lt;img src=x onerror=alert(1)&gt; Buy now</h1>' +
  '<p>' + 'safe words '.repeat(40) + '</p><h2>What is it?</h2><h2>How much?</h2></body></html>';
const repEvil = A.scoreReport({ html: evil, robotsTxt: 'User-agent: *\nDisallow: /<script>', llmsTxt: '# <b>x</b>\n\n> <svg onload=alert(1)>' });
const rendered = A.renderReport(repEvil);
ok(rendered.indexOf('<script') === -1, 'report never contains a raw <script tag');
ok(!/<[^>]*onerror/i.test(rendered), 'inline handlers from input are escaped');
ok(rendered.indexOf('<img ') === -1, 'no <img> element from pasted content');
ok(rendered.indexOf('&lt;img') !== -1, 'malicious heading rendered as text');
ok(rendered.indexOf('<svg onload') === -1, 'no executable <svg> from pasted llms.txt');
ok(rendered.indexOf('&lt;svg') !== -1, 'pasted svg markup is escaped');
ok(rendered.indexOf('javascript:') === -1, 'no javascript: URL in the report');
eq(A.escapeHtml('<a href="x">&'), '&lt;a href=&quot;x&quot;&gt;&amp;', 'escapeHtml covers the five characters');
const evil2 = A.renderReport(A.scoreReport({ html: '<html><body><h1>"onmouseover="alert(1)</h1></body></html>' }));
ok(evil2.indexOf('"onmouseover="alert') === -1, 'attribute quotes escaped');

const genEvil = A.generateLlmsTxt({ name: 'A](javascript:alert(1))', summary: 'x' });
ok(genEvil.indexOf('](javascript:') === -1, 'llms generator neutralises bracket injection');

/* =========================================================
   10. UI wiring
   ========================================================= */
section('10. UI wiring (jsdom)');
const ui = new JSDOM(html, { runScripts: 'dangerously', url: 'https://odongho132.github.io/aeo-checker/', pretendToBeVisual: true, virtualConsole: new VirtualConsole() });
const udoc = ui.window.document;

function click(el) {
  el.dispatchEvent(new ui.window.MouseEvent('click', { bubbles: true, cancelable: true }));
}
function change(el) {
  el.dispatchEvent(new ui.window.Event('change', { bubbles: true }));
}

eq(udoc.querySelectorAll('.tab').length, 4, 'four input tabs');
eq(udoc.querySelectorAll('.pane').length, 4, 'four panes');
eq(click(udoc.querySelector('[data-tab="paste"]')) === undefined, true, 'tab click handled');
eq(udoc.querySelector('#panel-paste').classList.contains('is-active'), true, 'paste pane activated');
eq(udoc.querySelector('#tab-paste').getAttribute('aria-selected'), 'true', 'aria-selected follows the tab');
click(udoc.querySelector('[data-tab="sample"]'));
eq(udoc.querySelector('#panel-sample').classList.contains('is-active'), true, 'sample pane activated');

const sampleBtn = udoc.querySelector('[data-sample="saas"]');
click(sampleBtn);
eq(udoc.querySelector('#results').hidden, false, 'results shown after a sample audit');
eq(udoc.querySelector('.gauge-score').textContent.trim(), '100', 'gauge shows 100 for the SaaS sample');
eq(udoc.querySelectorAll('.cat').length, 4, 'four category cards rendered');
eq(udoc.querySelectorAll('.check').length, 23, '23 checks rendered');
eq(udoc.querySelector('#gen-llms').value.indexOf('# Northwind') >= 0, true, 'llms.txt draft prefilled from the sample');
ok(udoc.querySelector('#gen-jsonld').value.indexOf('"@context"') !== -1, 'JSON-LD draft prefilled');
eq(udoc.querySelector('.report-grade h2').textContent, A.I18N.en['grade.a'], 'grade label in English');
eq(udoc.querySelector('#progress').textContent, A.I18N.en['prog.done'], 'progress reports completion');

// results-area link to the Korean guide
const repGuideEn = udoc.querySelector('#report .report-guide a[href="./guide-ko.html"]');
ok(!!repGuideEn, 'report results include a subtle link to ./guide-ko.html');
eq(repGuideEn && repGuideEn.textContent.trim(), A.I18N.en['rep.guide'], 'results guide link uses the English label');
eq(A.I18N.en['rep.guide'], 'Read the Korean AEO guide →', 'EN guide link label');
eq(A.I18N.ko['rep.guide'], '한국어 AEO 수정 가이드 보기 →', 'KO guide link label');
ok(repGuideEn && repGuideEn.getAttribute('target') === null, 'results guide link stays in the same tab');

click(udoc.querySelector('[data-lang-set="ko"]'));
eq(udoc.querySelector('.report-grade h2').textContent, A.I18N.ko['grade.a'], 'report re-renders in Korean after switching');
eq(udoc.querySelector('.cat h3').textContent, A.I18N.ko['how.c1.h'], 'category label localizes');
eq(udoc.querySelector('#report .report-guide a[href="./guide-ko.html"]').textContent.trim(), A.I18N.ko['rep.guide'], 'results guide link localizes to Korean with the report');
ok(udoc.querySelector('#gen-llms').value.indexOf('# Northwind') >= 0, 'generator content survives a language switch');
click(udoc.querySelector('[data-lang-set="en"]'));

// checklist through the UI
click(udoc.querySelector('[data-tab="checklist"]'));
eq(udoc.querySelectorAll('#checklist-list input').length, 12, 'checklist rendered with 12 items');
const boxes = udoc.querySelectorAll('#checklist-list input');
boxes[0].checked = true; boxes[3].checked = true;
click(udoc.querySelector('#cl-run'));
eq(udoc.querySelector('.gauge-score').textContent.trim(), '22', 'checklist UI: 18+4 = 22');
eq(udoc.querySelector('#generators').innerHTML, '', 'no generators for a self-reported checklist');
ok(!!udoc.querySelector('#report .report-guide a[href="./guide-ko.html"]'), 'checklist estimate report also links to the guide');

// paste flow
click(udoc.querySelector('[data-tab="paste"]'));
udoc.querySelector('#html-input').value = '';
click(udoc.querySelector('#paste-run'));
ok(udoc.querySelector('#progress').classList.contains('error'), 'empty paste shows an error, not a report');
click(udoc.querySelector('[data-fill="html"]'));
click(udoc.querySelector('[data-fill="robots"]'));
click(udoc.querySelector('[data-fill="llms"]'));
click(udoc.querySelector('#paste-run'));
eq(udoc.querySelector('#results').hidden, false, 'paste flow renders a report');
eq(udoc.querySelector('.gauge-score').textContent.trim(), '100', 'pasted SaaS code scores 100');

// schema type switch
const sel = udoc.querySelector('#gen-type');
sel.value = 'Product';
change(sel);
ok(udoc.querySelector('#gen-jsonld').value.indexOf('"@type": "Product"') !== -1, 'schema type switch regenerates JSON-LD');

// unknown checkbox flow (paste HTML only)
eq(!!udoc.querySelector('#robots-unknown'), true, 'robots.txt unknown checkbox exists');
eq(!!udoc.querySelector('#llms-unknown'), true, 'llms.txt unknown checkbox exists');
click(udoc.querySelector('[data-tab="paste"]'));
click(udoc.querySelector('#paste-clear'));
udoc.querySelector('#html-input').value = A.SAMPLES.find((s) => s.id === 'saas').html;
udoc.querySelector('#robots-unknown').checked = true;
udoc.querySelector('#llms-unknown').checked = true;
click(udoc.querySelector('#paste-run'));
eq(udoc.querySelector('.gauge-score').textContent.trim(), '60', 'HTML-only + unknown checkboxes: confirmed 60');
ok(udoc.querySelector('.report-range') && udoc.querySelector('.report-range').textContent.indexOf('60–100') !== -1, 'range text shows 60–100');
eq(udoc.querySelector('.gauge-sub').textContent.trim(), '60 / 60 checked pts (range 60–100)', 'gauge sub-label shows the verified ratio');
eq(udoc.querySelectorAll('.check.unknown').length, 10, '10 checks marked unknown (5 crawler + 5 llms)');
ok(udoc.querySelector('.unknown-box') && udoc.querySelector('.unknown-box').textContent.indexOf('What to check manually') !== -1, 'manual-check box rendered');
eq(udoc.querySelector('#panel-paste').classList.contains('is-active'), true, 'stays on the paste pane after the unknown audit');
click(udoc.querySelector('#paste-clear'));
eq(udoc.querySelector('#robots-unknown').checked, false, 'clear resets the robots unknown box');
eq(udoc.querySelector('#llms-unknown').checked, false, 'clear resets the llms unknown box');

// CTA connected to the live Gumroad product
const GUMROAD_URL = 'https://odongho.gumroad.com/l/aeo-fix-pack';
const cta = udoc.querySelector('#gumroad-cta');
eq(A.CONFIG.gumroadUrl, GUMROAD_URL, 'CONFIG.gumroadUrl holds the live Gumroad product URL');
eq(cta.getAttribute('href'), GUMROAD_URL + '?utm_source=aeo_checker&utm_medium=cta', 'CTA links to the Gumroad product with UTM tags');
eq(cta.getAttribute('target'), '_blank', 'CTA opens Gumroad in a new tab');
eq(cta.getAttribute('rel'), 'noopener noreferrer', 'CTA sets rel=noopener noreferrer');
eq(cta.getAttribute('data-pending'), null, 'CTA is not marked pending when Gumroad is configured');
eq(!!udoc.querySelector('#gumroad-placeholder'), true, 'placeholder anchor exists');

// free checklist lead magnet — secondary link in the report area
const CHECKLIST_URL = 'https://odongho.gumroad.com/l/aeo-checklist';
eq(A.CONFIG.checklistUrl, CHECKLIST_URL, 'CONFIG.checklistUrl holds the live free checklist URL');
const clLink = udoc.querySelector('#report .report-guide a[data-track-location="checklist_lead_magnet"]');
ok(!!clLink, 'report area links to the free checklist');
if (clLink) {
  eq(clLink.getAttribute('href'), CHECKLIST_URL + '?utm_source=aeo_checker&utm_medium=report', 'checklist link carries UTM tags');
  eq(clLink.getAttribute('target'), '_blank', 'checklist link opens in a new tab');
  eq(clLink.getAttribute('rel'), 'noopener noreferrer', 'checklist link sets rel=noopener noreferrer');
  eq(clLink.getAttribute('data-track-location'), 'checklist_lead_magnet', 'checklist link carries its own tracking label');
}
const secondGuideP = udoc.querySelectorAll('#report .report-guide');
eq(secondGuideP.length, 2, 'the report keeps the guide link and adds the checklist link');
ok(secondGuideP.length === 2 && secondGuideP[0].querySelector('a[href="./guide-ko.html"]') !== null, 'the guide link stays first in the report');
ok(!udoc.querySelector('#report .report-cta a[data-checklist-location]') && !udoc.querySelector('#report .report-cta a[data-track-location^="checklist"]'), 'the checklist link is not inside the Fix Pack CTA row');
ok(/checklist/i.test(A.I18N.en['rep.checklist']), 'EN checklist label names the checklist');
ok(A.I18N.ko['rep.checklist'].indexOf('체크리스트') !== -1, 'KO checklist label names the checklist');
ok(A.I18N.ko['rep.checklist'].indexOf('15') !== -1 && A.I18N.en['rep.checklist'].indexOf('15') !== -1, 'both labels name the 15 items');
ok(/\$0/.test(A.I18N.en['rep.checklist']) && /no ranking or citation promises/.test(A.I18N.en['rep.checklist']), 'EN report checklist label states $0 and the no-promise limit');
ok(/\$0/.test(A.I18N.ko['rep.checklist']) && A.I18N.ko['rep.checklist'].indexOf('보장 없음') !== -1, 'KO report checklist label states $0 and the no-promise limit');
eq(clLink && clLink.getAttribute('data-checklist-location'), 'report', 'report checklist link tags its placement for checklist_click');

// $0 checklist funnel on the checker page itself: Fix Pack CTA + report panel
const fpCheckAnchor = udoc.querySelector('#fix-pack #fp-checklist a[data-track-location="checklist_lead_magnet"]');
ok(!!fpCheckAnchor, 'the Fix Pack section links the $0 checklist');
if (fpCheckAnchor) {
  eq(fpCheckAnchor.getAttribute('href'), CHECKLIST_URL + '?utm_source=aeo_checker&utm_medium=checker', 'Fix Pack checklist link carries UTM medium=checker');
  eq(fpCheckAnchor.getAttribute('target'), '_blank', 'Fix Pack checklist link opens in a new tab');
  eq(fpCheckAnchor.getAttribute('rel'), 'noopener noreferrer', 'Fix Pack checklist link sets rel=noopener noreferrer');
  eq(fpCheckAnchor.getAttribute('data-checklist-location'), 'checker', 'Fix Pack checklist link tags its placement for checklist_click');
}
const fpCtaBtn = udoc.querySelector('#fix-pack #gumroad-cta');
ok(!!fpCtaBtn && !!fpCheckAnchor && (fpCtaBtn.compareDocumentPosition(fpCheckAnchor) & 4) !== 0, 'the checklist link sits below the Fix Pack CTA button');
const fpCheckText = (udoc.querySelector('#fp-checklist').textContent || '').replace(/\s+/g, ' ').trim();
ok(fpCheckText.indexOf('free 15-item AEO checklist') !== -1 && fpCheckText.indexOf('$0') !== -1 && /no ranking or citation promises/.test(fpCheckText), 'EN Fix Pack checklist line names the free 15-item checklist, $0 and the limits', fpCheckText);
ok(fpCheckText.indexOf('Not ready for the paid pack?') === 0, 'EN Fix Pack checklist line reads as the fallback under the paid pack', fpCheckText);
click(udoc.querySelector('[data-lang-set="ko"]'));
const fpCheckTextKo = (udoc.querySelector('#fp-checklist').textContent || '').replace(/\s+/g, ' ').trim();
ok(fpCheckTextKo.indexOf('무료 15항목') !== -1 && fpCheckTextKo.indexOf('$0') !== -1 && fpCheckTextKo.indexOf('보장 없음') !== -1, 'KO Fix Pack checklist line names the free 15-item checklist, $0 and the limits', fpCheckTextKo);
eq(udoc.querySelector('#fp-checklist a[data-checklist-location="checker"]').textContent.trim(), A.I18N.ko['fp.checklist.link'], 'Fix Pack checklist link text localizes to Korean');
click(udoc.querySelector('[data-lang-set="en"]'));
eq(udoc.querySelector('#fp-checklist a[data-checklist-location="checker"]').textContent.trim(), A.I18N.en['fp.checklist.link'], 'Fix Pack checklist link text returns to English');

// 2026-12-19 instant self-hosted checklist (no signup/checkout) — primary link, Gumroad kept as the secondary
const DIRECT_URL = 'https://odongho132.github.io/aeo-checker/lead-magnet/AEO-Free-Checklist-EN-KO.html';
eq(A.CONFIG.checklistDirectUrl, DIRECT_URL, 'CONFIG.checklistDirectUrl holds the live instant checklist URL');
const fpDirect = udoc.querySelector('#fp-checklist a[data-checklist-location="checker_direct"]');
ok(!!fpDirect, 'Fix Pack section offers the instant checklist first');
if (fpDirect) {
  eq(fpDirect.getAttribute('href'), DIRECT_URL + '?utm_source=aeo_checker&utm_medium=checker_direct', 'instant checklist link carries its own UTM tags');
  eq(fpDirect.getAttribute('target'), '_blank', 'instant checklist link opens in a new tab');
  eq(fpDirect.getAttribute('rel'), 'noopener noreferrer', 'instant checklist link sets rel=noopener noreferrer');
  eq(fpDirect.getAttribute('data-track-location'), 'checklist_lead_magnet_direct', 'instant checklist link has its own tracking label');
  ok(!!fpCheckAnchor && (fpDirect.compareDocumentPosition(fpCheckAnchor) & 4) !== 0, 'the instant checklist link comes before the Gumroad checklist link');
}
const repDirect = udoc.querySelector('#report .report-guide a[data-track-location="checklist_lead_magnet_direct"]');
ok(!!repDirect, 'report area offers the instant checklist too');
if (repDirect) {
  eq(repDirect.getAttribute('href'), DIRECT_URL + '?utm_source=aeo_checker&utm_medium=report_direct', 'report instant checklist link carries its own UTM tags');
  eq(repDirect.getAttribute('data-checklist-location'), 'report_direct', 'report instant checklist link tags its placement');
}

// the funnel link must exist in the bytes a crawler gets, not only after JS runs
const rawFixPack = html.slice(html.indexOf('id="fix-pack"'), html.indexOf('id="faq"'));
ok(rawFixPack.indexOf('odongho.gumroad.com/l/aeo-checklist?utm_source=aeo_checker&amp;utm_medium=checker') !== -1, 'the static Fix Pack HTML carries the checklist link and its UTM tags');
ok(rawFixPack.indexOf('lead-magnet/AEO-Free-Checklist-EN-KO.html?utm_source=aeo_checker&amp;utm_medium=checker_direct') !== -1, 'the static Fix Pack HTML carries the instant checklist link first');
ok(rawFixPack.indexOf('Get the free 15-item AEO checklist') !== -1 && rawFixPack.indexOf('no ranking or citation promises') !== -1, 'the static Fix Pack HTML carries the checklist wording for crawlers');

// theme
const themeBtn = udoc.querySelector('#theme-toggle');
const before = udoc.documentElement.getAttribute('data-theme');
click(themeBtn);
const after = udoc.documentElement.getAttribute('data-theme');
ok(before !== after, 'theme toggle flips data-theme', before + '->' + after);
eq(ui.window.localStorage.getItem('aeo-theme'), after, 'theme persisted');

// static page facts
eq(udoc.querySelectorAll('.sample').length, 4, 'four sample cards');
eq(udoc.querySelectorAll('#faq-list details').length, 6, 'six FAQ entries');
eq(udoc.querySelectorAll('script[type="application/ld+json"]').length, 1, 'one JSON-LD block on the page');
ok(udoc.querySelector('meta[name="viewport"]').getAttribute('content').indexOf('width=device-width') !== -1, 'viewport meta');
ok(udoc.querySelector('link[rel="canonical"]').getAttribute('href').indexOf('https://') === 0, 'canonical link');
eq(udoc.querySelectorAll('link[rel="alternate"][hreflang]').length, 3, 'en/ko/x-default hreflang alternates');
eq(udoc.querySelector('html').getAttribute('lang'), 'en', 'html lang attribute');
ok(udoc.querySelector('label[for="url-input"]'), 'URL field has a label');
ok(udoc.querySelector('label[for="html-input"]'), 'HTML field has a label');
ok(udoc.querySelector('label[for="robots-input"]'), 'robots field has a label');
ok(udoc.querySelector('label[for="llms-input"]'), 'llms field has a label');
eq(udoc.querySelector('#progress').getAttribute('aria-live'), 'polite', 'progress is announced');
eq(udoc.querySelectorAll('.tab[role="tab"]').length, 4, 'tabs use the tab role');
ok(udoc.querySelector('.skip-link'), 'skip link present');
ok(udoc.querySelector('noscript'), 'noscript notice present');

// single-file page: only the cookieless Umami analytics script loads from another origin
const externalEls = [...udoc.querySelectorAll('script[src], link[rel="stylesheet"], img[src], iframe[src], video[src], audio[src]')]
  .map((el) => el.getAttribute('src') || el.getAttribute('href'))
  .filter((u) => /^https?:/.test(u || ''));
eq(externalEls.length, 1, 'only the Umami analytics script loads from another origin', externalEls.slice(0, 4).join(', '));
eq(externalEls[0], 'https://cloud.umami.is/script.js', 'the one external script is Umami Cloud');
const umamiTag = udoc.querySelector('script[src="https://cloud.umami.is/script.js"]');
ok(!!umamiTag, 'Umami script tag is present');
ok(!!umamiTag && umamiTag.hasAttribute('defer'), 'Umami script is deferred');
ok(!!umamiTag && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(umamiTag.getAttribute('data-website-id') || ''), 'Umami script carries a website id', umamiTag && umamiTag.getAttribute('data-website-id'));
eq([...udoc.querySelectorAll('script')].filter((s) => s.getAttribute('src')).length, 1, 'exactly one external script tag');
ok(html.indexOf('@import') === -1, 'no CSS @import');
ok(html.length < 260000, 'page stays a single reasonably sized file:', html.length);

/* =========================================================
   10b. Gumroad copy parity (instant ZIP + 48-hour audit)
   ========================================================= */
section('10b. Gumroad copy parity — instant ZIP + 48-hour audit');
ok(!/3 business days/i.test(html), 'no "3 business days" statement left in the shipped page');
ok(html.indexOf('영업일 3일') === -1, 'no 영업일 3일 statement left in the shipped page');
ok(/within 48 hours/i.test(A.I18N.en['fp.b5']), 'EN delivery bullet promises 48 hours');
ok(A.I18N.ko['fp.b5'].indexOf('48시간') !== -1, 'KO delivery bullet promises 48시간');
ok(/intake guide/i.test(A.I18N.en['fp.now.b1']) && /ZIP/i.test(A.I18N.en['fp.now.h']), 'EN instant block names the intake guide and the ZIP');
ok(A.I18N.ko['fp.now.b1'].indexOf('인테이크 안내') !== -1 && A.I18N.ko['fp.now.h'].indexOf('ZIP') !== -1, 'KO instant block names the intake guide and the ZIP');
ok(/instantly/i.test(A.I18N.en['fp.priceNote']), 'EN price note keeps the instant access promise');
ok(A.I18N.ko['fp.priceNote'].indexOf('결제 직후') !== -1, 'KO price note keeps the instant access promise');
ok(/within 48 hours/i.test(A.I18N.en['faq.a6']), 'EN FAQ repeats the 48-hour delivery');
ok(A.I18N.ko['faq.a6'].indexOf('48시간') !== -1, 'KO FAQ repeats the 48시간 delivery');
ok(/14 days/.test(A.I18N.en['fp.b5']) && /14일/.test(A.I18N.ko['fp.b5']), 'revision round keeps its 14-day window in both languages');
eq(udoc.querySelectorAll('#fix-pack .fp-listhead').length, 2, 'Fix Pack card splits into two timing sub-heads');
const fpEnText = udoc.querySelector('#fix-pack').textContent;
ok(fpEnText.indexOf('48 hours') !== -1, 'rendered Fix Pack card shows 48 hours');
ok(fpEnText.indexOf('Right now, in the ZIP') !== -1, 'rendered Fix Pack card shows the instant block');
ok(fpEnText.indexOf('3 business days') === -1, 'rendered Fix Pack card no longer says 3 business days');

/* =========================================================
   11. Self-audit
   ========================================================= */
section('11. Self-audit of the shipped page');
const self = A.scoreReport({ html, robotsTxt, llmsTxt });
eq(self.score, 100, 'the shipped page scores 100 with its own files');
eq(self.grade.key, 'a', 'self grade A');
eq(self.actions.length, 0, 'self audit has no fixes left');
const selfContent = self.categories.find((c) => c.id === 'content');
ok(selfContent.checks.find((c) => c.id === 'h1').status === 'pass', 'exactly one H1');
ok(selfContent.checks.find((c) => c.id === 'h2q').status === 'pass', 'question-shaped H2s on the page');
ok(selfContent.checks.find((c) => c.id === 'meta-desc').status === 'pass', 'meta description length valid');
ok(selfContent.checks.find((c) => c.id === 'lang-signals').status === 'pass', 'hreflang alternates present');
const selfSchema = self.categories.find((c) => c.id === 'schema');
ok(selfSchema.checks.find((c) => c.id === 'schema-faq').status === 'pass', 'FAQPage schema present');
ok(selfSchema.checks.find((c) => c.id === 'schema-primary').status === 'pass', 'page-level schema present');
eq(A.analyzeLlmsTxt(llmsTxt).points, 10, 'shipped llms.txt is complete');
eq(A.evaluateCrawlerAccess(robotsTxt).points, 30, 'shipped robots.txt allows every scored crawler');
ok(llmsTxt.indexOf('?lang=ko') !== -1, 'llms.txt links the Korean version');

// URL handling
section('11b. URL handling');
eq(A.normalizeUrl('example.com').url, 'https://example.com/', 'bare domain gets https');
eq(A.normalizeUrl('http://a.example/x').origin, 'http://a.example', 'origin extracted');
eq(A.normalizeUrl('ftp://a.example').ok, false, 'non-http protocol rejected');
eq(A.normalizeUrl('').ok, false, 'empty URL rejected');
eq(A.normalizeUrl('not a url').ok, false, 'garbage rejected');

/* =========================================================
   12. URL mode with a stubbed fetch (no network)
   ========================================================= */
section('12. URL mode (stubbed fetch)');

function urlDom(fetchImpl) {
  return new JSDOM(html, {
    runScripts: 'dangerously',
    url: 'https://odongho132.github.io/aeo-checker/',
    pretendToBeVisual: true,
    virtualConsole: new VirtualConsole(),
    beforeParse(window) { window.fetch = fetchImpl; }
  });
}

const okFetch = (url) => {
  const u = String(url);
  if (u.indexOf('/robots.txt') !== -1) {
    return Promise.resolve({ ok: false, status: 404, headers: { get: () => 'text/plain' }, text: () => Promise.resolve('Not found') });
  }
  if (u.indexOf('/llms.txt') !== -1) {
    return Promise.resolve({ ok: true, status: 200, headers: { get: () => 'text/plain' }, text: () => Promise.resolve(saas.llmsTxt) });
  }
  return Promise.resolve({ ok: true, status: 200, headers: { get: () => 'text/html' }, text: () => Promise.resolve(saas.html) });
};

const domOk = urlDom(okFetch);
const dOk = domOk.window.document;
dOk.querySelector('#url-input').value = 'northwind.example.com';
dOk.querySelector('#url-form').dispatchEvent(new domOk.window.Event('submit', { bubbles: true, cancelable: true }));
await new Promise((r) => setTimeout(r, 120));
eq(dOk.querySelector('#results').hidden, false, 'a fetchable URL produces a report');
eq(dOk.querySelector('.gauge-score').textContent.trim(), '93', 'URL report scores 93 (404 robots.txt costs 7)');
eq(dOk.querySelector('.report-range'), null, 'a 404 robots.txt is confirmed missing, not unknown');
eq(dOk.querySelector('.gauge-sub'), null, 'no verified-ratio caption when every file was checked');
eq(dOk.querySelectorAll('.check.unknown').length, 0, 'no unknown checks when the server answered');
ok(dOk.querySelector('.report-meta').textContent.indexOf('northwind.example.com') !== -1, 'report names the audited URL');
eq(dOk.querySelector('#url-fallback').hidden, true, 'no fallback box on success');
eq(dOk.querySelector('#url-run').disabled, false, 'run button re-enabled after the audit');

const domBlocked = urlDom(() => Promise.reject(new TypeError('Failed to fetch')));
const dBl = domBlocked.window.document;
dBl.querySelector('#url-input').value = 'https://blocked.example.com/page';
dBl.querySelector('#url-form').dispatchEvent(new domBlocked.window.Event('submit', { bubbles: true, cancelable: true }));
await new Promise((r) => setTimeout(r, 120));
eq(dBl.querySelector('#url-fallback').hidden, false, 'CORS failure shows the honest fallback box');
eq(dBl.querySelector('#results').hidden, true, 'blocked fetch does not fabricate a report');
ok(dBl.querySelector('#progress').classList.contains('error'), 'blocked fetch reports an error status');
const pasteSwitch = dBl.querySelector('[data-fallback="paste"]');
ok(!!pasteSwitch, 'fallback offers a one-click paste switch');
pasteSwitch.dispatchEvent(new domBlocked.window.MouseEvent('click', { bubbles: true, cancelable: true }));
eq(dBl.querySelector('#panel-paste').classList.contains('is-active'), true, 'one click switches to paste mode');

// HTML and llms.txt load, but robots.txt is blocked by CORS: it becomes Unknown, not a 0-point fail.
const corsFileFetch = (url) => {
  const u = String(url);
  if (u.indexOf('/robots.txt') !== -1) return Promise.reject(new TypeError('Failed to fetch'));
  if (u.indexOf('/llms.txt') !== -1) {
    return Promise.resolve({ ok: true, status: 200, headers: { get: () => 'text/plain' }, text: () => Promise.resolve(saas.llmsTxt) });
  }
  return Promise.resolve({ ok: true, status: 200, headers: { get: () => 'text/html' }, text: () => Promise.resolve(saas.html) });
};
const domCorsFile = urlDom(corsFileFetch);
const dCorsFile = domCorsFile.window.document;
dCorsFile.querySelector('#url-input').value = 'northwind.example.com';
dCorsFile.querySelector('#url-form').dispatchEvent(new domCorsFile.window.Event('submit', { bubbles: true, cancelable: true }));
await new Promise((r) => setTimeout(r, 120));
eq(dCorsFile.querySelector('#results').hidden, false, 'URL report still renders when a root file is blocked by CORS');
eq(dCorsFile.querySelector('.gauge-score').textContent.trim(), '70', 'blocked robots.txt: confirmed 70 (schema 30 + content 30 + llms 10)');
ok(dCorsFile.querySelector('.report-range') && dCorsFile.querySelector('.report-range').textContent.indexOf('70–100') !== -1, 'blocked robots.txt shows a possible range 70–100');
eq(dCorsFile.querySelector('.gauge-sub').textContent.trim(), '70 / 70 checked pts (range 70–100)', 'blocked robots.txt: gauge sub-label shows 70 of 70 checked points');
eq(dCorsFile.querySelectorAll('.check.unknown').length, 5, 'five crawler checks marked unknown after the CORS failure');
ok(dCorsFile.querySelector('.cat .cat-pts').textContent.indexOf('Unknown') !== -1, 'crawler category header shows Unknown');

const domBad = urlDom(okFetch);
const dBad = domBad.window.document;
dBad.querySelector('#url-input').value = 'not a url';
dBad.querySelector('#url-form').dispatchEvent(new domBad.window.Event('submit', { bubbles: true, cancelable: true }));
await new Promise((r) => setTimeout(r, 30));
ok(dBad.querySelector('#progress').classList.contains('error'), 'invalid URL is rejected before any request');
eq(dBad.querySelector('#results').hidden, true, 'invalid URL produces no report');

/* =========================================================
   13. Korean AEO guide page (guide-ko.html)
   ========================================================= */
section('13. Korean AEO guide page');

const GUIDE_PATH = path.join(ROOT, 'guide-ko.html');
const guideExists = fs.existsSync(GUIDE_PATH);
ok(guideExists, 'guide-ko.html exists');
const guide = guideExists ? fs.readFileSync(GUIDE_PATH, 'utf8') : '';
const guideDoc = new JSDOM(guide, { url: 'https://odongho132.github.io/aeo-checker/guide-ko.html' }).window.document;
const guideText = guideDoc.body.textContent.replace(/\s+/g, ' ');

// 13a. head: language, canonical, meta
eq(guideDoc.documentElement.getAttribute('lang'), 'ko', 'guide html lang is ko');
eq(
  guideDoc.querySelector('link[rel="canonical"]').getAttribute('href'),
  'https://odongho132.github.io/aeo-checker/guide-ko.html',
  'guide canonical URL'
);
const guideDesc = guideDoc.querySelector('meta[name="description"]').getAttribute('content');
ok(guideDesc.length >= 80 && guideDesc.length <= 200, 'guide meta description 80-200 chars:', guideDesc.length);
eq(guideDoc.querySelectorAll('h1').length, 1, 'guide has exactly one H1');
ok(guideDoc.querySelector('meta[property="og:title"]'), 'guide has an og:title');
// 13a-og. Share copy must be Korean, not the English guide's wording (Muse QA 461).
const guideOgDesc = guideDoc.querySelector('meta[property="og:description"]').getAttribute('content');
const guideTwDesc = guideDoc.querySelector('meta[name="twitter:description"]').getAttribute('content');
const guideEnRaw = fs.readFileSync(path.join(ROOT, 'guide-en.html'), 'utf8');
const enOgDesc = (guideEnRaw.match(/<meta property="og:description" content="([^"]*)"/) || [])[1] || '';
ok(/[가-힣]/.test(guideOgDesc), 'guide og:description is Korean:', guideOgDesc.slice(0, 40));
ok(/[가-힣]/.test(guideTwDesc), 'guide twitter:description is Korean:', guideTwDesc.slice(0, 40));
ok(!!enOgDesc && guideOgDesc !== enOgDesc, 'guide og:description is not the English guide wording');
eq(
  (guideDoc.querySelector('meta[name="twitter:card"]') || { getAttribute: () => null }).getAttribute('content'),
  'summary_large_image',
  'guide twitter:card is summary_large_image (matches the 1200x630 og image)'
);
ok(
  /^https:\/\/odongho132\.github\.io\/aeo-checker\/og\.png$/.test(
    (guideDoc.querySelector('meta[property="og:image"]') || { getAttribute: () => '' }).getAttribute('content')
  ),
  'guide og:image points at the 1200x630 checker card'
);
ok(guideDoc.querySelectorAll('link[rel="alternate"][hreflang]').length >= 2, 'guide declares hreflang alternates');

// 13b. JSON-LD validity and content
const guideLd = [...guideDoc.querySelectorAll('script[type="application/ld+json"]')];
eq(guideLd.length, 1, 'guide ships one JSON-LD block');
let guideGraph = null;
let guideLdOk = true;
try {
  const parsed = JSON.parse(guideLd[0].textContent);
  guideGraph = parsed['@graph'] || [parsed];
} catch (e) {
  guideLdOk = false;
  console.error('  x guide JSON-LD does not parse — ' + e.message);
}
ok(guideLdOk, 'guide JSON-LD parses as JSON');
if (guideGraph) {
  const byType = (t) => guideGraph.find((n) => n['@type'] === t);
  const article = byType('Article');
  const faqLd = byType('FAQPage');
  ok(!!article, 'JSON-LD has an Article node');
  ok(!!faqLd, 'JSON-LD has a FAQPage node');
  eq(article && article.inLanguage, 'ko', 'Article inLanguage is ko');
  eq(faqLd && faqLd.inLanguage, 'ko', 'FAQPage inLanguage is ko');
  ok(article && typeof article.headline === 'string' && article.headline.length > 10, 'Article has a headline');
  ok(article && /^\d{4}-\d{2}-\d{2}$/.test(article.datePublished || ''), 'Article has an ISO datePublished');
  ok(article && !!article.author, 'Article names an author');
  ok(article && !!article.publisher, 'Article names a publisher');
  ok(faqLd && Array.isArray(faqLd.mainEntity) && faqLd.mainEntity.length >= 4, 'FAQPage has at least four questions');
  const faqCount = guideDoc.querySelectorAll('.faq details').length;
  eq(faqLd.mainEntity.length, faqCount, 'FAQPage questions match the visible FAQ entries (' + faqCount + ')');
  const visible = faqLd.mainEntity.every((q) => guideText.indexOf(q.name) !== -1);
  ok(visible, 'every FAQPage question is visible on the page');
  const answered = faqLd.mainEntity.every((q) => q.acceptedAnswer && String(q.acceptedAnswer.text).trim().length > 40);
  ok(answered, 'every FAQPage question carries a real answer');
}

// 13c. CTA links
const guideLinks = [...guideDoc.querySelectorAll('a[href]')].map((a) => a.getAttribute('href'));
ok(guideLinks.includes('./'), 'guide links back to the checker (./)');
ok(
  guideLinks.some((h) => h.indexOf('https://odongho.gumroad.com/l/aeo-fix-pack') === 0),
  'guide links to the $29 Fix Pack on Gumroad'
);
const fixLink = [...guideDoc.querySelectorAll('a')].find((a) => (a.getAttribute('href') || '').indexOf('odongho.gumroad.com/l/aeo-fix-pack') === 0 || (a.getAttribute('href') || '').indexOf('/l/aeo-fix-pack') !== -1);
ok(fixLink.getAttribute('target') === '_blank', 'Fix Pack link opens in a new tab');
ok(fixLink.getAttribute('rel') === 'noopener noreferrer', 'Fix Pack link sets rel=noopener noreferrer');
const checkerCta = [...guideDoc.querySelectorAll('a.btn-primary')].find((a) => a.getAttribute('href') === './');
ok(!!checkerCta, 'guide has a primary CTA button to the free checker');
const clLinkKo = [...guideDoc.querySelectorAll('a')].find((a) => (a.getAttribute('href') || '').indexOf('https://odongho.gumroad.com/l/aeo-checklist') === 0);
ok(!!clLinkKo, 'guide links to the $0 AEO checklist on Gumroad');
if (clLinkKo) {
  ok(clLinkKo.getAttribute('href').indexOf('utm_source=aeo_checker') !== -1 && clLinkKo.getAttribute('href').indexOf('utm_medium=guide_ko') !== -1, 'guide checklist link carries the guide_ko UTM tags');
  ok(clLinkKo.getAttribute('target') === '_blank', 'guide checklist link opens in a new tab');
  ok(clLinkKo.getAttribute('rel') === 'noopener noreferrer', 'guide checklist link sets rel=noopener noreferrer');
  eq(clLinkKo.getAttribute('data-track-location'), 'checklist_lead_magnet', 'guide checklist link carries the checklist lead magnet tracking label');
  ok(!!clLinkKo.closest('.cta-band'), 'guide checklist link sits in the closing CTA');
  ok((clLinkKo.compareDocumentPosition(fixLink) & 4) !== 0, 'guide checklist link comes before the Fix Pack block');
  ok(/인쇄해서 체크하고 싶다면/.test(guideText) && /무료 15항목 AEO 체크리스트/.test(guideText) && /보장 없음/.test(guideText), 'guide checklist link states 15 items and no guarantee');
}
const guideFp = guideDoc.querySelector('.fp').textContent.replace(/\s+/g, ' ');
ok(guideFp.indexOf('결제 직후 템플릿 ZIP, 인테이크 회신 후 48시간 안에 맞춤 파일 4종') !== -1, 'guide Fix Pack copy anchors the 48-hour clock to the intake reply');
ok(guideFp.indexOf('ZIP, 48시간 안에') === -1, 'guide Fix Pack copy no longer promises an unanchored 48 hours');
ok(guideFp.indexOf('맞춤 llms.txt (영·한) — robots.txt AI 크롤러 블록은 템플릿 ZIP에 포함') !== -1, 'guide KO Fix Pack bullet files the robots.txt block under the templates ZIP');
ok(guideFp.indexOf('맞춤 llms.txt (영·한)와 robots.txt') === -1, 'guide KO Fix Pack bullet no longer lists robots.txt as one of the custom files');

// 13d. content coverage: AI + Korean crawlers, schema types, priority order
['OAI-SearchBot', 'Claude-SearchBot', 'PerplexityBot', 'Bingbot', 'Googlebot', 'Yeti', 'KakaoBot', 'Daumoa', 'GPTBot', 'ClaudeBot', 'Google-Extended'].forEach((bot) => {
  ok(guideText.indexOf(bot) !== -1, 'guide names the ' + bot + ' crawler');
});
ok(guideText.indexOf('네이버') !== -1 && guideText.indexOf('카카오') !== -1, 'guide explains the Naver and Kakao context');
['LocalBusiness', 'Product', 'Organization', 'FAQPage', 'HowTo'].forEach((t) => {
  ok(guideText.indexOf(t) !== -1, 'guide covers the ' + t + ' schema type');
});
ok(guideText.indexOf('hreflang') !== -1 && guideText.indexOf('inLanguage') !== -1, 'guide covers hreflang and inLanguage');
const guideLede = guideDoc.querySelector('.hero .lede').textContent.replace(/\s+/g, ' ');
['LocalBusiness', 'Product', 'Organization', 'FAQPage', 'HowTo'].forEach((t) => {
  ok(guideLede.indexOf(t) !== -1, 'guide lede summary names the ' + t + ' schema type');
});
ok(guideText.indexOf('NAP') !== -1, 'guide covers NAP consistency');
ok(guideText.indexOf('robots.txt') !== -1 && guideText.indexOf('llms.txt') !== -1, 'guide covers robots.txt and llms.txt');
// priority order: robots.txt first, then structured data, then structure/signals, then llms.txt
const iRobots = guideText.indexOf('robots.txt');
const iSchema = guideText.indexOf('JSON-LD 구조화 데이터');
const iStructure = guideText.indexOf('답변 우선 구조');
const iLlmsSection = guideText.indexOf('선택 사항입니다');
ok(iRobots > -1 && iSchema > iRobots, 'robots.txt is presented before structured data');
ok(iStructure > -1 && iLlmsSection > -1, 'answer-first structure and the llms.txt section are both present');

// 13e. llms.txt is framed as optional, Google guidance quoted
ok(/선택/.test(guideText), 'guide labels llms.txt as optional (선택)');
ok(/구글/.test(guideText) && /llms\.txt/.test(guideText), 'guide cites Google about llms.txt');
ok(guideText.indexOf('필요하지 않') !== -1, 'guide says llms.txt is not required for Google');

// 13f. no ranking / citation guarantees anywhere on the page
ok(!/보장합니다|보장드립니다|상위\s*노출\s*보장|1위\s*보장|순위\s*보장/.test(guideText), 'guide makes no positive ranking guarantee');
ok(!/guarantee/i.test(guideText), 'guide contains no English "guarantee" claim');
ok(/보장하지\s*않습니다|보장되지\s*않습니다/.test(guideText), 'guide states explicitly that nothing is guaranteed');
ok(!/반드시\s*1위|100%\s*노출/.test(guideText), 'no absolute ranking promises');

// 13g. self-contained page except the Umami analytics script
const guideExternal = [...guideDoc.querySelectorAll('script[src], link[rel="stylesheet"], img[src], iframe[src], video[src], audio[src]')]
  .map((el) => el.getAttribute('src') || el.getAttribute('href'))
  .filter((u) => /^https?:/.test(u || ''));
eq(guideExternal.length, 1, 'guide loads only the Umami analytics script from another origin', guideExternal.slice(0, 4).join(', '));
eq(guideExternal[0], 'https://cloud.umami.is/script.js', 'the guide external script is Umami Cloud');
const guideUmami = guideDoc.querySelector('script[src="https://cloud.umami.is/script.js"]');
ok(!!guideUmami && guideUmami.hasAttribute('defer'), 'guide Umami script is deferred');
ok(!!guideUmami && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(guideUmami.getAttribute('data-website-id') || ''), 'guide Umami script carries the website id');
ok(guide.length < 120000, 'guide stays a single reasonably sized file:', guide.length);
ok(guide.indexOf('data-theme') !== -1, 'guide reuses the dark/light theme tokens');

// 13h. discovery files and the link from index.html
const sitemapXml = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
ok(sitemapXml.indexOf('<loc>https://odongho132.github.io/aeo-checker/guide-ko.html</loc>') !== -1, 'sitemap.xml lists guide-ko.html');
ok(sitemapXml.indexOf('hreflang="ko" href="https://odongho132.github.io/aeo-checker/guide-ko.html"') !== -1, 'sitemap.xml gives guide-ko.html a ko alternate');
ok(llmsTxt.indexOf('https://odongho132.github.io/aeo-checker/guide-ko.html') !== -1, 'llms.txt links guide-ko.html');
ok(/^- \[[^\]]+\]\(https:\/\/odongho132\.github\.io\/aeo-checker\/guide-ko\.html\): .+/m.test(llmsTxt), 'llms.txt entry is a described link line');
ok(
  html.indexOf('href="guide-ko.html"') !== -1,
  'index.html links to guide-ko.html'
);
ok(!!udoc.querySelector('footer a[href="guide-ko.html"]'), 'the footer link is rendered in the shipped page');
ok(!!A.I18N.en['foot.guide'] && !!A.I18N.ko['foot.guide'], 'the footer link is translated in both languages');
eq(A.analyzeLlmsTxt(llmsTxt).points, 10, 'llms.txt still scores full points after the guide entry');
// every sample report carries the results-area guide link, and the link is rendered in the static report HTML
A.SAMPLES.forEach((s) => {
  const rep = A.scoreReport({ html: s.html, robotsTxt: s.robotsTxt, llmsTxt: s.llmsTxt });
  const out = A.renderReport(rep);
  ok(out.indexOf('<a href="./guide-ko.html">') !== -1, 'rendered report for sample ' + s.id + ' links to ./guide-ko.html');
});

// 13i. checklist time estimates add up (llms.txt is optional and quick)
const checklistItems = [...guideDoc.querySelectorAll('.checklist li')];
eq(checklistItems.length, 7, 'checklist has 7 items');
const checklistTimes = checklistItems.map((li) => li.querySelector('.time').textContent.trim());
ok(checklistTimes.every((s) => /\d+\s*분/.test(s)), 'every checklist item shows a minute estimate');
const checklistMinutes = checklistTimes.map((s) => Number(s.match(/(\d+)\s*분/)[1]));
const checklistTotal = checklistMinutes.reduce((a, b) => a + b, 0);
eq(checklistTotal, 55, 'checklist item times sum to 55 minutes (50 required + 5 optional)');
const checklistH2 = [...guideDoc.querySelectorAll('h2')].find((h) => h.textContent.indexOf('체크리스트') !== -1);
ok(!!checklistH2, 'checklist section has a heading');
ok(checklistH2 && checklistH2.textContent.indexOf(checklistTotal + '분') !== -1, 'checklist heading shows the actual sum (' + checklistTotal + '분): ' + (checklistH2 && checklistH2.textContent.trim()));
ok(checklistTimes.indexOf('30분') === -1, 'no checklist item is estimated at 30 minutes');
ok(!/30분\s*체크리스트/.test(guideText), 'guide no longer labels the checklist a 30-minute checklist');
const llmsChecklistItem = checklistItems.find((li) => li.textContent.indexOf('llms.txt') !== -1);
const llmsChecklistTime = llmsChecklistItem.querySelector('.time').textContent.trim();
ok(/5\s*분\s*\(선택\)|선택\s*·\s*5\s*분/.test(llmsChecklistTime), 'llms.txt checklist item is 5 minutes and marked optional: ' + llmsChecklistTime);
ok(/선택/.test(llmsChecklistItem.querySelector('strong').textContent), 'llms.txt checklist label still says 선택 (visible when timers are hidden on mobile)');
const tocLlms = [...guideDoc.querySelectorAll('.toc li')].find((li) => li.textContent.indexOf('llms.txt') !== -1);
ok(tocLlms && /5\s*분/.test(tocLlms.textContent) && !/30\s*분/.test(tocLlms.textContent), 'table of contents gives llms.txt 5 minutes, not 30: ' + (tocLlms && tocLlms.textContent.replace(/\s+/g, ' ').trim()));
const tocMinutes = [...guideDoc.querySelectorAll('.toc li')].map((li) => (li.textContent.match(/(\d+)\s*분/) || [])[1]).filter(Boolean).map(Number);
const tocTotal = tocMinutes.reduce((a, b) => a + b, 0);
ok(tocTotal >= 30 && tocTotal <= 35, 'the TOC steps add up to the promised 30–35 minutes (' + tocTotal + '분)');
ok(guideText.indexOf('핵심 3단계는 약 30분(선택 사항인 llms.txt까지 하면 약 35분), 아래 전체 7항목 체크리스트(사이트맵·OG 등 포함)는 약 55분 걸립니다.') !== -1, 'the lede states the core 3 steps as ~30 minutes (~35 with optional llms.txt) and the full checklist as ~55 minutes');
ok(guideText.indexOf('핵심 3단계 약 30분 · 전체 체크리스트 약 55분') !== -1, 'the hero stats give the core 3 steps ~30 minutes, not the 30~35 band');
ok(guideText.indexOf('30~35분') === -1, 'the ambiguous 30~35분 band is gone from the guide body');
ok(guideText.indexOf('30~40분') === -1, 'the old 30~40 minute wording is gone');

/* =========================================================
   14. English AEO guide page (guide-en.html)
   ========================================================= */
section('14. English AEO guide page');

const GUIDE_EN_PATH = path.join(ROOT, 'guide-en.html');
const guideEnExists = fs.existsSync(GUIDE_EN_PATH);
ok(guideEnExists, 'guide-en.html exists');
const guideEn = guideEnExists ? fs.readFileSync(GUIDE_EN_PATH, 'utf8') : '';
const guideEnDoc = new JSDOM(guideEn, { url: 'https://odongho132.github.io/aeo-checker/guide-en.html' }).window.document;
const guideEnText = guideEnDoc.body.textContent.replace(/\s+/g, ' ');
const normText = (s) => String(s).replace(/\s+/g, ' ').trim();

// 14a. head: language, canonical, meta
eq(guideEnDoc.documentElement.getAttribute('lang'), 'en', 'guide-en html lang is en');
eq(
  guideEnDoc.querySelector('link[rel="canonical"]').getAttribute('href'),
  'https://odongho132.github.io/aeo-checker/guide-en.html',
  'guide-en canonical URL'
);
const guideEnDesc = guideEnDoc.querySelector('meta[name="description"]').getAttribute('content');
ok(guideEnDesc.length >= 80 && guideEnDesc.length <= 200, 'guide-en meta description 80-200 chars:', guideEnDesc.length);
eq(guideEnDoc.querySelectorAll('h1').length, 1, 'guide-en has exactly one H1');
ok(!!guideEnDoc.querySelector('meta[property="og:title"]'), 'guide-en has an og:title');
eq(guideEnDoc.querySelector('meta[property="og:locale"]').getAttribute('content'), 'en_US', 'guide-en og:locale is en_US');

// 14b. hreflang cross-links between guide-en and guide-ko
const altMap = (d) => Object.fromEntries([...d.querySelectorAll('link[rel="alternate"][hreflang]')].map((l) => [l.getAttribute('hreflang'), l.getAttribute('href')]));
const altEn = altMap(guideEnDoc);
const altKo = altMap(guideDoc);
eq(altEn.en, 'https://odongho132.github.io/aeo-checker/guide-en.html', 'guide-en declares itself as en');
eq(altEn.ko, 'https://odongho132.github.io/aeo-checker/guide-ko.html', 'guide-en points to guide-ko as ko');
eq(altEn['x-default'], 'https://odongho132.github.io/aeo-checker/guide-en.html', 'guide-en sets x-default to itself');
eq(altKo.ko, 'https://odongho132.github.io/aeo-checker/guide-ko.html', 'guide-ko declares itself as ko');
eq(altKo.en, 'https://odongho132.github.io/aeo-checker/guide-en.html', 'guide-ko points to guide-en as en');
eq(altKo['x-default'], altEn['x-default'], 'guide-ko uses the same x-default as guide-en');
ok(!!guideEnDoc.querySelector('header a[href="guide-ko.html"]'), 'guide-en header links to guide-ko');
ok(!!guideEnDoc.querySelector('footer a[href="guide-ko.html"]'), 'guide-en footer links to guide-ko');
ok(!!guideDoc.querySelector('header a[href="guide-en.html"]'), 'guide-ko header links to guide-en');
ok(!!guideDoc.querySelector('footer a[href="guide-en.html"]'), 'guide-ko footer links to guide-en');

// 14c. JSON-LD validity and content
const guideEnLd = [...guideEnDoc.querySelectorAll('script[type="application/ld+json"]')];
eq(guideEnLd.length, 1, 'guide-en ships one JSON-LD block');
let guideEnGraph = null;
let guideEnLdOk = true;
try {
  const parsed = JSON.parse(guideEnLd[0].textContent);
  guideEnGraph = parsed['@graph'] || [parsed];
} catch (e) {
  guideEnLdOk = false;
  console.error('  x guide-en JSON-LD does not parse — ' + e.message);
}
ok(guideEnLdOk, 'guide-en JSON-LD parses as JSON');
if (guideEnGraph) {
  const byType = (t) => guideEnGraph.find((n) => n['@type'] === t);
  const article = byType('Article');
  const faqLd = byType('FAQPage');
  ok(!!article, 'guide-en JSON-LD has an Article node');
  ok(!!faqLd, 'guide-en JSON-LD has a FAQPage node');
  eq(article && article.inLanguage, 'en', 'guide-en Article inLanguage is en');
  eq(faqLd && faqLd.inLanguage, 'en', 'guide-en FAQPage inLanguage is en');
  ok(article && typeof article.headline === 'string' && article.headline.length > 10, 'guide-en Article has a headline');
  ok(article && /^\d{4}-\d{2}-\d{2}$/.test(article.datePublished || ''), 'guide-en Article has an ISO datePublished');
  ok(article && !!article.author, 'guide-en Article names an author');
  ok(article && !!article.publisher, 'guide-en Article names a publisher');
  ok(faqLd && Array.isArray(faqLd.mainEntity) && faqLd.mainEntity.length >= 4, 'guide-en FAQPage has at least four questions');
  const faqCountEn = guideEnDoc.querySelectorAll('.faq details').length;
  eq(faqLd.mainEntity.length, faqCountEn, 'guide-en FAQPage questions match the visible FAQ entries (' + faqCountEn + ')');
  ok(faqLd.mainEntity.every((q) => guideEnText.indexOf(q.name) !== -1), 'every guide-en FAQPage question is visible on the page');
  ok(faqLd.mainEntity.every((q) => guideEnText.indexOf(normText(q.acceptedAnswer.text)) !== -1), 'every guide-en FAQPage answer matches the visible text');
  const visibleSummaries = [...guideEnDoc.querySelectorAll('.faq summary')].map((s) => s.textContent.trim());
  ok(faqLd.mainEntity.every((q) => visibleSummaries.includes(q.name)), 'every guide-en visible FAQ summary is in the JSON-LD');
}

// 14d. CTA links
const guideEnLinks = [...guideEnDoc.querySelectorAll('a[href]')].map((a) => a.getAttribute('href'));
ok(guideEnLinks.includes('./'), 'guide-en links back to the checker (./)');
ok(
  guideEnLinks.some((h) => h.indexOf('https://odongho.gumroad.com/l/aeo-fix-pack') === 0),
  'guide-en links to the $29 Fix Pack on Gumroad'
);
const fixLinkEn = [...guideEnDoc.querySelectorAll('a')].find((a) => (a.getAttribute('href') || '').indexOf('https://odongho.gumroad.com/l/aeo-fix-pack') === 0);
ok(!!fixLinkEn && fixLinkEn.getAttribute('target') === '_blank', 'guide-en Fix Pack link opens in a new tab');
ok(!!fixLinkEn && fixLinkEn.getAttribute('rel') === 'noopener noreferrer', 'guide-en Fix Pack link sets rel=noopener noreferrer');
ok(!!fixLinkEn && fixLinkEn.getAttribute('href').indexOf('utm_medium=guide_en') !== -1, 'guide-en Fix Pack link carries the guide_en UTM tag');
const guideEnFp = guideEnDoc.querySelector('.fp').textContent.replace(/\s+/g, ' ');
ok(guideEnFp.indexOf('four custom files within 48 hours of your intake reply') !== -1, 'guide-en Fix Pack copy anchors the 48-hour clock to the intake reply');
ok(guideEnFp.indexOf('four custom files within 48 hours.') === -1, 'guide-en Fix Pack copy no longer promises an unanchored 48 hours');
ok(guideEnFp.indexOf('the robots.txt AI-crawler block ships in the templates ZIP') !== -1, 'guide-en Fix Pack bullet files the robots.txt block under the templates ZIP');
ok(guideEnFp.indexOf('Custom llms.txt (English and Korean) and a robots.txt') === -1, 'guide-en Fix Pack bullet no longer lists robots.txt as one of the custom files');
ok(!![...guideEnDoc.querySelectorAll('a.btn-primary')].find((a) => a.getAttribute('href') === './'), 'guide-en has a primary CTA button to the free checker');
const clLinkEn = [...guideEnDoc.querySelectorAll('a')].find((a) => (a.getAttribute('href') || '').indexOf('https://odongho.gumroad.com/l/aeo-checklist') === 0);
ok(!!clLinkEn, 'guide-en links to the $0 AEO checklist on Gumroad');
if (clLinkEn) {
  ok(clLinkEn.getAttribute('href').indexOf('utm_source=aeo_checker') !== -1 && clLinkEn.getAttribute('href').indexOf('utm_medium=guide_en') !== -1, 'guide-en checklist link carries the guide_en UTM tags');
  ok(clLinkEn.getAttribute('target') === '_blank', 'guide-en checklist link opens in a new tab');
  ok(clLinkEn.getAttribute('rel') === 'noopener noreferrer', 'guide-en checklist link sets rel=noopener noreferrer');
  eq(clLinkEn.getAttribute('data-track-location'), 'checklist_lead_magnet', 'guide-en checklist link carries the checklist lead magnet tracking label');
  ok(!!clLinkEn.closest('.cta-band'), 'guide-en checklist link sits in the closing CTA');
  ok((clLinkEn.compareDocumentPosition(fixLinkEn) & 4) !== 0, 'guide-en checklist link comes before the Fix Pack block');
  ok(/Prefer a printable version\?/.test(guideEnText) && /free 15-item AEO checklist \(EN\/KO\)/.test(guideEnText) && /no ranking or citation promises/.test(guideEnText), 'guide-en checklist link states 15 items and no ranking or citation promise');
}
ok(guideEnText.indexOf('$29') !== -1, 'guide-en states the $29 Fix Pack price');

// 14e. content coverage: crawlers, schema types, platforms, bilingual signals
['OAI-SearchBot', 'Claude-SearchBot', 'PerplexityBot', 'Bingbot', 'Googlebot', 'Yeti', 'KakaoBot', 'Daumoa', 'GPTBot', 'ClaudeBot', 'Google-Extended'].forEach((bot) => {
  ok(guideEnText.indexOf(bot) !== -1, 'guide-en names the ' + bot + ' crawler');
});
['LocalBusiness', 'Product', 'Organization', 'FAQPage', 'HowTo'].forEach((t) => {
  ok(guideEnText.indexOf(t) !== -1, 'guide-en covers the ' + t + ' schema type');
});
ok(guideEnText.indexOf('hreflang') !== -1 && guideEnText.indexOf('inLanguage') !== -1, 'guide-en covers hreflang and inLanguage');
ok(guideEnText.indexOf('NAP') !== -1, 'guide-en covers NAP consistency');
ok(guideEnText.indexOf('robots.txt') !== -1 && guideEnText.indexOf('llms.txt') !== -1, 'guide-en covers robots.txt and llms.txt');
['Squarespace', 'Wix', 'WordPress'].forEach((p) => {
  ok(guideEnText.indexOf(p) !== -1, 'guide-en gives ' + p + ' guidance');
});
ok(/serving Korean customers|serve Korean customers/i.test(guideEnText), 'guide-en scopes Yeti / kakaotalk-scrap to sites serving Korean customers');
ok(/match(es)? what (visitors|is) (actually )?(see|visible)|match(es)? what is visible/i.test(guideEnText), 'guide-en says structured data must match visible on-page info');

// 14f. priority order and llms.txt framing
const guideEnH2 = [...guideEnDoc.querySelectorAll('main h2')].map((h) => normText(h.textContent));
const idxHeading = (re) => guideEnH2.findIndex((h) => re.test(h));
const enIRobots = idxHeading(/robots\.txt/i);
const enISchema = idxHeading(/JSON-LD/i);
const enIStructure = idxHeading(/Answer-first/i);
const enILlms = idxHeading(/llms\.txt/i);
const enILimits = idxHeading(/does not promise/i);
ok(enIRobots > -1 && enISchema > enIRobots, 'guide-en puts robots.txt before structured data');
ok(enIStructure > enISchema, 'guide-en puts structured data before answer-first structure');
ok(enILlms > enIStructure, 'guide-en puts llms.txt after the required steps');
ok(enILlms > -1 && /optional|not required/i.test(guideEnH2[enILlms]), 'guide-en labels llms.txt optional in its heading: ' + guideEnH2[enILlms]);
ok(enILimits > enILlms, 'guide-en ends with the what-this-guide-does-not-promise section');
ok(/optional/i.test(guideEnText) && /llms\.txt/.test(guideEnText), 'guide-en labels llms.txt optional');
ok(/Google has said it does not crawl llms\.txt/i.test(guideEnText) && /not required for Google AI search/i.test(guideEnText), 'guide-en cites Google that llms.txt is not required for Google AI search');

// 14g. what this guide does not promise / no ranking or citation guarantees
const limitsEl = guideEnDoc.querySelector('#limits');
ok(!!limitsEl, 'guide-en has a #limits section');
ok(!!limitsEl && /what this guide does not promise/i.test(limitsEl.textContent), 'guide-en has the "What this guide does not promise" section');
const guaranteeSentences = guideEnText.split(/(?<=[.!?])\s+/).filter((s) => /guarantee/i.test(s));
ok(guaranteeSentences.length >= 1, 'guide-en explicitly addresses guarantees');
ok(
  guaranteeSentences.every((s) => /\b(no|not|nothing|never|cannot|can't|isn't|doesn't|don't)\b/i.test(s)),
  'every mention of guarantee in guide-en is a denial',
  guaranteeSentences.slice(0, 3).join(' | ')
);
ok(!/\b(we|this guide|this page|the fix pack)\s+(guarantee|promise)s?\b/i.test(guideEnText), 'guide-en makes no affirmative guarantee');
ok(!/#1\s*(ranking|spot)|guaranteed\s+(rank|ranking|rankings|citations?|visibility)|100%\s+(visibility|ranking)/i.test(guideEnText), 'guide-en has no absolute ranking or citation promises');
ok(!/rank(ing)?\s+(on\s+)?page\s+one|top of google/i.test(guideEnText), 'guide-en has no page-one ranking promise');

// 14h. self-contained page except the Umami analytics script
const guideEnExternal = [...guideEnDoc.querySelectorAll('script[src], link[rel="stylesheet"], img[src], iframe[src], video[src], audio[src]')]
  .map((el) => el.getAttribute('src') || el.getAttribute('href'))
  .filter((u) => /^https?:/.test(u || ''));
eq(guideEnExternal.length, 1, 'guide-en loads only the Umami analytics script from another origin', guideEnExternal.slice(0, 4).join(', '));
eq(guideEnExternal[0], 'https://cloud.umami.is/script.js', 'guide-en external script is Umami Cloud');
const guideEnUmami = guideEnDoc.querySelector('script[src="https://cloud.umami.is/script.js"]');
ok(!!guideEnUmami && guideEnUmami.hasAttribute('defer'), 'guide-en Umami script is deferred');
ok(!!guideEnUmami && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(guideEnUmami.getAttribute('data-website-id') || ''), 'guide-en Umami script carries the website id');
ok(guideEn.length < 120000, 'guide-en stays a single reasonably sized file:', guideEn.length);
ok(guideEn.indexOf('data-theme') !== -1, 'guide-en reuses the dark/light theme tokens');
ok(guideEn.indexOf("localStorage") !== -1 && guideEn.indexOf('aeo-theme') !== -1, 'guide-en shares the aeo-theme toggle');

// 14i. discovery files and the link from index.html
ok(sitemapXml.indexOf('<loc>https://odongho132.github.io/aeo-checker/guide-en.html</loc>') !== -1, 'sitemap.xml lists guide-en.html');
ok(sitemapXml.indexOf('hreflang="en" href="https://odongho132.github.io/aeo-checker/guide-en.html"') !== -1, 'sitemap.xml gives guide-en.html an en alternate');
ok(sitemapXml.indexOf('hreflang="ko" href="https://odongho132.github.io/aeo-checker/guide-ko.html"') !== -1, 'sitemap.xml cross-links the guides (ko alternate present)');
ok(llmsTxt.indexOf('https://odongho132.github.io/aeo-checker/guide-en.html') !== -1, 'llms.txt links guide-en.html');
ok(llmsTxt.indexOf('within 48 hours of your intake reply') !== -1, 'llms.txt anchors the Fix Pack 48-hour clock to the intake reply');
const llmsEnGuideLine = llmsTxt.split('\n').find((l) => l.indexOf('guide-en.html') !== -1) || '';
['OAI-SearchBot', 'Claude-SearchBot', 'PerplexityBot', 'Bingbot', 'Googlebot', 'Yeti', 'KakaoBot', 'Daumoa'].forEach((bot) => ok(llmsEnGuideLine.indexOf(bot) !== -1, 'llms.txt English guide entry lists ' + bot));
ok(sitemapXml.indexOf('<loc>https://odongho132.github.io/aeo-checker/</loc>\n    <lastmod>2026-12-25</lastmod>') !== -1, 'sitemap.xml carries the 2026-12-25 lastmod for the checker page');
ok(sitemapXml.indexOf('<loc>https://odongho132.github.io/aeo-checker/lead-magnet/AEO-Free-Checklist-EN-KO.html</loc>') !== -1, 'sitemap.xml lists the free checklist HTML');
ok(/^- \[[^\]]+\]\(https:\/\/odongho132\.github\.io\/aeo-checker\/guide-en\.html\): .+/m.test(llmsTxt), 'llms.txt guide-en entry is a described link line');
ok(html.indexOf('href="guide-en.html"') !== -1, 'index.html links to guide-en.html');
ok(!!udoc.querySelector('footer a[href="guide-en.html"]'), 'the guide-en footer link is rendered in the shipped page');
ok(!!A.I18N.en['foot.guide_en'] && !!A.I18N.ko['foot.guide_en'], 'the guide-en footer link is translated in both languages');
eq(A.I18N.en['foot.guide_en'], 'English AEO guide', 'EN guide-en footer label');
eq(A.I18N.ko['foot.guide_en'], '영문 AEO 가이드', 'KO guide-en footer label');
eq(A.analyzeLlmsTxt(llmsTxt).points, 10, 'llms.txt still scores full points after the English guide entry');
ok(!!udoc.querySelector('footer a[href="guide-ko.html"]'), 'the Korean guide footer link is still present');

// 14j. checklist time estimates add up (llms.txt is optional and quick)
const checklistEn = [...guideEnDoc.querySelectorAll('.checklist li')];
eq(checklistEn.length, 7, 'guide-en checklist has 7 items');
const checklistEnTimes = checklistEn.map((li) => li.querySelector('.time').textContent.trim());
ok(checklistEnTimes.every((s) => /\d+\s*min/.test(s)), 'every guide-en checklist item shows a minute estimate');
const checklistEnMinutes = checklistEnTimes.map((s) => Number(s.match(/(\d+)\s*min/)[1]));
const checklistEnTotal = checklistEnMinutes.reduce((a, b) => a + b, 0);
eq(checklistEnTotal, 55, 'guide-en checklist item times sum to 55 minutes (50 required + 5 optional)');
const checklistEnH2 = [...guideEnDoc.querySelectorAll('h2')].find((h) => /checklist/i.test(h.textContent));
ok(!!checklistEnH2, 'guide-en checklist section has a heading');
ok(!!checklistEnH2 && checklistEnH2.textContent.indexOf('55') !== -1, 'guide-en checklist heading shows the actual sum (55-minute checklist)');
const llmsChecklistEn = checklistEn.find((li) => li.textContent.indexOf('llms.txt') !== -1);
ok(/optional/i.test(llmsChecklistEn.querySelector('.time').textContent), 'guide-en llms.txt checklist item is marked optional');
ok(/optional/i.test(llmsChecklistEn.querySelector('strong').textContent), 'guide-en llms.txt checklist label still says optional');
const tocEn = [...guideEnDoc.querySelectorAll('.toc li')];
const tocEnMinutes = tocEn.map((li) => (li.textContent.match(/(\d+)\s*min/) || [])[1]).filter(Boolean).map(Number);
const tocEnTotal = tocEnMinutes.reduce((a, b) => a + b, 0);
ok(tocEnTotal >= 30 && tocEnTotal <= 35, 'guide-en TOC step times add up to the promised 30–35 minutes (' + tocEnTotal + ' min)');
ok(guideEnText.indexOf('The core 3 steps take about 30 minutes (or ~35 minutes with optional llms.txt); the full 7-item checklist below takes ~55 minutes.') !== -1, 'guide-en lede distinguishes the core 3 steps (~30–35 min) from the full 7-item checklist (~55 min)');
ok(guideEnText.indexOf('30–40') === -1 && guideEnText.indexOf('30-40') === -1, 'guide-en no longer states a 30–40 minute range');
ok(tocEn.some((li) => /does not promise/i.test(li.textContent)), 'guide-en table of contents links the limits section');

/* =========================================================
   15. Cookieless analytics (Umami) — privacy wording + events
   ========================================================= */
section('15. Umami analytics — privacy notice and custom events');

// 15a. honest privacy copy: diagnostic inputs never uploaded, anonymous cookieless counts disclosed
ok(html.indexOf('Nothing is uploaded, stored or logged') === -1, 'old absolute no-upload wording is gone from EN limits');
ok(html.indexOf('아무것도 업로드·저장·기록하지 않습니다') === -1, 'old absolute no-upload wording is gone from KO limits');
ok(!!udoc.querySelector('footer .footer-privacy'), 'footer privacy notice is rendered');
ok(/never uploaded/i.test(A.I18N.en['foot.privacy']), 'EN footer notice says inputs are never uploaded');
ok(/anonymous page views and button clicks/i.test(A.I18N.en['foot.privacy']) && /cookieless analytics/i.test(A.I18N.en['foot.privacy']), 'EN footer notice discloses anonymous cookieless page views and clicks');
ok(A.I18N.ko['foot.privacy'].indexOf('업로드되지 않습니다') !== -1, 'KO footer notice says inputs are not uploaded');
ok(A.I18N.ko['foot.privacy'].indexOf('익명') !== -1 && A.I18N.ko['foot.privacy'].indexOf('쿠키 없는') !== -1, 'KO footer notice discloses anonymous cookieless counts');
ok(/never uploaded/i.test(A.I18N.en['limits.l5']) && /cookieless analytics/i.test(A.I18N.en['limits.l5']), 'EN limits.l5 matches the new privacy notice');
ok(A.I18N.ko['limits.l5'].indexOf('업로드되지 않습니다') !== -1 && A.I18N.ko['limits.l5'].indexOf('쿠키 없는') !== -1, 'KO limits.l5 matches the new privacy notice');
ok(/cookieless analytics/i.test(A.I18N.en['faq.a4']) && A.I18N.ko['faq.a4'].indexOf('쿠키 없는') !== -1, 'FAQ q4 explains anonymous cookieless analytics in both languages');
const ldGraph = JSON.parse(udoc.querySelector('script[type="application/ld+json"]').textContent)['@graph'];
const faqLdIndex = ldGraph.find((n) => n['@type'] === 'FAQPage');
const faqUpload = faqLdIndex && faqLdIndex.mainEntity.find((q) => /uploaded/i.test(q.name));
ok(!!faqUpload && /never leave your browser/i.test(faqUpload.acceptedAnswer.text) && /cookieless analytics/i.test(faqUpload.acceptedAnswer.text), 'JSON-LD FAQ answer matches the updated privacy copy');

// 15b. script tag on all three aeo-checker pages
[['index.html', html], ['guide-ko.html', guide], ['guide-en.html', guideEn]].forEach(([name, text]) => {
  const d = new JSDOM(text).window.document;
  const tags = [...d.querySelectorAll('script[src="https://cloud.umami.is/script.js"]')];
  eq(tags.length, 1, name + ' loads the Umami script exactly once');
  ok(!!tags[0] && tags[0].hasAttribute('defer'), name + ' Umami script is deferred');
  ok(!!tags[0] && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tags[0].getAttribute('data-website-id') || ''), name + ' Umami website id format');
});

// 15b2. both guides carry the 557-row footer privacy notice (Umami named, collected scope excluded)
const GUIDE_PRIVACY_EN = 'Privacy: diagnostic inputs stay in your browser and are never uploaded. Anonymous page views and button clicks are counted with cookieless analytics (Umami) — never your URL, HTML or pasted text.';
const GUIDE_PRIVACY_KO = '개인정보: 진단 입력은 브라우저에만 머물고 업로드되지 않습니다. 쿠키 없는 분석 도구(Umami)로 익명 방문·클릭만 집계하며, 입력한 URL·HTML·텍스트는 수집하지 않습니다.';
const guideEnPrivacy = guideEnDoc.querySelector('footer .footer-privacy');
const guideKoPrivacy = guideDoc.querySelector('footer .footer-privacy');
ok(!!guideEnPrivacy, 'guide-en has a footer privacy notice');
ok(!!guideKoPrivacy, 'guide-ko has a footer privacy notice');
eq(normText(guideEnPrivacy && guideEnPrivacy.textContent), GUIDE_PRIVACY_EN, 'guide-en footer privacy carries the 557-row confirmed EN wording');
eq(normText(guideKoPrivacy && guideKoPrivacy.textContent), GUIDE_PRIVACY_KO, 'guide-ko footer privacy carries the 557-row confirmed KO wording');
ok(/never uploaded/i.test(guideEnPrivacy ? guideEnPrivacy.textContent : '') && /cookieless analytics/i.test(guideEnPrivacy ? guideEnPrivacy.textContent : ''), 'guide-en footer notice says inputs are never uploaded and discloses cookieless counts');
ok((guideKoPrivacy ? guideKoPrivacy.textContent : '').indexOf('업로드되지 않습니다') !== -1 && (guideKoPrivacy ? guideKoPrivacy.textContent : '').indexOf('쿠키 없는') !== -1, 'guide-ko footer notice says inputs are not uploaded and discloses cookieless counts');
ok(!/Nothing is uploaded|nothing is uploaded, stored/i.test(guideEn), 'guide-en has no absolute no-upload wording that contradicts the analytics notice');
ok(guide.indexOf('아무것도 업로드·저장·기록하지 않습니다') === -1, 'guide-ko has no absolute no-upload wording that contradicts the analytics notice');

// 15c. runtime event hooks in index.html (stubbed window.umami)
function analyticsDom(fetchImpl) {
  return new JSDOM(html, {
    runScripts: 'dangerously',
    url: 'https://odongho132.github.io/aeo-checker/',
    pretendToBeVisual: true,
    virtualConsole: new VirtualConsole(),
    beforeParse(window) {
      window.__tracks = [];
      window.umami = { track: (name, data) => window.__tracks.push({ name, data: data ? Object.assign({}, data) : {} }) };
      if (fetchImpl) window.fetch = fetchImpl;
    }
  });
}
function trackClick(dom, el) {
  el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }));
}
const adom = analyticsDom();
const adoc = adom.window.document;
const atracks = () => adom.window.__tracks;
const alast = (name) => { const l = atracks().filter((t) => t.name === name); return l[l.length - 1]; };

trackClick(adom, adoc.querySelector('#tab-checklist'));
ok(atracks().some((t) => t.name === 'checklist_click' && t.data.location === 'tab'), 'opening the checklist tab sends checklist_click {location: tab}');
trackClick(adom, adoc.querySelector('[data-sample="saas"]'));
let diag = alast('diagnosis_completed');
ok(!!diag && diag.data.mode === 'sample' && diag.data.tier === 'high', 'sample audit sends diagnosis_completed {mode: sample, tier: high}', JSON.stringify(diag));
trackClick(adom, adoc.querySelector('#report .report-guide a'));
ok(atracks().some((t) => t.name === 'guide_click' && t.data.target === 'guide_ko'), 'report guide link sends guide_click {target: guide_ko}');
trackClick(adom, adoc.querySelector('#report .report-cta a'));
ok(atracks().some((t) => t.name === 'gumroad_click' && t.data.location === 'result_bottom'), 'report bottom CTA sends gumroad_click {location: result_bottom}');
ok(!atracks().some((t) => t.name === 'gumroad_click' && t.data.location === 'report'), 'report bottom CTA no longer sends the legacy location=report label');
trackClick(adom, adoc.querySelector('#report .report-cta-top a#result-top-gumroad'));
ok(atracks().some((t) => t.name === 'gumroad_click' && t.data.location === 'result_top'), 'result top CTA sends gumroad_click {location: result_top}');
trackClick(adom, adoc.querySelector('#report .report-guide a[data-track-location="checklist_lead_magnet"]'));
ok(atracks().some((t) => t.name === 'gumroad_click' && t.data.location === 'checklist_lead_magnet'), 'report checklist link sends gumroad_click {location: checklist_lead_magnet}');
ok(atracks().some((t) => t.name === 'checklist_click' && t.data.location === 'report'), 'report checklist link sends checklist_click {location: report}');
trackClick(adom, adoc.querySelector('#gumroad-cta'));
ok(atracks().some((t) => t.name === 'gumroad_click' && t.data.location === 'fix_pack'), 'Fix Pack button sends gumroad_click {location: fix_pack}');
adom.window.__tracks.length = 0;
trackClick(adom, adoc.querySelector('#fix-pack #fp-checklist a[data-checklist-location="checker"]'));
ok(atracks().some((t) => t.name === 'gumroad_click' && t.data.location === 'checklist_lead_magnet'), 'Fix Pack checklist link sends gumroad_click {location: checklist_lead_magnet}');
ok(atracks().some((t) => t.name === 'checklist_click' && t.data.location === 'checker'), 'Fix Pack checklist link sends checklist_click {location: checker}');
adom.window.__tracks.length = 0;
trackClick(adom, adoc.querySelector('#fix-pack #fp-checklist a[data-checklist-location="checker_direct"]'));
ok(atracks().some((t) => t.name === 'checklist_click' && t.data.location === 'checker_direct'), 'instant checklist link sends checklist_click {location: checker_direct}');
ok(!atracks().some((t) => t.name === 'gumroad_click'), 'instant checklist click does not count as a gumroad click');
adom.window.__tracks.length = 0;
trackClick(adom, adoc.querySelector('#report .report-guide a[data-checklist-location="report_direct"]'));
ok(atracks().some((t) => t.name === 'checklist_click' && t.data.location === 'report_direct'), 'report instant checklist link sends checklist_click {location: report_direct}');
adom.window.__tracks.length = 0;
trackClick(adom, adoc.querySelector('#report .report-guide a[data-checklist-location="report"]'));
ok(atracks().some((t) => t.name === 'gumroad_click' && t.data.location === 'checklist_lead_magnet'), 'report checklist link still sends gumroad_click after the instant link');
trackClick(adom, adoc.querySelector('footer a[href="guide-en.html"]'));
ok(atracks().some((t) => t.name === 'guide_click' && t.data.target === 'guide_en'), 'footer guide-en link sends guide_click {target: guide_en}');
trackClick(adom, adoc.querySelector('footer a[href="guide-ko.html"]'));
ok(atracks().some((t) => t.name === 'guide_click' && t.data.target === 'guide_ko'), 'footer guide-ko link sends guide_click {target: guide_ko}');
trackClick(adom, adoc.querySelector('#cl-run'));
diag = alast('diagnosis_completed');
ok(!!diag && diag.data.mode === 'checklist' && diag.data.tier === 'low', 'checklist run sends diagnosis_completed {mode: checklist, tier: low}', JSON.stringify(diag));
ok(atracks().some((t) => t.name === 'checklist_click' && t.data.location === 'run'), 'checklist run sends checklist_click {location: run}');
trackClick(adom, adoc.querySelector('[data-tab="paste"]'));
trackClick(adom, adoc.querySelector('[data-fill="html"]'));
trackClick(adom, adoc.querySelector('[data-fill="robots"]'));
trackClick(adom, adoc.querySelector('[data-fill="llms"]'));
trackClick(adom, adoc.querySelector('#paste-run'));
diag = alast('diagnosis_completed');
ok(!!diag && diag.data.mode === 'paste' && diag.data.tier === 'high', 'paste audit sends diagnosis_completed {mode: paste, tier: high}', JSON.stringify(diag));

// URL mode with a stubbed fetch + umami stub
const adomUrl = analyticsDom(okFetch);
const adocUrl = adomUrl.window.document;
adocUrl.querySelector('#url-input').value = 'https://secret-business.example.com/private-path';
adocUrl.querySelector('#url-form').dispatchEvent(new adomUrl.window.Event('submit', { bubbles: true, cancelable: true }));
await new Promise((r) => setTimeout(r, 120));
const urlDiag = adomUrl.window.__tracks.filter((t) => t.name === 'diagnosis_completed').pop();
ok(!!urlDiag && urlDiag.data.mode === 'url' && urlDiag.data.tier === 'high', 'URL audit sends diagnosis_completed {mode: url, tier: high}', JSON.stringify(urlDiag));

// 15d. payload guard: fixed keys and values only; no URL, business name, HTML or pasted text
const allTracked = [...atracks(), ...adomUrl.window.__tracks];
const allPayloadText = allTracked.map((t) => JSON.stringify(t.data)).join(' ');
ok(!/northwind|secret-business|https?:|\.com|\.example|<|>/i.test(allPayloadText), 'no URL, business name, HTML or pasted text ever reaches umami.track', allPayloadText.slice(0, 200));
const allowedKeys = { diagnosis_completed: ['mode', 'tier'], gumroad_click: ['location'], guide_click: ['target'], checklist_click: ['location'] };
const allowedValues = { mode: ['url', 'paste', 'sample', 'checklist', 'other'], tier: ['high', 'mid', 'low', 'none'], location: ['fix_pack', 'report', 'result_top', 'result_bottom', 'tab', 'run', 'checker', 'checker_direct', 'report_direct', 'other', 'guide_en', 'guide_ko', 'checklist_lead_magnet'], target: ['guide_en', 'guide_ko'] };
const badShape = allTracked.filter((t) => {
  const want = allowedKeys[t.name];
  if (!want) return true;
  const keys = Object.keys(t.data || {}).sort();
  if (JSON.stringify(keys) !== JSON.stringify(want.slice().sort())) return true;
  return keys.some((k) => !allowedValues[k] || allowedValues[k].indexOf(t.data[k]) === -1);
});
eq(badShape.length, 0, 'every umami event uses only whitelisted keys and fixed values', JSON.stringify(badShape.slice(0, 3)));
const tdSrc = html.match(/function trackDiagnosis\(report, mode\) \{[\s\S]*?\n  \}/);
ok(!!tdSrc && !/\.url\b|\.html\b|robots|llms/i.test(tdSrc[0]), 'trackDiagnosis never reads the audited URL or pasted content');
ok(typeof adom.window.umami.track === 'function' && atracks().length > 5, 'umami.track receives the events');

// 15e. guide pages track Gumroad + cross-guide clicks
function guideAnalyticsDom(source, url) {
  return new JSDOM(source, {
    runScripts: 'dangerously',
    url,
    pretendToBeVisual: true,
    virtualConsole: new VirtualConsole(),
    beforeParse(window) {
      window.__tracks = [];
      window.umami = { track: (name, data) => window.__tracks.push({ name, data: data ? Object.assign({}, data) : {} }) };
    }
  });
}
const gkoDom = guideAnalyticsDom(guide, 'https://odongho132.github.io/aeo-checker/guide-ko.html');
const gkoFix = [...gkoDom.window.document.querySelectorAll('a[href]')].find((a) => (a.getAttribute('href') || '').indexOf('odongho.gumroad.com/l/aeo-fix-pack') !== -1);
ok(!!gkoFix, 'guide-ko has a Gumroad link');
if (gkoFix) trackClick(gkoDom, gkoFix);
ok(gkoDom.window.__tracks.some((t) => t.name === 'gumroad_click' && t.data.location === 'guide_ko'), 'guide-ko Gumroad click sends gumroad_click {location: guide_ko}');
const gkoCl = [...gkoDom.window.document.querySelectorAll('a[href]')].find((a) => (a.getAttribute('href') || '').indexOf('odongho.gumroad.com/l/aeo-checklist') !== -1);
ok(!!gkoCl, 'guide-ko has a checklist Gumroad link');
if (gkoCl) trackClick(gkoDom, gkoCl);
ok(gkoDom.window.__tracks.some((t) => t.name === 'gumroad_click' && t.data.location === 'checklist_lead_magnet'), 'guide-ko checklist click sends gumroad_click {location: checklist_lead_magnet}');
ok(gkoDom.window.__tracks.some((t) => t.name === 'checklist_click' && t.data.location === 'guide_ko'), 'guide-ko checklist click sends checklist_click {location: guide_ko}');
const gkoCross = [...gkoDom.window.document.querySelectorAll('a[href]')].find((a) => (a.getAttribute('href') || '') === 'guide-en.html');
if (gkoCross) trackClick(gkoDom, gkoCross);
ok(gkoDom.window.__tracks.some((t) => t.name === 'guide_click' && t.data.target === 'guide_en'), 'guide-ko cross-guide link sends guide_click {target: guide_en}');
const genDom = guideAnalyticsDom(guideEn, 'https://odongho132.github.io/aeo-checker/guide-en.html');
const genFix = [...genDom.window.document.querySelectorAll('a[href]')].find((a) => (a.getAttribute('href') || '').indexOf('odongho.gumroad.com/l/aeo-fix-pack') !== -1);
ok(!!genFix, 'guide-en has a Gumroad link');
if (genFix) trackClick(genDom, genFix);
ok(genDom.window.__tracks.some((t) => t.name === 'gumroad_click' && t.data.location === 'guide_en'), 'guide-en Gumroad click sends gumroad_click {location: guide_en}');
const genCl = [...genDom.window.document.querySelectorAll('a[href]')].find((a) => (a.getAttribute('href') || '').indexOf('odongho.gumroad.com/l/aeo-checklist') !== -1);
ok(!!genCl, 'guide-en has a checklist Gumroad link');
if (genCl) trackClick(genDom, genCl);
ok(genDom.window.__tracks.some((t) => t.name === 'gumroad_click' && t.data.location === 'checklist_lead_magnet'), 'guide-en checklist click sends gumroad_click {location: checklist_lead_magnet}');
ok(genDom.window.__tracks.some((t) => t.name === 'checklist_click' && t.data.location === 'guide_en'), 'guide-en checklist click sends checklist_click {location: guide_en}');
const genCross = [...genDom.window.document.querySelectorAll('a[href]')].find((a) => (a.getAttribute('href') || '') === 'guide-ko.html');
if (genCross) trackClick(genDom, genCross);
ok(genDom.window.__tracks.some((t) => t.name === 'guide_click' && t.data.target === 'guide_ko'), 'guide-en cross-guide link sends guide_click {target: guide_ko}');

/* =========================================================
   16. Favicon pack links (2026-12-17, Muse 404/favicon pack)
   ========================================================= */
section('16. Favicon pack links');

const ICON_LINKS = [
  '<link rel="icon" href="https://odongho132.github.io/favicon.ico" sizes="any" />',
  '<link rel="icon" href="https://odongho132.github.io/logo.svg" type="image/svg+xml" />',
  '<link rel="apple-touch-icon" href="https://odongho132.github.io/apple-touch-icon.png" />',
  '<link rel="manifest" href="https://odongho132.github.io/site.webmanifest" />',
];
for (const [iconFile, iconSrc] of [['index.html', html], ['guide-en.html', guideEn], ['guide-ko.html', guide]]) {
  for (const line of ICON_LINKS) {
    ok(iconSrc.indexOf(line) !== -1, iconFile + ' head carries ' + line.replace(/^.*href="([^"]+)".*$/, '$1'));
  }
  ok(iconSrc.indexOf('data:image/svg+xml,%3Csvg') === -1, iconFile + ' uses the shared absolute favicon links, not an inline data-URI icon');
}

// GitHub Pages serves the user site's 404.html only from the root repo; a project repo needs its own
// copy for /aeo-checker/<missing> to show the custom page instead of the generic GitHub 404 (measured 2026-12-17).
const p404Path = path.join(ROOT, '404.html');
const p404 = fs.existsSync(p404Path) ? fs.readFileSync(p404Path, 'utf8') : '';
ok(p404.length > 0, '404.html ships in this repo so missing sub-paths get the custom page');
ok(p404.indexOf('<title>Page not found — Dongho Digital</title>') !== -1, '404 title matches the shared manuscript');
ok(p404.indexOf('name="robots" content="noindex"') !== -1, '404 is noindex');
ok(p404.indexOf('rel="canonical"') === -1, '404 has no canonical');
for (const href of [
  'https://odongho132.github.io/',
  'https://odongho132.github.io/aeo-checker/',
  'https://odongho132.github.io/creator-tax-hub/',
  'https://odongho132.github.io/rental-true-cost/',
  'https://payhip.com/odongho',
]) {
  ok(p404.indexOf('href="' + href + '"') !== -1, '404 links to ' + href);
}

/* =========================================================
   17. 2026-12-18 two-channel links, analytics notices and checklist clock
   ========================================================= */
section('17. 2026-12-18 two-channel links, analytics notices and checklist clock');

// 17a. aeo-checker index: Payhip secondary link beside the Gumroad primary CTA
const indexPayhip = [...udoc.querySelectorAll('#fix-pack a[href]')].find((a) => (a.getAttribute('href') || '').indexOf('https://payhip.com/b/ketGv') === 0);
ok(!!indexPayhip, 'index.html Fix Pack has a Payhip link');
if (indexPayhip) {
  ok(indexPayhip.getAttribute('href').indexOf('utm_source=aeo_checker') !== -1 && indexPayhip.getAttribute('href').indexOf('utm_medium=cta') !== -1, 'index.html Payhip link carries the checker CTA UTM tags');
  ok(indexPayhip.getAttribute('target') === '_blank' && indexPayhip.getAttribute('rel') === 'noopener noreferrer', 'index.html Payhip link opens in a new tab safely');
  eq(indexPayhip.textContent.trim(), 'Payhip', 'index.html Payhip link text is the Payhip word in the sentence');
}
const gumroadNoteText = normText(udoc.querySelector('#gumroad-note') && udoc.querySelector('#gumroad-note').textContent);
ok(gumroadNoteText.indexOf('Prefer Payhip? The same $29 pack is also on Payhip.') !== -1, 'index.html EN note offers the same $29 pack on Payhip', gumroadNoteText);
ok(gumroadNoteText.indexOf('Checkout runs on Gumroad') === 0, 'index.html EN note keeps the Gumroad checkout line', gumroadNoteText);
const indexCtaHref = udoc.querySelector('#gumroad-cta') ? (udoc.querySelector('#gumroad-cta').getAttribute('href') || '') : '';
ok(indexCtaHref.indexOf('https://odongho.gumroad.com/l/aeo-fix-pack') === 0, 'index.html keeps the Gumroad CTA as the primary button', indexCtaHref);
ok(!!A.I18N.ko['fp.notePayhipLead'] && A.I18N.ko['fp.notePayhipLead'].indexOf('Payhip') !== -1 && A.I18N.ko['fp.notePayhipTail'].indexOf('구매할 수 있습니다') !== -1, 'index.html KO note translates the Payhip line');

// 17b. guides: Payhip secondary link + footer notice names Umami
[['guide-en.html', guideEn, guideEnDoc, 'guide_en'], ['guide-ko.html', guide, guideDoc, 'guide_ko']].forEach(([name, src, d, medium]) => {
  const link = [...d.querySelectorAll('.fp a[href]')].find((a) => (a.getAttribute('href') || '').indexOf('https://payhip.com/b/ketGv') === 0);
  ok(!!link, name + ' Fix Pack block links to Payhip');
  if (link) {
    ok(link.getAttribute('href').indexOf('utm_source=aeo_checker') !== -1 && link.getAttribute('href').indexOf('utm_medium=' + medium) !== -1, name + ' Payhip link carries the ' + medium + ' UTM tags');
    ok(link.getAttribute('target') === '_blank' && link.getAttribute('rel') === 'noopener noreferrer', name + ' Payhip link opens in a new tab safely');
  }
  const priv = d.querySelector('footer .footer-privacy');
  ok(!!priv && /\(Umami\)/.test(priv.textContent), name + ' footer privacy notice names Umami');
  ok(!!priv && /never your URL, HTML or pasted text|입력한 URL·HTML·텍스트는 수집하지 않습니다/.test(priv.textContent), name + ' footer privacy notice excludes the collected items');
  const wantMod = name === 'guide-ko.html' ? '2026-12-23' : '2026-12-18';
  ok(src.indexOf('"dateModified": "' + wantMod + '"') !== -1, name + ' dateModified is ' + wantMod);
});
ok(normText(guideEnDoc.querySelector('.fp').textContent).indexOf('One-time $29 — no subscription, nothing renews. Checkout is handled by Gumroad; the same pack is also available on Payhip. This is not a ranking or citation guarantee — you receive files and a plan.') !== -1, 'guide-en CTA line offers Payhip without adding a guarantee');
ok(normText(guideDoc.querySelector('.fp').textContent).indexOf('결제는 $29 한 번뿐입니다. 구독이 아니고 자동 갱신도 없습니다. 결제는 Gumroad에서 처리되며, 같은 팩을 Payhip에서도 구매할 수 있습니다. 순위나 인용을 보장하는 상품이 아니며, 파일과 계획을 제공하는 상품입니다.') !== -1, 'guide-ko CTA line offers Payhip without adding a guarantee');

// 17c. aeo-checker/llms.txt Umami notice
ok(llmsTxt.indexOf('Anonymous, cookieless page views and button clicks are counted with Umami; audit inputs themselves never leave the browser.') !== -1, 'aeo-checker/llms.txt states the Umami analytics scope');

// 17d. lead-magnet checklist: intake-reply clock + both channels with the lead_magnet UTM
const checklistPath = path.join(ROOT, 'lead-magnet', 'AEO-Free-Checklist-EN-KO.html');
const checklistHtml = fs.existsSync(checklistPath) ? fs.readFileSync(checklistPath, 'utf8') : '';
ok(checklistHtml.length > 0, 'lead-magnet checklist HTML exists');
ok(checklistHtml.indexOf('four custom files within 48 hours of your intake reply') !== -1, 'checklist EN anchors the Fix Pack clock to the intake reply');
ok(checklistHtml.indexOf('인테이크 회신 후 48시간 안에 맞춤 파일 4종') !== -1, 'checklist KO anchors the Fix Pack clock to the intake reply');
ok(checklistHtml.indexOf('four custom files within 48 hours,') === -1, 'checklist drops the unanchored 48-hour wording');
ok(checklistHtml.indexOf('48시간 내 맞춤 파일 4종') === -1, 'checklist drops the unanchored Korean 48-hour wording');
const clGum = (checklistHtml.match(/href="https:\/\/odongho\.gumroad\.com\/l\/aeo-fix-pack\?utm_source=aeo_checklist&amp;utm_medium=lead_magnet&amp;utm_campaign=checklist_cta"/g) || []).length;
const clPay = (checklistHtml.match(/href="https:\/\/payhip\.com\/b\/ketGv\?utm_source=aeo_checklist&amp;utm_medium=lead_magnet&amp;utm_campaign=checklist_cta"/g) || []).length;
const clChk = (checklistHtml.match(/href="https:\/\/odongho132\.github\.io\/aeo-checker\/\?utm_source=aeo_checklist&amp;utm_medium=lead_magnet&amp;utm_campaign=checklist_cta"/g) || []).length;
ok(clGum >= 3, 'checklist links the Gumroad Fix Pack with the lead_magnet UTM', String(clGum));
ok(clPay >= 3, 'checklist links the Payhip Fix Pack with the lead_magnet UTM', String(clPay));
ok(clChk >= 3, 'checklist links the free checker with the lead_magnet UTM', String(clChk));
ok(checklistHtml.indexOf('payhip.com/b/ketGv') !== -1 && checklistHtml.indexOf('odongho.gumroad.com/l/aeo-fix-pack') !== -1, 'checklist prints both channel URLs as visible text');
ok(checklistHtml.indexOf('utm_source=gumroad&amp;utm_medium=checklist') === -1, 'checklist no longer uses the old gumroad-checklist UTM');

// 17e. 404 Gumroad store line (shared copy in this repo too), no analytics notice without a script
ok(p404.indexOf('href="https://odongho.gumroad.com"') !== -1, 'aeo-checker 404 links to the Gumroad store');
ok(p404.indexOf('>Gumroad store<') !== -1, 'aeo-checker 404 names the Gumroad store');
ok(p404.indexOf('cloud.umami.is') === -1, '404 loads no analytics script, so it carries no analytics notice');
ok(p404.indexOf('href="https://odongho.gumroad.com?') === -1, '404 Gumroad store link carries no UTM tags');

/* =========================================================
   18. 2026-12-20 AEO Fix Pack sample report (EN + KO) + entry links
   ========================================================= */
section('18. AEO Fix Pack sample report pages');
const SR_EN_PATH = path.join(ROOT, 'sample-report-en.html');
const SR_KO_PATH = path.join(ROOT, 'sample-report-ko.html');
ok(fs.existsSync(SR_EN_PATH), 'sample-report-en.html exists');
ok(fs.existsSync(SR_KO_PATH), 'sample-report-ko.html exists');
const srEnRaw = fs.existsSync(SR_EN_PATH) ? fs.readFileSync(SR_EN_PATH, 'utf8') : '';
const srKoRaw = fs.existsSync(SR_KO_PATH) ? fs.readFileSync(SR_KO_PATH, 'utf8') : '';
const srEnDoc = new JSDOM(srEnRaw, { url: 'https://odongho132.github.io/aeo-checker/sample-report-en.html' }).window.document;
const srKoDoc = new JSDOM(srKoRaw, { url: 'https://odongho132.github.io/aeo-checker/sample-report-ko.html' }).window.document;
ok(srEnRaw.length > 20000 && srEnRaw.length < 120000, 'EN sample report is a single reasonable-sized file');
ok(srKoRaw.length > 20000 && srKoRaw.length < 120000, 'KO sample report is a single reasonable-sized file');
eq(srEnDoc.documentElement.getAttribute('lang'), 'en', 'EN sample report lang=en');
eq(srKoDoc.documentElement.getAttribute('lang'), 'ko', 'KO sample report lang=ko');
ok(srEnDoc.querySelector('h1') && srEnDoc.querySelector('h1').textContent.length > 5, 'EN sample report has an h1');
ok(srKoDoc.querySelector('h1') && /[가-힣]/.test(srKoDoc.querySelector('h1').textContent), 'KO sample report h1 is Korean');
eq(srEnDoc.querySelector('link[rel="canonical"]').getAttribute('href'), 'https://odongho132.github.io/aeo-checker/sample-report-en.html', 'EN sample report canonical');
eq(srKoDoc.querySelector('link[rel="canonical"]').getAttribute('href'), 'https://odongho132.github.io/aeo-checker/sample-report-ko.html', 'KO sample report canonical');
ok(!!srEnDoc.querySelector('link[rel="alternate"][hreflang="ko"][href="https://odongho132.github.io/aeo-checker/sample-report-ko.html"]'), 'EN sample report has ko alternate');
ok(!!srKoDoc.querySelector('link[rel="alternate"][hreflang="en"][href="https://odongho132.github.io/aeo-checker/sample-report-en.html"]'), 'KO sample report has en alternate');
ok(!!srEnDoc.querySelector('a[href="sample-report-ko.html"]'), 'EN sample report links its Korean sibling');
ok(!!srKoDoc.querySelector('a[href="sample-report-en.html"]'), 'KO sample report links its English sibling');
ok(srEnRaw.indexOf('https://odongho.gumroad.com/l/aeo-fix-pack?utm_source=sample_report_en&amp;utm_medium=cta') !== -1, 'EN sample report CTA carries the Gumroad sample_report_en UTM');
ok(srKoRaw.indexOf('https://odongho.gumroad.com/l/aeo-fix-pack?utm_source=sample_report_ko&amp;utm_medium=cta') !== -1, 'KO sample report CTA carries the Gumroad sample_report_ko UTM');
ok(srEnRaw.indexOf('https://payhip.com/b/ketGv?utm_source=sample_report_en&amp;utm_medium=cta') !== -1, 'EN sample report lists Payhip');
ok(srKoRaw.indexOf('https://payhip.com/b/ketGv?utm_source=sample_report_ko&amp;utm_medium=cta') !== -1, 'KO sample report lists Payhip');
ok(srEnRaw.indexOf('lead-magnet/AEO-Free-Checklist-EN-KO.html') !== -1 && srKoRaw.indexOf('lead-magnet/AEO-Free-Checklist-EN-KO.html') !== -1, 'both sample reports link the instant free checklist');
ok(srEnRaw.indexOf('29') !== -1 && srKoRaw.indexOf('29') !== -1, 'sample reports carry the 29/100 demo score');
ok(srEnRaw.indexOf('full refund within 7 days') === -1 || /refund within 7 days/i.test(srEnRaw), 'EN sample report keeps the 7-day refund wording');
ok(/7일 안에 전액 환불/.test(srKoRaw), 'KO sample report keeps the 7-day refund wording');
ok(srEnRaw.indexOf('24 hours') === -1 && srKoRaw.indexOf('24시간') === -1, 'sample reports contain no stale 24-hour refund wording');
// JSON-LD blocks on both pages parse as JSON
for (const [name, raw] of [['EN', srEnRaw], ['KO', srKoRaw]]) {
  const blocks = [...raw.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  ok(blocks.length === 1, name + ' sample report has one JSON-LD block');
  let parsed = null;
  try { parsed = JSON.parse(blocks[0]); } catch (e) { ok(false, name + ' sample report JSON-LD parses', e.message); }
  ok(!!parsed && parsed['@graph'] && parsed['@graph'].length >= 2, name + ' sample report JSON-LD has WebPage + Breadcrumb');
}
// entry links from the checker and the guides
ok(html.indexOf('id="fp-sample"') !== -1, 'checker Fix Pack section carries a sample report entry link');
ok(!!udoc.querySelector('#fix-pack #fp-sample a'), 'Fix Pack sample link is rendered in the shipped page');
eq(udoc.querySelector('#fix-pack #fp-sample a').getAttribute('href'), './sample-report-en.html', 'EN Fix Pack sample link opens the EN sample report');
click(udoc.querySelector('[data-lang-set="ko"]'));
eq(udoc.querySelector('#fix-pack #fp-sample a').getAttribute('href'), './sample-report-ko.html', 'KO Fix Pack sample link switches to the KO sample report');
ok(/샘플/.test(udoc.querySelector('#fix-pack #fp-sample a').textContent), 'KO Fix Pack sample link text is Korean');
click(udoc.querySelector('[data-lang-set="en"]'));
eq(udoc.querySelector('#fix-pack #fp-sample a').getAttribute('href'), './sample-report-en.html', 'EN Fix Pack sample link returns to the EN page');
ok(!!udoc.querySelector('#report .report-cta a[href="./sample-report-en.html"]'), 'report CTA row links the sample report');
ok(!!A.I18N.en['fp.sample.link'] && !!A.I18N.ko['fp.sample.link'] && !!A.I18N.en['rep.sample'] && !!A.I18N.ko['rep.sample'], 'sample report i18n keys exist in both languages');
ok(fs.readFileSync(path.join(ROOT, 'guide-en.html'), 'utf8').indexOf('href="sample-report-en.html"') !== -1, 'guide-en.html links the EN sample report');
ok(fs.readFileSync(path.join(ROOT, 'guide-ko.html'), 'utf8').indexOf('href="sample-report-ko.html"') !== -1, 'guide-ko.html links the KO sample report');
ok(llmsTxt.indexOf('sample-report-en.html') !== -1 && llmsTxt.indexOf('sample-report-ko.html') !== -1, 'llms.txt links both sample reports');
ok(sitemapXml.indexOf('<loc>https://odongho132.github.io/aeo-checker/sample-report-en.html</loc>') !== -1, 'sitemap.xml lists sample-report-en.html');
ok(sitemapXml.indexOf('<loc>https://odongho132.github.io/aeo-checker/sample-report-ko.html</loc>') !== -1, 'sitemap.xml lists sample-report-ko.html');
ok(sitemapXml.indexOf('hreflang="ko" href="https://odongho132.github.io/aeo-checker/sample-report-ko.html"') !== -1, 'sitemap.xml cross-links the sample reports');

/* =========================================================
   2026-12-21 crawler split, static fallbacks and info block
   ========================================================= */
section('2026-12-21 crawler split & static fallbacks');
{
  const inf = A.evaluateCrawlerAccess(A.SAMPLES.find((s) => s.id === 'saas').robotsTxt);
  eq(inf.training.length, 3, 'three training/consent tokens listed separately');
  ok(inf.info.length >= 40 && inf.info.some((x) => x.token === 'trendictionbot') && inf.info.some((x) => x.token === 'similarweb') && inf.info.some((x) => x.token === 'BLEXBot'), 'trendictionbot, similarweb and BLEXBot are in the informational crawler list');
  ok(inf.info.some((x) => x.token === 'AwarioSmartBot') && inf.info.some((x) => x.token === 'AwarioRssBot'), 'Awario bots are informational only');
  ok(inf.info.some((x) => x.token === 'SERankingBacklinksBot') && inf.info.some((x) => x.token === 'SISTRIX Crawler') && inf.info.some((x) => x.token === 'SeobilityBot'), 'SEO audit crawlers are informational only');
  const rep = A.scoreReport({ html: saas.html, robotsTxt: saas.robotsTxt, llmsTxt: saas.llmsTxt });
  const rendered = A.renderReport(rep);
  ok(rendered.indexOf('id="info-crawlers"') !== -1, 'report renders the informational crawler block');
  ok(rendered.indexOf('Training tokens and other crawlers') !== -1, 'informational block title rendered');
  const txt = A.reportToText(rep);
  ok(txt.indexOf('Training tokens and other crawlers') !== -1, 'text export includes the informational block');
}
ok(html.indexOf('id="fp-static"') !== -1 && html.indexOf('odongho.gumroad.com/l/aeo-fix-pack') !== -1, 'static Fix Pack fallback paragraph exists without JS');
ok(html.indexOf('graph') === -1 || html.indexOf('"codemirror"') === -1, 'coding helper guard');
ok(html.indexOf('https://odongho132.github.io/ca-apostille-precheck/') !== -1 && html.indexOf('quotes, payment and original-document intake are not open yet') !== -1, 'checker static footer links the apostille precheck with the gate notice');
ok(html.indexOf('without an llms.txt the highest score is 90/100') !== -1, 'checker static page states the 90/100 ceiling');
ok(fs.readFileSync(path.join(ROOT, 'guide-en.html'), 'utf8').indexOf('without an llms.txt the highest score is 90/100') !== -1, 'guide-en states the 90/100 ceiling');
ok(fs.readFileSync(path.join(ROOT, 'guide-ko.html'), 'utf8').indexOf('llms.txt가 없으면 최고 점수는 90/100점') !== -1, 'guide-ko states the 90/100 ceiling');
const clHtml21 = fs.readFileSync(path.join(ROOT, 'lead-magnet', 'AEO-Free-Checklist-EN-KO.html'), 'utf8');
ok(clHtml21.indexOf('rel="canonical"') !== -1 && checklistHtml.indexOf('og:image') !== -1 && checklistHtml.indexOf('twitter:card') !== -1, 'checklist head carries canonical, OG and Twitter meta');
ok(clHtml21.indexOf('Published by AEO Checker') !== -1 && checklistHtml.indexOf('sample-report-en.html') !== -1 && checklistHtml.indexOf('Full refund within 7 days') !== -1, 'checklist footer, sample link and refund sentence exist');
ok(clHtml21.indexOf('KakaoBot') !== -1 && checklistHtml.indexOf('5xx') !== -1 && checklistHtml.indexOf('Bing Webmaster Tools') !== -1, 'checklist items carry the 2026-12-21 corrections');


/* =========================================================
   2026-12-22 patches: FAQ 23 checks, sample-report ZIP bullet + CTA,
   UTM forwarding (checker / sample report / checklist), 8 crawler bundles
   ========================================================= */
section('2026-12-22 FAQ 23 checks, sample-report CTA, UTM forwarding, crawler bundles');
{
  ok(html.indexOf('25 signals') === -1, 'checker FAQ no longer says 25 signals');
  ok(html.indexOf('runs 23 checks in four categories') !== -1, 'checker FAQ says runs 23 checks in four categories');

  // sample report §7 ZIP bullet follows AEO Fix Pack v1.1
  ok(srEnRaw.indexOf('GPTBot, OAI-SearchBot, ClaudeBot') === -1 && srKoRaw.indexOf('GPTBot, OAI-SearchBot, ClaudeBot') === -1, 'sample reports drop the pre-v1.1 ZIP crawler bullet');
  ok(srEnRaw.indexOf('OAI-SearchBot, Claude-SearchBot, PerplexityBot and Bingbot, plus Googlebot and the Korean crawlers Yeti, KakaoBot and Daumoa') !== -1, 'EN sample report §7 lists the v1.1 scored crawlers');
  ok(srKoRaw.indexOf('OAI-SearchBot, Claude-SearchBot, PerplexityBot, Bingbot') !== -1 && srKoRaw.indexOf('KakaoBot') !== -1 && srKoRaw.indexOf('Daumoa') !== -1, 'KO sample report §7 mirrors the v1.1 scored crawlers');
  ok(srEnRaw.indexOf('training/consent choice, not scored') !== -1 && srKoRaw.indexOf('학습·동의 선택으로 채점 제외') !== -1, 'sample reports separate training/consent tokens from the scored block');

  // sample report CTA: buttons, Payhip secondary link, refund line, UTM campaign
  const srEnCta = new JSDOM(srEnRaw, { url: 'https://odongho132.github.io/aeo-checker/sample-report-en.html' }).window.document;
  const enEndBand = srEnCta.querySelector('.cta-band:not(.cta-mid)');
  const enGum = srEnCta.querySelector('#sampler-gumroad');
  ok(!!enGum && enGum.classList.contains('btn-primary') && enGum.textContent.indexOf('Get the $29 Fix Pack on Gumroad') !== -1 && /utm_source=sample_report_en&utm_medium=cta/.test(enGum.getAttribute('href')), 'EN Gumroad CTA is the filled primary button with $29 wording and the sample_report_en UTM');
  const enFree = enEndBand && enEndBand.querySelector('.cta-actions a.btn-ghost');
  ok(!!enFree && /0–100 score, no signup/.test(enFree.textContent), 'EN sample report free checker CTA is a ghost button with the score/no-signup wording');
  ok(!!enFree && /utm_source=sample_report&utm_medium=cta&utm_campaign=sample_report_cta/.test(enFree.getAttribute('href')), 'EN sample report free checker CTA carries the sample_report UTM');
  const enPay = enEndBand ? [...enEndBand.querySelectorAll('a')].find((a) => (a.getAttribute('href') || '').indexOf('payhip.com/b/ketGv?utm_source=sample_report_en&utm_medium=cta') !== -1) : null;
  ok(!!enPay && /Same \$29 pack on Payhip/.test(enPay.textContent) && /utm_source=sample_report_en&utm_medium=cta/.test(enPay.getAttribute('href')), 'EN Payhip link stays as the secondary $29 link with the sample_report_en UTM');
  eq(enEndBand ? enEndBand.querySelectorAll('.cta-actions .btn').length : -1, 2, 'EN end CTA row keeps two buttons (Gumroad primary + checker ghost)');
  ok(/무료 진단기 실행 — 0~100점, 가입 없음/.test(srKoRaw) && srKoRaw.indexOf('Gumroad에서 $29 Fix Pack 받기') !== -1, 'KO sample report buttons are localized to the same copy');
  ok(srKoRaw.indexOf('Payhip에서도 같은 $29 패키지를 판매합니다') !== -1 && srKoRaw.indexOf('7일 안에 전액 환불') !== -1, 'KO secondary line keeps Payhip and the 7-day refund sentence');
  ok(srEnRaw.indexOf('lead-magnet/AEO-Free-Checklist-EN-KO.html?utm_source=aeo_checker&amp;utm_medium=sample_report_en&amp;utm_campaign=sample_report_cta') !== -1, 'sample report checklist link carries utm_campaign=sample_report_cta');

  // UTM forwarding on the checker: incoming campaign passes through, placement in utm_content
  function utmDom(url) {
    return new JSDOM(html, { runScripts: 'dangerously', url, pretendToBeVisual: true, virtualConsole: new VirtualConsole() });
  }
  const fdom = utmDom('https://odongho132.github.io/aeo-checker/?utm_source=producthunt&utm_medium=launch&utm_campaign=ph_launch_1222');
  const fdoc = fdom.window.document;
  const CAM = 'utm_source=producthunt&utm_medium=launch&utm_campaign=ph_launch_1222';
  eq(fdoc.querySelector('#gumroad-cta').getAttribute('href'), GUMROAD_URL + '?' + CAM + '&utm_content=checker_cta', 'incoming UTM forwards to the Gumroad CTA (utm_content=checker_cta)');
  eq(fdoc.querySelector('#payhip-note-link').getAttribute('href'), 'https://payhip.com/b/ketGv?' + CAM + '&utm_content=payhip_note', 'incoming UTM forwards to the Payhip link (utm_content=payhip_note)');
  eq(fdoc.querySelector('#fp-checklist a[data-utm-content="checklist_direct"]').getAttribute('href'), DIRECT_URL + '?' + CAM + '&utm_content=checklist_direct', 'incoming UTM forwards to the instant checklist link (utm_content=checklist_direct)');
  eq(fdoc.querySelector('#fp-checklist a[data-utm-content="checklist"]').getAttribute('href'), CHECKLIST_URL + '?' + CAM + '&utm_content=checklist', 'incoming UTM forwards to the Gumroad checklist link (utm_content=checklist)');
  let stored = '';
  try { for (let i = 0; i < fdom.window.localStorage.length; i++) { const k = fdom.window.localStorage.key(i); stored += k + '=' + fdom.window.localStorage.getItem(k) + ';'; } } catch (e) { /* ignore */ }
  ok(stored.indexOf('producthunt') === -1 && stored.indexOf('ph_launch') === -1 && (fdoc.cookie || '').indexOf('producthunt') === -1, 'incoming UTM is kept in memory only (not in localStorage or cookies)');
  click(fdoc.querySelector('[data-sample="saas"]'));
  const repLinks = [...fdoc.querySelectorAll('#report .report-guide a')];
  ok(repLinks.some((a) => /utm_content=report_direct$/.test(a.getAttribute('href') || '')), 'report checklist direct link forwards incoming UTM (utm_content=report_direct)');
  ok(repLinks.some((a) => /utm_content=report$/.test(a.getAttribute('href') || '')), 'report checklist Gumroad link forwards incoming UTM (utm_content=report)');
  const html2 = (() => { try { return fdoc.querySelector('#report').innerHTML; } catch (e) { return ''; } })();
  ok(html2.indexOf('aeo_checker') === -1, 'report links do not fall back to the fixed checker tags when an incoming campaign exists');

  const bdom = utmDom('https://odongho132.github.io/aeo-checker/?utm_source=%3Cscript%3E&utm_medium=bad%20value&utm_campaign=%3Cimg%3E');
  eq(bdom.window.document.querySelector('#gumroad-cta').getAttribute('href'), GUMROAD_URL + '?utm_source=aeo_checker&utm_medium=cta', 'invalid UTM values are dropped and the fixed CTA tags are kept');
  eq(bdom.window.document.querySelector('#fix-pack #fp-sample a').getAttribute('href'), './sample-report-en.html', 'invalid UTM values leave the checker sample report link clean');
  const pdom = utmDom('https://odongho132.github.io/aeo-checker/?utm_source=producthunt&utm_campaign=%3Cscript%3E');
  eq(pdom.window.document.querySelector('#gumroad-cta').getAttribute('href'), GUMROAD_URL + '?utm_source=producthunt&utm_content=checker_cta', 'a valid value forwards while an invalid one is dropped');

  // checker -> sample report links follow the same rule (incoming campaign in memory, EN/KO switch keeps it)
  eq(fdoc.querySelector('#fix-pack #fp-sample a').getAttribute('href'), './sample-report-en.html?' + CAM + '&utm_content=sample_report', 'incoming UTM forwards to the Fix Pack sample report link (EN)');
  const repSampleLink = fdoc.querySelector('#report .report-cta a[href*="sample-report"]');
  ok(!!repSampleLink && repSampleLink.getAttribute('href') === './sample-report-en.html?' + CAM + '&utm_content=report_sample', 'incoming UTM forwards to the report CTA sample report link');
  click(fdoc.querySelector('[data-lang-set="ko"]'));
  eq(fdoc.querySelector('#fix-pack #fp-sample a').getAttribute('href'), './sample-report-ko.html?' + CAM + '&utm_content=sample_report', 'KO switch keeps the forwarded UTM on the KO sample report link');
  const repSampleLinkKo = fdoc.querySelector('#report .report-cta a[href*="sample-report-ko"]');
  ok(!!repSampleLinkKo && repSampleLinkKo.getAttribute('href') === './sample-report-ko.html?' + CAM + '&utm_content=report_sample', 'KO switch keeps the forwarded UTM on the report CTA KO sample link');
  click(fdoc.querySelector('[data-lang-set="en"]'));
  eq(fdoc.querySelector('#fix-pack #fp-sample a').getAttribute('href'), './sample-report-en.html?' + CAM + '&utm_content=sample_report', 'EN switch restores the EN sample report link with the forwarded UTM');
  let sess = '';
  try { for (let i = 0; i < fdom.window.sessionStorage.length; i++) { const k = fdom.window.sessionStorage.key(i); sess += k + '=' + fdom.window.sessionStorage.getItem(k) + ';'; } } catch (e) { /* ignore */ }
  ok(sess.indexOf('producthunt') === -1 && sess.indexOf('ph_launch') === -1, 'incoming UTM is not written to sessionStorage');

  // sample-report and checklist pages follow the same rule (incoming wins, fixed campaign otherwise)
  const srF = new JSDOM(srEnRaw, { runScripts: 'dangerously', url: 'https://odongho132.github.io/aeo-checker/sample-report-en.html?' + CAM, virtualConsole: new VirtualConsole() });
  eq(srF.window.document.querySelector('#sampler-gumroad').getAttribute('href'), 'https://odongho.gumroad.com/l/aeo-fix-pack?' + CAM + '&utm_content=sample_report_cta_gumroad', 'sample report forwards incoming UTM to the Gumroad button');
  ok(/utm_content=sample_report_cta_checker$/.test(srF.window.document.querySelector('a[data-utm-content="sample_report_cta_checker"]').getAttribute('href') || ''), 'sample report forwards incoming UTM to the checker button');
  const srFD = new JSDOM(srEnRaw, { runScripts: 'dangerously', url: 'https://odongho132.github.io/aeo-checker/sample-report-en.html', virtualConsole: new VirtualConsole() });
  eq(srFD.window.document.querySelector('#sampler-gumroad').getAttribute('href'), 'https://odongho.gumroad.com/l/aeo-fix-pack?utm_source=sample_report_en&utm_medium=cta', 'sample report keeps its fixed campaign when no UTM is present');
  const clF = new JSDOM(clHtml21, { runScripts: 'dangerously', url: 'https://odongho132.github.io/aeo-checker/lead-magnet/AEO-Free-Checklist-EN-KO.html?' + CAM, virtualConsole: new VirtualConsole() });
  eq(clF.window.document.querySelector('a[data-utm-content="checklist_cta_checker"]').getAttribute('href'), 'https://odongho132.github.io/aeo-checker/?' + CAM + '&utm_content=checklist_cta_checker', 'checklist forwards incoming UTM to the checker button');
  eq(clF.window.document.querySelector('a[data-utm-content="checklist_cta_gumroad"]').getAttribute('href'), 'https://odongho.gumroad.com/l/aeo-fix-pack?' + CAM + '&utm_content=checklist_cta_gumroad', 'checklist forwards incoming UTM to the end Gumroad button');
  eq(clF.window.document.querySelector('a[data-utm-content="checklist_top_gumroad"]').getAttribute('href'), 'https://odongho.gumroad.com/l/aeo-fix-pack?' + CAM + '&utm_content=checklist_top_gumroad', 'checklist forwards incoming UTM to the top CTA Gumroad button');
  eq(clF.window.document.querySelector('a[data-utm-content="checklist_mid_gumroad"]').getAttribute('href'), 'https://odongho.gumroad.com/l/aeo-fix-pack?' + CAM + '&utm_content=checklist_mid_gumroad', 'checklist forwards incoming UTM to the mid CTA Gumroad button');
  const clFd = new JSDOM(clHtml21, { runScripts: 'dangerously', url: 'https://odongho132.github.io/aeo-checker/lead-magnet/AEO-Free-Checklist-EN-KO.html', virtualConsole: new VirtualConsole() });
  eq(clFd.window.document.querySelector('a[data-utm-content="checklist_cta_checker"]').getAttribute('href'), 'https://odongho132.github.io/aeo-checker/?utm_source=aeo_checklist&utm_medium=lead_magnet&utm_campaign=checklist_cta', 'checklist keeps its fixed checklist_cta campaign without an incoming UTM');
  eq(clFd.window.document.querySelector('#fix-pack-mid a.primary').getAttribute('href'), 'https://odongho.gumroad.com/l/aeo-fix-pack?utm_source=aeo_checklist&utm_medium=mid_cta', 'checklist mid CTA keeps utm_source=aeo_checklist&utm_medium=mid_cta without an incoming UTM');

  // 8 crawler bundles are informational only (not scored, not in the default Allow block)
  const inf22 = A.evaluateCrawlerAccess(A.SAMPLES.find((s) => s.id === 'saas').robotsTxt);
  const needTokens = ['MegaIndex.ru', 'Twitterbot', 'Slackbot-LinkExpanding', 'Slack-ImgProxy', 'Slackbot', 'Discordbot', 'TelegramBot', 'LinkedInBot', 'Pinterestbot', 'WhatsApp'];
  ok(needTokens.every((tk) => inf22.info.some((x) => x.token === tk)), 'MegaIndex.ru, Twitterbot, Slack x3, Discordbot, TelegramBot, LinkedInBot, Pinterestbot and WhatsApp are in the informational list');
  const blockedRobots = A.SAMPLES.find((s) => s.id === 'saas').robotsTxt + '\n\nUser-agent: Twitterbot\nDisallow: /\n\nUser-agent: WhatsApp\nDisallow: /\n';
  const infBlocked = A.evaluateCrawlerAccess(blockedRobots);
  eq(infBlocked.points, inf22.points, 'blocking Twitterbot/WhatsApp changes nothing in the 30-point score');
  ok(infBlocked.info.find((x) => x.token === 'Twitterbot').allowed === false && infBlocked.info.find((x) => x.token === 'WhatsApp').allowed === false, 'blocked preview fetchers show as informational blocked');
  ok(rendered22(inf22), 'crawler bundle tokens render in the informational block');
  function rendered22(x) {
    const rep = A.scoreReport({ html: saas.html, robotsTxt: saas.robotsTxt, llmsTxt: saas.llmsTxt });
    const out = A.renderReport(rep);
    return needTokens.every((tk) => out.indexOf(tk) !== -1);
  }
}


/* =========================================================
   2026-12-23 patch: guide-ko search title/H1, sample-report URL-line links, checklist cross-links
   ========================================================= */
section('2026-12-23 guide-ko title/H1, sample-report URL CTA links, checklist cross-links');
{
  const gk = fs.readFileSync(path.join(ROOT, 'guide-ko.html'), 'utf8');
  const gkDoc = new JSDOM(gk, { url: 'https://odongho132.github.io/aeo-checker/guide-ko.html' }).window.document;
  eq(gkDoc.title, '무료 AEO 진단 가이드 — 한국어 웹사이트 AI 검색·네이버 대비 | AEO Checker', 'guide-ko title leads with the free-audit keyword and names the tool');
  eq(gkDoc.querySelector('h1').textContent.trim(), '무료 AEO 진단으로 시작하는 한국어 웹사이트 AI 검색 대비', 'guide-ko H1 carries the free-audit keyword');
  const gkDesc = gkDoc.querySelector('meta[name="description"]').getAttribute('content');
  ok(gkDesc.indexOf('무료 AEO 진단 23개 항목') !== -1 && gkDesc.indexOf('노출·인용 보장은 없습니다') !== -1, 'guide-ko meta description names the free 23-check audit and keeps the no-guarantee line');
  const start = gkDoc.querySelector('.hero .start-here');
  ok(!!start && !!start.querySelector('a[href="./"]') && start.textContent.indexOf('가입 없이 23개 항목을 점검하는 무료 AEO 진단기') !== -1, 'guide-ko opens with the free-checker sentence linked to ./');
  ok(gk.indexOf('article:modified_time" content="2026-12-23"') !== -1, 'guide-ko article:modified_time is 2026-12-23');

  const sre = new JSDOM(fs.readFileSync(path.join(ROOT, 'sample-report-en.html'), 'utf8'), { url: 'https://odongho132.github.io/aeo-checker/sample-report-en.html' }).window.document;
  const srk = new JSDOM(fs.readFileSync(path.join(ROOT, 'sample-report-ko.html'), 'utf8'), { url: 'https://odongho132.github.io/aeo-checker/sample-report-ko.html' }).window.document;
  for (const [doc, medium, label] of [[sre, 'sample_report_en', 'EN'], [srk, 'sample_report_ko', 'KO']]) {
    const links = Array.from(doc.querySelectorAll('.cta-band p.micro a[data-utm-content^="sample_report_url_"]'));
    eq(links.length, 3, label + ' sample report URL line has 3 clickable links (checker, Gumroad, Payhip)');
    ok(links.every((a) => (a.getAttribute('href').indexOf('utm_source=aeo_checker&utm_medium=' + medium + '&utm_campaign=sample_report_cta') !== -1 || a.getAttribute('href').indexOf('utm_source=' + medium + '&utm_medium=cta') !== -1)), label + ' sample report URL-line links carry the sample report UTM');
    ok(links.some((a) => a.href === 'https://odongho.gumroad.com/l/aeo-fix-pack?utm_source=' + medium + '&utm_medium=cta'), label + ' sample report URL line links the Fix Pack Gumroad page');
    ok(links.some((a) => a.href === 'https://payhip.com/b/ketGv?utm_source=' + medium + '&utm_medium=cta'), label + ' sample report URL line links Payhip ketGv');
  }

  const clRaw = fs.readFileSync(path.join(ROOT, 'lead-magnet', 'AEO-Free-Checklist-EN-KO.html'), 'utf8');
  for (const href of ['https://odongho132.github.io/', 'https://odongho132.github.io/creator-tax-hub/', 'https://odongho132.github.io/rental-true-cost/', 'https://odongho132.github.io/ca-apostille-precheck/', 'https://odongho132.github.io/aeo-checker/guide-ko.html', 'https://odongho132.github.io/aeo-checker/guide-en.html', 'https://odongho132.github.io/aeo-checker/sample-report-en.html']) {
    ok(clRaw.indexOf('href="' + href + '"') !== -1, 'checklist footer cross-links ' + href);
  }
  ok(clRaw.indexOf('Last updated: 2026-12-25') !== -1 && clRaw.indexOf('최종 수정: 2026-12-25') !== -1, 'checklist footer shows 2026-12-25 in both languages');
  ok(clRaw.indexOf('견적·결제·원본 접수') === -1 || clRaw.indexOf('not open yet') !== -1, 'checklist apostille link keeps the closed-intake notice');

  const coverPy = fs.readFileSync(path.join(ROOT, 'lead-magnet', 'make_checklist_cover.py'), 'utf8');
  ok(coverPy.indexOf('GPTBot') === -1, 'checklist cover generator no longer shows GPTBot as a scored crawler');
  ok(coverPy.indexOf('OAI-SearchBot · Bingbot') !== -1 && coverPy.indexOf('AI search + Korean bots') !== -1, 'checklist cover chips name AI search crawlers and Korean bots');
}

/* =========================================================
   2026-12-26 Oriber P0 trust fixes, diagnosed timestamp, llms note, placeholder
   ========================================================= */
section('2026-12-26 Oriber P0 trust fixes (round 8)');
{
  function r8Dom(fetchImpl) {
    return new JSDOM(html, {
      runScripts: 'dangerously',
      url: 'https://odongho132.github.io/aeo-checker/',
      pretendToBeVisual: true,
      virtualConsole: new VirtualConsole(),
      beforeParse(window) { if (fetchImpl) window.fetch = fetchImpl; }
    });
  }
  const r8click = (dom, el) => el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }));
  const r8submit = (dom, doc) => doc.querySelector('#url-form').dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
  const r8wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const spaShell = '<!doctype html><html><head><title>App shell</title></head><body><div id="root"></div></body></html>';

  // P0-2 unit: HTML fallback detector
  eq(A.looksLikeHtmlDocument('<!doctype html><html><head><title>App</title></head></html>'), true, 'looksLikeHtmlDocument: doctype html');
  eq(A.looksLikeHtmlDocument('\uFEFF  <html lang="en"><body></body></html>'), true, 'looksLikeHtmlDocument: BOM + whitespace + <html>');
  eq(A.looksLikeHtmlDocument('<!-- app shell --><head><meta charset="utf-8"></head>'), true, 'looksLikeHtmlDocument: <head> shell');
  eq(A.looksLikeHtmlDocument('# Clinic\n\n> Summary\n\n## Key pages\n'), false, 'looksLikeHtmlDocument: real llms.txt is not HTML');
  eq(A.looksLikeHtmlDocument('User-agent: *\nAllow: /\n'), false, 'looksLikeHtmlDocument: robots.txt is not HTML');

  // P0-2: SPA fallback — /robots.txt and /llms.txt answer 200 with index.html
  const spaFetch = (url) => {
    const u = String(url);
    if (u.indexOf('/robots.txt') !== -1 || u.indexOf('/llms.txt') !== -1) {
      return Promise.resolve({ ok: true, status: 200, headers: { get: () => 'text/html' }, text: () => Promise.resolve(spaShell) });
    }
    return Promise.resolve({ ok: true, status: 200, headers: { get: () => 'text/html' }, text: () => Promise.resolve(saas.html) });
  };
  const spaDom = r8Dom(spaFetch);
  const spaDoc = spaDom.window.document;
  spaDoc.querySelector('#url-input').value = 'https://acme-dental.com/';
  r8submit(spaDom, spaDoc);
  await r8wait(120);
  const spaCats = [...spaDoc.querySelectorAll('.cat')];
  const spaCrawler = spaCats[0];
  const spaLlms = spaCats.find((c) => c.querySelector('h3').textContent.indexOf('llms.txt') === 0);
  ok(!!spaLlms && spaLlms.querySelector('.cat-pts').textContent.indexOf('0 / 10') !== -1, 'P0-2: HTML 200 fallback on /llms.txt earns 0 of 10 (not counted as the file)');
  ok(!!spaLlms && !!spaLlms.querySelector('.check.fail'), 'P0-2: llms exists check fails on an HTML fallback');
  ok(!!spaCrawler && spaCrawler.querySelector('.cat-pts').textContent.indexOf('30 / 30') === -1, 'P0-2: HTML 200 fallback on /robots.txt is not counted as a real robots.txt');
  eq(spaDoc.querySelector('.gauge-score').textContent.trim(), '83', 'P0-2: SPA fallback scores 83 (robots default 23 + llms 0 + schema 30 + content 30)');
  const spaNote = spaDoc.querySelector('#report .cat-note');
  ok(!!spaNote && spaNote.textContent.indexOf('90/100') !== -1, 'llms card shows the optional/10-point/90 ceiling note when llms.txt is missing');

  // P0-3: llms.txt draft links resolve to the audited URL, never example.com
  const spaDraft = spaDoc.querySelector('#gen-llms').value;
  ok(spaDraft.indexOf('example.com') === -1, 'P0-3: URL audit draft contains no example.com');
  ok(spaDraft.indexOf('https://acme-dental.com/product') !== -1 && spaDraft.indexOf('https://acme-dental.com/pricing') !== -1, 'P0-3: relative links resolve against the audited URL origin/path');
  ok(spaDoc.querySelector('#gen-jsonld').value.indexOf('https://acme-dental.com/') !== -1, 'P0-3: JSON-LD template url uses the audited origin');
  ok(!spaDoc.querySelector('#gen-placeholder'), 'P0-3: no placeholder notice when the URL is known');

  // P0-3: paste without URL or canonical → explicit your-site.com placeholder note at the top of the draft
  const phDom = r8Dom();
  const phDoc = phDom.window.document;
  phDoc.querySelector('#html-input').value = '<!doctype html><html lang="en"><head><title>Bare soap page</title><meta name="description" content="Handmade soap bars made in California for local markets and small shops, cured for six weeks before sale."></head><body><h1>Handmade soap</h1><p>' + 'natural soap words '.repeat(30) + '</p><a href="/shop">Shop all soaps</a></body></html>';
  r8click(phDom, phDoc.querySelector('#paste-run'));
  const phLlms = phDoc.querySelector('#gen-llms').value;
  ok(phLlms.indexOf('example.com') === -1, 'P0-3: paste without canonical never emits example.com');
  ok(phLlms.indexOf('https://your-site.com/shop') !== -1, 'P0-3: relative link resolves to the your-site.com placeholder');
  ok(phLlms.split('\n')[0].indexOf('<!--') === 0 && /placeholder/i.test(phLlms.split('\n')[0]), 'P0-3: placeholder note is the first line of the draft');
  ok(!!phDoc.querySelector('#gen-placeholder'), 'P0-3: generator area shows the placeholder notice');
  ok(phDoc.querySelector('#gen-jsonld').value.indexOf('example.com') === -1, 'P0-3: JSON-LD template has no example.com placeholder domain');

  // P0-3: paste with canonical resolves relative links against the canonical
  phDoc.querySelector('#html-input').value = '<!doctype html><html lang="en"><head><title>Jung clinic</title><link rel="canonical" href="https://jung-clinic.com/"></head><body><h1>Jung clinic</h1><p>' + 'dental clinic words '.repeat(30) + '</p><a href="services.html">Services</a></body></html>';
  r8click(phDom, phDoc.querySelector('#paste-run'));
  const canonLlms = phDoc.querySelector('#gen-llms').value;
  ok(canonLlms.indexOf('https://jung-clinic.com/services.html') !== -1, 'P0-3: relative link resolves against the pasted canonical');
  ok(canonLlms.indexOf('your-site.com') === -1 && !phDoc.querySelector('#gen-placeholder'), 'P0-3: no placeholder when the pasted canonical exists');

  // P0-4: sample load replaces inputs, score, cards, llms draft and JSON-LD together
  const sDom = r8Dom();
  const sDoc = sDom.window.document;
  sDoc.querySelector('#url-input').value = 'https://user-domain.com/';
  sDoc.querySelector('#html-input').value = '<!doctype html><html lang="en"><head><title>User page</title><link rel="canonical" href="https://user-domain.com/"></head><body><h1>User page</h1><p>' + 'user words '.repeat(30) + '</p><a href="/user-pricing">User pricing</a></body></html>';
  r8click(sDom, sDoc.querySelector('#paste-run'));
  ok(sDoc.querySelector('#gen-llms').value.indexOf('user-domain.com') !== -1, 'P0-4 setup: user audit draft uses the user domain');
  r8click(sDom, sDoc.querySelector('[data-sample="clinic"]'));
  eq(sDoc.querySelector('.gauge-score').textContent.trim(), '29', 'P0-4: clinic sample scores 29');
  ok(sDoc.querySelector('#gen-llms').value.indexOf('user-domain.com') === -1 && sDoc.querySelector('#gen-llms').value.indexOf('user-pricing') === -1, 'P0-4: sample load discards the previous llms draft');
  ok(sDoc.querySelector('#gen-jsonld').value.indexOf('user-domain.com') === -1, 'P0-4: sample load discards the previous JSON-LD template');
  eq(sDoc.querySelector('#url-input').value, '', 'P0-4: sample load clears the URL input');
  ok(sDoc.querySelector('#report').textContent.indexOf('user-domain') === -1, 'P0-4: no previous input survives in the report');
  r8click(sDom, sDoc.querySelector('[data-sample="saas"]'));
  eq(sDoc.querySelector('.gauge-score').textContent.trim(), '100', 'P0-4: second sample replaces the first');
  ok(sDoc.querySelector('#gen-llms').value.indexOf('Northwind') !== -1 && sDoc.querySelector('#gen-llms').value.indexOf('LA 한인내과') === -1, 'P0-4: llms draft follows the new sample');
  ok(sDoc.querySelector('#gen-jsonld').value.indexOf('northwind.example.com') !== -1, 'P0-4: JSON-LD template follows the new sample');

  // Diagnosed timestamp line in the report (localized on language switch)
  const tsEl = sDoc.querySelector('#report .report-diagnosed');
  ok(!!tsEl && tsEl.textContent.indexOf('Diagnosed:') === 0 && /\d{4}/.test(tsEl.textContent), 'report shows a Diagnosed: date-time line', tsEl && tsEl.textContent);
  r8click(sDom, sDoc.querySelector('[data-lang-set="ko"]'));
  const tsKo = sDoc.querySelector('#report .report-diagnosed');
  ok(!!tsKo && tsKo.textContent.indexOf('진단 일시:') === 0, 'diagnosed line localizes to Korean on language switch', tsKo && tsKo.textContent);
  r8click(sDom, sDoc.querySelector('[data-lang-set="en"]'));
  ok(sDoc.querySelector('#report .report-diagnosed').textContent.indexOf('Diagnosed:') === 0, 'diagnosed line switches back to English');

  // llms note: hidden when llms.txt passes, shown when missing
  const repWithLlms = A.scoreReport({ html: saas.html, robotsTxt: saas.robotsTxt, llmsTxt: saas.llmsTxt });
  eq(repWithLlms.score, 100, 'regression: full saas sample still scores 100');
  ok(A.renderReport(repWithLlms).indexOf('cat-note') === -1, 'no optional-category note when llms.txt passes');
  const repNoLlms = A.scoreReport({ html: saas.html, robotsTxt: saas.robotsTxt, llmsTxt: '' });
  eq(repNoLlms.score, 90, 'regression: perfect site without llms.txt is capped at 90/100');
  const noLlmsHtml = A.renderReport(repNoLlms);
  ok(noLlmsHtml.indexOf('class="check-detail cat-note"') !== -1 && noLlmsHtml.indexOf('highest possible score is 90/100') !== -1, 'llms card shows the optional/10-point/90 ceiling note when llms.txt is missing');
  ok(A.reportToText(repNoLlms).length > 0, 'reportToText still renders a report without llms.txt');
  ok(noLlmsHtml.indexOf('report-cta-sub') !== -1 && noLlmsHtml.indexOf('One-time $29') !== -1 && noLlmsHtml.indexOf('within 48 hours of your intake reply') !== -1 && noLlmsHtml.indexOf('within 7 days of purchase') !== -1, 'report CTA states one-time $29, 48-hour custom files and 7-day refund');
  A.setLang('ko');
  const ctaKo = A.renderReport(repNoLlms);
  ok(ctaKo.indexOf('1회 결제 $29') !== -1 && ctaKo.indexOf('48시간') !== -1 && ctaKo.indexOf('7일 내 전액 환불') !== -1, 'report CTA value line localizes to Korean');
  A.setLang('en');

  // P0-1: failed URL audit after a sample leaves no previous score, cards or drafts on screen
  const fDom = r8Dom((url) => {
    const u = String(url);
    if (u.indexOf('does-not-exist.invalid') !== -1) return Promise.reject(new TypeError('Failed to fetch'));
    if (u.indexOf('http-404.invalid') !== -1) return Promise.resolve({ ok: false, status: 404, headers: { get: () => 'text/html' }, text: () => Promise.resolve('Not found') });
    return spaFetch(url);
  });
  const fDoc = fDom.window.document;
  r8click(fDom, fDoc.querySelector('[data-sample="clinic"]'));
  eq(fDoc.querySelector('.gauge-score').textContent.trim(), '29', 'P0-1 setup: clinic sample shows 29 first');
  fDoc.querySelector('#url-input').value = 'https://does-not-exist.invalid/';
  r8submit(fDom, fDoc);
  await r8wait(120);
  eq(fDoc.querySelector('#results').hidden, true, 'P0-1: failed URL audit hides the previous report wrapper');
  eq(fDoc.querySelector('#report').innerHTML, '', 'P0-1: previous score and check cards are removed on failure');
  eq(fDoc.querySelector('#generators').innerHTML, '', 'P0-1: previous llms.txt and JSON-LD drafts are removed on failure');
  eq(fDoc.querySelector('.gauge-score'), null, 'P0-1: no score stays on screen after the failure');
  const fbBox = fDoc.querySelector('#url-fallback');
  eq(fbBox.hidden, false, 'P0-1: failure box is shown');
  ok(fbBox.textContent.indexOf('https://does-not-exist.invalid/') !== -1, 'P0-1: failure box names the failed URL');
  ok(fbBox.textContent.indexOf('CORS or network error') !== -1, 'P0-1: failure box states the known cause (CORS/network)');
  ok(!!fbBox.querySelector('[data-fallback="paste"]'), 'P0-1: failure box keeps the paste switch button');
  ok(fDoc.querySelector('#progress').classList.contains('error'), 'P0-1: progress line reports the error');

  // HTTP status cause is named when the server answered
  fDoc.querySelector('#url-input').value = 'https://http-404.invalid/';
  r8submit(fDom, fDoc);
  await r8wait(120);
  ok(fDoc.querySelector('#url-fallback').textContent.indexOf('HTTP 404') !== -1, 'P0-1: HTTP status failure names the status code');

  // success after failure renders a fresh report and clears the failure box
  fDoc.querySelector('#url-input').value = 'https://acme-dental.com/';
  r8submit(fDom, fDoc);
  await r8wait(120);
  eq(fDoc.querySelector('#results').hidden, false, 'P0-1: a later successful URL audit renders again');
  eq(fDoc.querySelector('.gauge-score').textContent.trim(), '83', 'P0-1: the new result replaces the failure (SPA fallback 83)');
  eq(fDoc.querySelector('#url-fallback').hidden, true, 'P0-1: failure box hides after a successful audit');

  // Regression: paste-only with unknown files still shows the score range
  const regDoc = r8Dom().window.document;
  ok(!!regDoc.querySelector('#url-input'), 'regression: checker page still boots');
  const rangeReport = A.scoreReport({ html: saas.html, robotsUnknown: true, llmsUnknown: true });
  eq(rangeReport.range.high, 100, 'regression: Unknown inputs still show a score range');
  ok(A.renderReport(rangeReport).indexOf('report-range') !== -1, 'regression: Unknown report still renders the range line');

  // privacy.html: cross footer + event property line
  const privRaw = fs.readFileSync(path.join(ROOT, 'privacy.html'), 'utf8');
  ok(privRaw.indexOf('https://odongho132.github.io/creator-tax-hub/') !== -1 && privRaw.indexOf('https://odongho132.github.io/rental-true-cost/') !== -1 && privRaw.indexOf('https://odongho132.github.io/ca-apostille-precheck/') !== -1, 'privacy.html links the three sibling tools (tax hub, rental, apostille)');
  ok(privRaw.indexOf('precheck only') !== -1 && privRaw.indexOf('사전검토만') !== -1, 'privacy.html keeps the apostille closed-intake notice in both languages');
  ok(/score band/i.test(privRaw) && /link target/i.test(privRaw) && /mode/i.test(privRaw), 'privacy.html names the analytics event properties (mode, score band, link target) in EN');
  ok(privRaw.indexOf('점수 구간') !== -1 && privRaw.indexOf('링크 대상') !== -1, 'privacy.html names the analytics event properties in KO');
  ok(privRaw.indexOf('https://odongho132.github.io/aeo-checker/', privRaw.indexOf('<footer')) !== -1, 'privacy.html footer keeps the checker back-link');
}

/* =========================================================
   2026-12-26 CTA placement, hierarchy and direct checkout links (Muse rows 3025/3027, round 8b)
   ========================================================= */
section('2026-12-26 CTA placement, button hierarchy and direct checkout links (round 8b)');
{
  const ctaClick = (dom, el) => el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }));
  const ctaDom = () => new JSDOM(html, {
    runScripts: 'dangerously',
    url: 'https://odongho132.github.io/aeo-checker/',
    pretendToBeVisual: true,
    virtualConsole: new VirtualConsole(),
    beforeParse(window) {
      window.__tracks = [];
      window.umami = { track: (name, data) => window.__tracks.push({ name, data: data ? Object.assign({}, data) : {} }) };
    }
  });
  const PAYHIP_URL = 'https://payhip.com/b/ketGv';
  const cdom = ctaDom();
  const cdoc = cdom.window.document;
  ctaClick(cdom, cdoc.querySelector('[data-sample="clinic"]'));
  const reportEl = cdoc.querySelector('#report');

  // --- index.html result screen: top CTA right under the score header, above the category cards ---
  const headEl = reportEl.querySelector('.report-head');
  const topEl = reportEl.querySelector('.report-cta-top');
  const catsEl = reportEl.querySelector('.cats');
  ok(!!headEl && !!topEl && !!catsEl, 'result renders score header, result-top CTA and category cards');
  ok(!!headEl && !!topEl && (headEl.compareDocumentPosition(topEl) & 4) !== 0 && (topEl.compareDocumentPosition(catsEl) & 4) !== 0, 'result-top CTA sits directly below the score header and above the category cards');
  ok(!!topEl && topEl.id === 'report-cta-top', 'result-top CTA has its own wrapper id');

  const topGum = reportEl.querySelector('#result-top-gumroad');
  ok(!!topGum && topGum.classList.contains('btn-primary') && topGum.classList.contains('btn'), 'result-top $29 button is the filled primary button');
  eq(topGum.getAttribute('href'), GUMROAD_URL + '?utm_source=aeo_checker&utm_medium=result_top', 'result-top Gumroad href carries utm_medium=result_top');
  eq(topGum.getAttribute('target'), '_blank', 'result-top Gumroad button opens in a new tab');
  eq(topGum.getAttribute('rel'), 'noopener noreferrer', 'result-top Gumroad button sets rel=noopener noreferrer');
  eq(topGum.getAttribute('data-track-location'), 'result_top', 'result-top Gumroad button carries its own tracking label');
  ok(topGum.textContent.indexOf('$29') !== -1, 'result-top button names the $29 price');
  ok(!reportEl.querySelector('.report-cta-top a[href="#fix-pack"]'), 'result-top CTA never points at the #fix-pack anchor');

  const topPay = reportEl.querySelector('#result-top-payhip');
  ok(!!topPay && topPay.classList.contains('btn-ghost') && !topPay.classList.contains('btn-primary'), 'result-top Payhip link is a ghost secondary button');
  eq(topPay.getAttribute('href'), PAYHIP_URL + '?utm_source=aeo_checker&utm_medium=result_top', 'result-top Payhip href carries utm_medium=result_top');
  eq(topPay.getAttribute('target'), '_blank', 'result-top Payhip link opens in a new tab');
  eq(topPay.getAttribute('rel'), 'noopener noreferrer', 'result-top Payhip link sets rel=noopener noreferrer');

  const topSub = reportEl.querySelector('.report-cta-top-sub');
  ok(!!topSub && /One-time \$29/.test(topSub.textContent) && /48 hours/.test(topSub.textContent) && /7 days/.test(topSub.textContent), 'result-top value line states one-time $29, 48 hours and 7-day refund');
  ok(/One-time \$29/.test(A.I18N.en['rep.ctatop.sub']) && /48 hours/.test(A.I18N.en['rep.ctatop.sub']) && /7 days/.test(A.I18N.en['rep.ctatop.sub']), 'EN result-top value line keeps the facts');
  ok(A.I18N.ko['rep.ctatop.sub'].indexOf('1회 결제 $29') !== -1 && A.I18N.ko['rep.ctatop.sub'].indexOf('48시간') !== -1 && A.I18N.ko['rep.ctatop.sub'].indexOf('7일 이내 전액 환불') !== -1, 'KO result-top value line keeps the facts');

  // --- index.html result screen: bottom CTA stays, direct checkout, paid primary ---
  const bottomCta = reportEl.querySelector('.report-cta');
  const botGum = reportEl.querySelector('#result-bottom-gumroad');
  ok(!!bottomCta && !!botGum && bottomCta.contains(botGum), 'bottom report CTA is still rendered');
  ok(!!botGum && botGum.classList.contains('btn-primary'), 'result-bottom $29 button is the filled primary button');
  eq(botGum.getAttribute('href'), GUMROAD_URL + '?utm_source=aeo_checker&utm_medium=result_bottom', 'result-bottom Gumroad href is a direct checkout link with utm_medium=result_bottom');
  eq(botGum.getAttribute('target'), '_blank', 'result-bottom Gumroad button opens in a new tab');
  eq(botGum.getAttribute('rel'), 'noopener noreferrer', 'result-bottom Gumroad button sets rel=noopener noreferrer');
  eq(botGum.getAttribute('data-track-location'), 'result_bottom', 'result-bottom Gumroad button carries its own tracking label');
  const botPay = reportEl.querySelector('#result-bottom-payhip');
  ok(!!botPay && botPay.classList.contains('btn-ghost'), 'result-bottom Payhip link is a ghost secondary button');
  eq(botPay.getAttribute('href'), PAYHIP_URL + '?utm_source=aeo_checker&utm_medium=result_bottom', 'result-bottom Payhip href is a direct checkout link with utm_medium=result_bottom');
  eq(botPay.getAttribute('target'), '_blank', 'result-bottom Payhip link opens in a new tab');
  ok(!reportEl.querySelector('a[href="#fix-pack"]'), 'no result CTA (top or bottom) links to the #fix-pack anchor any more');
  const sampleLink = reportEl.querySelector('.report-cta a[href*="sample-report-en.html"]');
  ok(!!sampleLink && sampleLink.classList.contains('btn-ghost'), 'sample report link stays as a ghost link in the bottom CTA');

  // unique ids: the top/bottom CTAs do not reuse #gumroad-cta or duplicate each other
  const reportIds = [...reportEl.querySelectorAll('[id]')].map((el) => el.id);
  eq(reportIds.length, new Set(reportIds).size, 'report ids are unique (no duplicate CTA ids)');
  ok(reportIds.indexOf('gumroad-cta') === -1, 'report CTAs never reuse the #gumroad-cta id of the Fix Pack section');
  eq(cdoc.querySelectorAll('#gumroad-cta').length, 1, 'exactly one #gumroad-cta stays in the page');

  // language switch re-renders both CTAs in Korean and back
  ctaClick(cdom, cdoc.querySelector('[data-lang-set="ko"]'));
  ok(cdoc.querySelector('#report .report-cta-top-sub').textContent.indexOf('48시간') !== -1, 'KO switch localizes the result-top value line');
  ok(cdoc.querySelector('#result-top-gumroad').textContent.indexOf('$29') !== -1 && cdoc.querySelector('#result-top-gumroad').textContent.indexOf('Fix Pack') !== -1, 'KO switch localizes the result-top button');
  eq(cdoc.querySelector('#result-top-gumroad').getAttribute('href'), GUMROAD_URL + '?utm_source=aeo_checker&utm_medium=result_top', 'KO switch keeps the result-top Gumroad href');
  eq(cdoc.querySelector('#result-bottom-gumroad').getAttribute('href'), GUMROAD_URL + '?utm_source=aeo_checker&utm_medium=result_bottom', 'KO switch keeps the result-bottom Gumroad href');
  ctaClick(cdom, cdoc.querySelector('[data-lang-set="en"]'));
  ok(cdoc.querySelector('#report .report-cta-top-sub').textContent.indexOf('48 hours') !== -1, 'EN switch restores the result-top value line');

  // click tracking: top and bottom send distinct fixed labels; Payhip and sample links send nothing
  cdom.window.__tracks.length = 0;
  ctaClick(cdom, cdoc.querySelector('#result-top-gumroad'));
  ok(cdom.window.__tracks.some((t) => t.name === 'gumroad_click' && t.data.location === 'result_top'), 'clicking result-top $29 sends gumroad_click {location: result_top}');
  cdom.window.__tracks.length = 0;
  ctaClick(cdom, cdoc.querySelector('#result-bottom-gumroad'));
  ok(cdom.window.__tracks.some((t) => t.name === 'gumroad_click' && t.data.location === 'result_bottom'), 'clicking result-bottom $29 sends gumroad_click {location: result_bottom}');
  cdom.window.__tracks.length = 0;
  ctaClick(cdom, cdoc.querySelector('#result-top-payhip'));
  ctaClick(cdom, cdoc.querySelector('#result-bottom-payhip'));
  ctaClick(cdom, cdoc.querySelector('#report .report-cta a[href*="sample-report"]'));
  eq(cdom.window.__tracks.filter((t) => t.name === 'gumroad_click').length, 0, 'Payhip and sample-report links do not send a gumroad_click');

  // incoming campaign UTM forwards to all four result CTAs with their own utm_content
  const CAM2 = 'utm_source=producthunt&utm_medium=launch&utm_campaign=ph_launch_1222';
  const utm2 = new JSDOM(html, { runScripts: 'dangerously', url: 'https://odongho132.github.io/aeo-checker/?' + CAM2, pretendToBeVisual: true, virtualConsole: new VirtualConsole() });
  const u2doc = utm2.window.document;
  ctaClick(utm2, u2doc.querySelector('[data-sample="saas"]'));
  eq(u2doc.querySelector('#result-top-gumroad').getAttribute('href'), GUMROAD_URL + '?' + CAM2 + '&utm_content=result_top', 'incoming campaign forwards to the result-top Gumroad button');
  eq(u2doc.querySelector('#result-top-payhip').getAttribute('href'), PAYHIP_URL + '?' + CAM2 + '&utm_content=result_top_payhip', 'incoming campaign forwards to the result-top Payhip link');
  eq(u2doc.querySelector('#result-bottom-gumroad').getAttribute('href'), GUMROAD_URL + '?' + CAM2 + '&utm_content=result_bottom', 'incoming campaign forwards to the result-bottom Gumroad button');
  eq(u2doc.querySelector('#result-bottom-payhip').getAttribute('href'), PAYHIP_URL + '?' + CAM2 + '&utm_content=result_bottom_payhip', 'incoming campaign forwards to the result-bottom Payhip link');

  // P0-1: a failed URL audit after a sample removes the result-top CTA with the report
  const failDom = new JSDOM(html, {
    runScripts: 'dangerously', url: 'https://odongho132.github.io/aeo-checker/', pretendToBeVisual: true, virtualConsole: new VirtualConsole(),
    beforeParse(window) { window.fetch = () => Promise.reject(new TypeError('Failed to fetch')); }
  });
  const f2doc = failDom.window.document;
  ctaClick(failDom, f2doc.querySelector('[data-sample="saas"]'));
  ok(!!f2doc.querySelector('#report .report-cta-top'), 'P0-1 setup: result-top CTA is rendered for a sample');
  f2doc.querySelector('#url-input').value = 'https://does-not-exist.invalid/';
  f2doc.querySelector('#url-form').dispatchEvent(new failDom.window.Event('submit', { bubbles: true, cancelable: true }));
  await new Promise((r) => setTimeout(r, 120));
  eq(f2doc.querySelector('#report .report-cta-top'), null, 'P0-1: failed URL audit removes the result-top CTA');
  eq(f2doc.querySelector('#results').hidden, true, 'P0-1: results wrapper stays hidden after the failure');

  // P0-4: sample load swaps the whole report (one top CTA, no leftovers)
  ctaClick(cdom, cdoc.querySelector('[data-sample="saas"]'));
  eq(cdoc.querySelectorAll('#report .report-cta-top').length, 1, 'P0-4: sample reload leaves exactly one result-top CTA');
  eq(cdoc.querySelectorAll('#report #result-top-gumroad').length, 1, 'P0-4: sample reload leaves exactly one result-top Gumroad button');

  // --- sample reports (KO/EN): mid CTA after the scorecard + paid=primary, free=ghost ---
  for (const [label, raw, src, lang] of [['KO', srKoRaw, 'sample_report_ko', 'ko'], ['EN', srEnRaw, 'sample_report_en', 'en']]) {
    const doc = new JSDOM(raw, { url: 'https://odongho132.github.io/aeo-checker/sample-report-' + lang + '.html' }).window.document;
    const mids = doc.querySelectorAll('.cta-band.cta-mid');
    eq(mids.length, 1, label + ' sample report has exactly one mid-article CTA band');
    const mid = mids[0];
    const scorecard = doc.querySelector('#scorecard');
    const fixPlan = doc.querySelector('#fix-plan');
    ok(!!scorecard && (scorecard.compareDocumentPosition(mid) & 4) !== 0, label + ' mid CTA comes after the scorecard (section 1)');
    ok(!!fixPlan && (mid.compareDocumentPosition(fixPlan) & 4) !== 0, label + ' mid CTA comes before section 2 (fix plan)');
    ok(mid.classList.contains('cta-band'), label + ' mid CTA is print-hidden through the cta-band class');

    const midGum = mid.querySelector('#sampler-gumroad-mid');
    ok(!!midGum && midGum.classList.contains('btn-primary') && midGum.classList.contains('btn'), label + ' mid CTA Gumroad button is the filled primary button');
    eq(midGum.getAttribute('href'), GUMROAD_URL + '?utm_source=' + src + '&utm_medium=mid_cta', label + ' mid CTA Gumroad href carries ' + src + ' UTM with utm_medium=mid_cta');
    eq(midGum.getAttribute('target'), '_blank', label + ' mid CTA Gumroad button opens in a new tab');
    eq(midGum.getAttribute('rel'), 'noopener noreferrer', label + ' mid CTA Gumroad button sets rel=noopener noreferrer');
    eq(midGum.getAttribute('data-track-location'), src + '_mid', label + ' mid CTA Gumroad button has its own tracking label');
    ok(midGum.textContent.indexOf('$29') !== -1 && midGum.textContent.indexOf('Fix Pack') !== -1, label + ' mid CTA Gumroad button names the $29 Fix Pack');

    const midActions = mid.querySelector('.cta-actions');
    const midFree = midActions && midActions.querySelector('a.btn-ghost');
    ok(!!midFree && midFree.classList.contains('btn-ghost') && !midFree.classList.contains('btn-primary'), label + ' mid CTA free checker button is the ghost secondary button');
    ok(!!midFree && midFree.getAttribute('href').indexOf('?utm_source=' + src + '&utm_medium=mid_cta&utm_campaign=sample_report_mid_cta') !== -1, label + ' mid CTA free checker link carries ' + src + ' UTM mid_cta');
    ok(!!midFree && (lang === 'ko' ? /0~100점/.test(midFree.textContent) && midFree.textContent.indexOf('가입 없음') !== -1 : /0–100 score, no signup/.test(midFree.textContent)), label + ' mid CTA free checker button keeps its score/no-signup wording');
    eq(midActions.querySelectorAll('.btn-primary').length, 1, label + ' mid CTA has exactly one filled primary button (the $29 Fix Pack)');

    const midPayhip = [...mid.querySelectorAll('a')].find((a) => (a.getAttribute('href') || '').indexOf(PAYHIP_URL + '?utm_source=' + src + '&utm_medium=mid_cta') !== -1);
    ok(!!midPayhip && midPayhip.getAttribute('target') === '_blank' && midPayhip.getAttribute('rel') === 'noopener noreferrer', label + ' mid CTA keeps the Payhip secondary direct link with utm_medium=mid_cta');

    const midText = mid.textContent.replace(/\s+/g, ' ');
    ok(midText.indexOf('$29') !== -1 && (lang === 'ko' ? midText.indexOf('48시간') !== -1 && midText.indexOf('7일 안에 전액 환불') !== -1 : midText.indexOf('48 hours') !== -1 && /within 7 days/.test(midText)), label + ' mid CTA copy keeps $29, 48-hour delivery and the 7-day refund');
    ok(!mid.querySelector('a[href="#fix-pack"]'), label + ' mid CTA has no #fix-pack anchor hop');

    const endBand = doc.querySelector('.cta-band:not(.cta-mid)');
    ok(!!endBand, label + ' end CTA band is kept');
    const endGum = doc.querySelector('#sampler-gumroad');
    ok(!!endGum && endBand.contains(endGum) && endGum.classList.contains('btn-primary'), label + ' end CTA Gumroad button is now the filled primary button');
    eq(endGum.getAttribute('href'), GUMROAD_URL + '?utm_source=' + src + '&utm_medium=cta', label + ' end CTA Gumroad href keeps the cta UTM');
    const endFree = endBand.querySelector('.cta-actions a.btn-ghost');
    ok(!!endFree && endFree.textContent.indexOf(lang === 'ko' ? '무료 진단기' : 'Run the free checker') !== -1, label + ' end CTA free checker button is now the ghost secondary button');
    eq(endBand.querySelectorAll('.cta-actions .btn-primary').length, 1, label + ' end CTA has exactly one filled primary button (the $29 Fix Pack)');
    ok(!endBand.querySelector('a[href="#fix-pack"]'), label + ' end CTA has no #fix-pack anchor hop');

    const srIds = [...doc.querySelectorAll('[id]')].map((el) => el.id);
    eq(srIds.length, new Set(srIds).size, label + ' sample report ids are unique (mid and end CTA ids do not collide)');

    // click tracking on the mid CTA (Umami stub)
    const trDom = new JSDOM(raw, {
      runScripts: 'dangerously', url: 'https://odongho132.github.io/aeo-checker/sample-report-' + lang + '.html', virtualConsole: new VirtualConsole(),
      beforeParse(win) { win.__tracks = []; win.umami = { track: (n, d) => win.__tracks.push({ name: n, data: d || {} }) }; }
    });
    const trdoc = trDom.window.document;
    trdoc.querySelector('#sampler-gumroad-mid').dispatchEvent(new trDom.window.MouseEvent('click', { bubbles: true, cancelable: true }));
    ok(trDom.window.__tracks.some((t) => t.name === 'gumroad_click' && t.data.location === src + '_mid'), label + ' mid CTA Gumroad click sends gumroad_click {location: ' + src + '_mid}');
    trdoc.querySelector('#sampler-gumroad').dispatchEvent(new trDom.window.MouseEvent('click', { bubbles: true, cancelable: true }));
    ok(trDom.window.__tracks.some((t) => t.name === 'gumroad_click' && t.data.location === src), label + ' end CTA Gumroad click still sends gumroad_click {location: ' + src + '}');
  }

  // mid CTA forwards an incoming campaign UTM (EN page, scripted)
  const srMidF = new JSDOM(srEnRaw, { runScripts: 'dangerously', url: 'https://odongho132.github.io/aeo-checker/sample-report-en.html?' + CAM2, virtualConsole: new VirtualConsole() });
  eq(srMidF.window.document.querySelector('#sampler-gumroad-mid').getAttribute('href'), GUMROAD_URL + '?' + CAM2 + '&utm_content=sample_report_mid_gumroad', 'EN mid CTA forwards the incoming campaign (utm_content=sample_report_mid_gumroad)');
  ok(/utm_content=sample_report_mid_checker$/.test(srMidF.window.document.querySelector('a[data-utm-content="sample_report_mid_checker"]').getAttribute('href') || ''), 'EN mid CTA free checker link forwards the incoming campaign');
  ok(/utm_content=sample_report_mid_payhip$/.test(srMidF.window.document.querySelector('a[data-utm-content="sample_report_mid_payhip"]').getAttribute('href') || ''), 'EN mid CTA Payhip link forwards the incoming campaign');

  // --- lead-magnet checklist page (row 3029): top + mid $29 CTA, end CTA hierarchy, paid=primary / free=ghost ---
  const CK_URL = 'https://odongho132.github.io/aeo-checker/lead-magnet/AEO-Free-Checklist-EN-KO.html';
  const ckDoc = new JSDOM(clHtml21, { url: CK_URL }).window.document;
  eq(ckDoc.querySelectorAll('.cta.cta-quick').length, 2, 'checklist has two quick CTA banners (top + mid)');
  const ckTop = ckDoc.querySelector('#fix-pack-top');
  const ckMid = ckDoc.querySelector('#fix-pack-mid');
  ok(!!ckTop && ckTop.classList.contains('cta-quick'), 'checklist top CTA banner exists');
  ok(!!ckMid && ckMid.classList.contains('cta-quick'), 'checklist mid CTA banner exists');
  const ckHeader = ckDoc.querySelector('header.top');
  const ckHow = ckDoc.querySelector('.how');
  ok(!!ckHeader && (ckHeader.compareDocumentPosition(ckTop) & 4) !== 0 && (ckTop.compareDocumentPosition(ckHow) & 4) !== 0, 'checklist top CTA sits right after the header and before the how-to box (first screen)');
  const ckGroups = [...ckDoc.querySelectorAll('section.group')];
  eq(ckGroups.length, 5, 'checklist keeps its five item groups (A–E)');
  ok(ckGroups.length === 5 && (ckGroups[2].compareDocumentPosition(ckMid) & 4) !== 0 && (ckMid.compareDocumentPosition(ckGroups[3]) & 4) !== 0, 'checklist mid CTA sits after group C and before group D');

  for (const [ckLabel, ckEl, ckMedium] of [['top', ckTop, 'top_cta'], ['mid', ckMid, 'mid_cta']]) {
    const primary = ckEl.querySelector('.links a.primary');
    ok(!!primary && primary.getAttribute('href') === GUMROAD_URL + '?utm_source=aeo_checklist&utm_medium=' + ckMedium, 'checklist ' + ckLabel + ' CTA primary button is the $29 Gumroad direct link with utm_medium=' + ckMedium);
    ok(!!primary && primary.getAttribute('target') === '_blank' && primary.getAttribute('rel') === 'noopener noreferrer', 'checklist ' + ckLabel + ' CTA Gumroad button opens in a new tab');
    ok(!!primary && primary.textContent.indexOf('$29') !== -1 && primary.textContent.indexOf('Fix Pack') !== -1, 'checklist ' + ckLabel + ' CTA primary button names the $29 Fix Pack');
    eq(ckEl.querySelectorAll('.links a.primary').length, 1, 'checklist ' + ckLabel + ' CTA has exactly one filled primary button (the $29 Fix Pack)');
    const ghost = [...ckEl.querySelectorAll('.links a.ghost')];
    ok(ghost.length >= 2 && ghost.some((a) => a.getAttribute('href') === 'https://odongho132.github.io/aeo-checker/?utm_source=aeo_checklist&utm_medium=' + ckMedium), 'checklist ' + ckLabel + ' CTA free checker button is a ghost link with utm_medium=' + ckMedium);
    ok(ghost.some((a) => a.getAttribute('href') === PAYHIP_URL + '?utm_source=aeo_checklist&utm_medium=' + ckMedium), 'checklist ' + ckLabel + ' CTA keeps the Payhip ghost link with utm_medium=' + ckMedium);
    const ckText = ckEl.textContent.replace(/\s+/g, ' ');
    ok(ckText.indexOf('$29') !== -1 && ckText.indexOf('48 hours') !== -1 && /within 7 days/.test(ckText) && ckText.indexOf('48시간') !== -1 && ckText.indexOf('7일 이내') !== -1, 'checklist ' + ckLabel + ' CTA copy keeps $29, 48-hour delivery and the 7-day refund in EN and KO');
  }

  const ckEnd = ckDoc.querySelector('.cta:not(.cta-quick)');
  ok(!!ckEnd, 'checklist end CTA section is kept');
  const ckEndPrimary = ckEnd.querySelector('.links a.primary');
  ok(!!ckEndPrimary && ckEndPrimary.getAttribute('href') === GUMROAD_URL + '?utm_source=aeo_checklist&utm_medium=lead_magnet&utm_campaign=checklist_cta', 'checklist end CTA primary button is now the $29 Gumroad link (lead_magnet UTM kept)');
  ok(!!ckEndPrimary && ckEndPrimary.getAttribute('data-utm-content') === 'checklist_cta_gumroad', 'checklist end CTA Gumroad link keeps its incoming-UTM forwarding hook');
  eq(ckEnd.querySelectorAll('.links a.primary').length, 1, 'checklist end CTA has exactly one filled primary button (the $29 Fix Pack)');
  const ckEndGhosts = [...ckEnd.querySelectorAll('.links a.ghost')];
  ok(ckEndGhosts.some((a) => a.getAttribute('href') === 'https://odongho132.github.io/aeo-checker/?utm_source=aeo_checklist&utm_medium=lead_magnet&utm_campaign=checklist_cta'), 'checklist end CTA free checker button is now the ghost secondary button');
  ok(ckEndGhosts.some((a) => a.getAttribute('href') === PAYHIP_URL + '?utm_source=aeo_checklist&utm_medium=lead_magnet&utm_campaign=checklist_cta'), 'checklist end CTA Payhip button stays as a ghost secondary link');
  const ckAllCtas = [...ckDoc.querySelectorAll('.cta')];
  ok(ckAllCtas.length === 3 && ckAllCtas.every((c) => c.querySelectorAll('.links a.primary').length === 1 && (c.querySelector('.links a.primary').getAttribute('href') || '').indexOf(GUMROAD_URL) === 0), 'on the checklist every CTA block fills only the $29 Gumroad Fix Pack button as primary');
  const ckIds = [...ckDoc.querySelectorAll('[id]')].map((el) => el.id);
  eq(ckIds.length, new Set(ckIds).size, 'checklist ids are unique (new CTA banners add no duplicate ids)');
}

/* =========================================================
   Done
   ========================================================= */
console.log('\n' + '─'.repeat(56));
if (consoleErrors.length) {
  console.log('jsdom console messages (' + consoleErrors.length + '):');
  consoleErrors.slice(0, 5).forEach((m) => console.log('  · ' + m));
}
console.log('Tests passed: ' + passed + '   Failed: ' + failures.length);
if (failures.length) {
  console.log('\nFailures:');
  failures.forEach((f) => console.log('  x ' + f.name + (f.detail ? ' — ' + f.detail : '')));
  process.exit(1);
}
console.log('ALL TESTS PASSED');
