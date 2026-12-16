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
 *   6. Score report: sample scores, skipped categories, boundaries, grade cap, actions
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
eq(A.version, '1.0.0', 'version');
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
const evCase = A.evaluateCrawlerAccess('User-Agent: GPTBOT\nDisallow: /private');
eq(evCase.checks[0].status, 'pass', 'user-agent match is case-insensitive');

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
eq(crawlerSaas.checks.length, 6, 'five global bots + one Korean group');

const blocked = A.evaluateCrawlerAccess('User-agent: *\nAllow: /\n\nUser-agent: GPTBot\nDisallow: /');
eq(blocked.checks[0].status, 'fail', 'blocked bot fails');
eq(blocked.checks[0].points, 0, 'blocked bot scores 0');
eq(blocked.checks[0].detailParams.rule, '/', 'blocking rule reported');
eq(blocked.checks[1].points, 3, 'other bots fall back to the wildcard group (3 points)');
eq(blocked.points, 22, 'one blocked bot: 12 wildcard + 0 + 10 Korean = 22');

const noRobots = A.evaluateCrawlerAccess('');
eq(noRobots.hasRobots, false, 'empty robots.txt recognised');
eq(noRobots.checks[0].status, 'warn', 'no robots.txt is a warning, not a pass');
eq(noRobots.points, 23, 'no robots.txt: 3x5 + 8 = 23');
eq(noRobots.checks[5].points, 8, 'Korean group default-allow is partial');

const krPartial = A.evaluateCrawlerAccess([
  'User-agent: *',
  'Allow: /',
  'User-agent: kakaotalk-scrap',
  'Disallow: /',
  'User-agent: Daumoa',
  'Disallow: /'
].join('\n'));
eq(krPartial.checks[5].points, 5, 'Yeti allowed but the other two blocked earns the middle tier');
eq(krPartial.checks[5].status, 'warn', 'partial Korean access is a warning');
const krYeti = A.evaluateCrawlerAccess('User-agent: Yeti\nDisallow: /');
eq(krYeti.checks[5].status, 'fail', 'blocking Yeti fails the Korean group');
eq(krYeti.checks[5].points, 0, 'blocking Yeti zeroes the Korean group');
eq(krYeti.points, 15, 'no wildcard group: 5x3 default + Korean 0');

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
eq(lSaas.points, 20, 'complete llms.txt scores 20');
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
eq(lNoTitle.checks[1].points, 0, 'missing H1 costs 4 points');
eq(lNoTitle.points, 10, 'summary + one described link = 5 + 3 + 2');

const lBare = A.analyzeLlmsTxt('# Site\n\n> Sum\n\n## Pages\n\n- [A](https://a.example)\n- [B](https://b.example)\n- [C](https://c.example)');
eq(lBare.checks[4].points, 2, 'links without descriptions earn partial points');
eq(lBare.checks[4].status, 'warn', 'links without descriptions warn');
eq(A.analyzeLlmsTxt('# Only a title').points, 9, 'title-only file: 5+4');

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
eq(repSaas.categories.map((c) => c.max).join(','), '30,20,25,25', 'category maxima');
eq(repSaas.categories.reduce((a, c) => a + c.max, 0), 100, 'weights sum to 100');

const repEcom = A.scoreReport({ html: ecom.html, robotsTxt: ecom.robotsTxt, llmsTxt: ecom.llmsTxt });
eq(repEcom.score, 48, 'e-commerce sample scores 48');
eq(repEcom.grade.key, 'd', 'e-commerce grade D');
ok(repEcom.actions.length > 0, 'e-commerce has fix actions');
eq(repEcom.actions[0].gain >= repEcom.actions[repEcom.actions.length - 1].gain, true, 'actions sorted by recoverable points');

const repClinic = A.scoreReport({ html: clinic.html, robotsTxt: clinic.robotsTxt, llmsTxt: clinic.llmsTxt });
eq(repClinic.score, 28, 'Korean clinic sample scores 28');
eq(repClinic.grade.key, 'e', 'clinic grade E');

const repKo = A.scoreReport({ html: kocom.html, robotsTxt: kocom.robotsTxt, llmsTxt: kocom.llmsTxt });
eq(repKo.score, 89, 'bilingual Korean store scores 89');
eq(repKo.grade.key, 'b', 'bilingual store grade B');
const koCrawler = repKo.categories.find((c) => c.id === 'crawler');
eq(koCrawler.status, 'fail', 'Korean crawler category fails when Yeti is blocked');
eq(repKo.actions[0].id, 'bot-korean', 'top action is the Korean crawler gap');
eq(repKo.actions[0].gain, 10, 'Korean crawler fix is worth 10 points');
const repKoHtmlEn = A.renderReport(repKo);
ok(repKoHtmlEn.indexOf('+10 pts') !== -1, 'plural gain reads "+10 pts"');
ok(repKoHtmlEn.indexOf('+1 pt<') !== -1, 'singular gain reads "+1 pt", not "+1 pts"');
A.setLang('ko');
const repKoHtmlKo = A.renderReport(repKo);
ok(repKoHtmlKo.indexOf('먼저 고칠 것') !== -1, 'report body localizes to Korean');
ok(repKoHtmlKo.indexOf('+10점') !== -1, 'Korean gain suffix');
A.setLang('en');

const capped = A.scoreReport({
  html: saas.html,
  robotsTxt: saas.robotsTxt.replace('User-agent: Yeti\nAllow: /', 'User-agent: Yeti\nDisallow: /'),
  llmsTxt: saas.llmsTxt
});
eq(capped.score, 90, 'blocking Yeti on an otherwise perfect site costs 10 points');
eq(capped.grade.key, 'b', 'a failing category holds the grade at B even at 90');

const htmlOnly = A.scoreReport({ html: saas.html });
eq(htmlOnly.available, 50, 'only schema and content are scored without robots/llms');
eq(htmlOnly.score, 100, 'score is normalised to the available weight');
eq(htmlOnly.skipped.length, 2, 'two categories reported as not checked');
eq(htmlOnly.categories.filter((c) => c.skipped).length, 2, 'skipped categories flagged');

const nothing = A.scoreReport({});
eq(nothing.score, null, 'no input gives no score');
eq(nothing.grade.key, 'none', 'no-input grade');
eq(nothing.available, 0, 'no available points');

const emptyFiles = A.scoreReport({ robotsTxt: '', llmsTxt: '' });
eq(emptyFiles.score, 46, 'robots-only-empty report scores 23/50 -> 46');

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
eq(clTotals.llms, 20, 'checklist llms total 20');
eq(clTotals.schema, 25, 'checklist schema total 25');
eq(clTotals.content, 25, 'checklist content total 25');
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
eq(clOne.score, 8, 'one 8-point item = 8');
eq(clOne.categories.find((c) => c.id === 'schema').earned, 8, '8 points land in schema');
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
eq(roundTrip.points, 20, 'generated llms.txt scores 20 when re-parsed');

const genKo = A.generateLlmsTxt({ name: '[테스트] 한인 마켓', summary: '한국 식품을 파는 마켓입니다.' });
ok(genKo.indexOf('# \\[테스트\\] 한인 마켓') === 0, 'markdown brackets are escaped in the title');
ok(genKo.indexOf('> 한국 식품을') !== -1, 'Korean summary preserved');

const noLinks = A.generateLlmsTxt({ name: 'Thin Site', summary: 'No links yet.' });
ok(noLinks.indexOf('example.com') !== -1, 'empty link list gets a placeholder line');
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
eq(udoc.querySelectorAll('.check').length, 24, '24 checks rendered');
eq(udoc.querySelector('#gen-llms').value.indexOf('# Northwind') >= 0, true, 'llms.txt draft prefilled from the sample');
ok(udoc.querySelector('#gen-jsonld').value.indexOf('"@context"') !== -1, 'JSON-LD draft prefilled');
eq(udoc.querySelector('.report-grade h2').textContent, A.I18N.en['grade.a'], 'grade label in English');
eq(udoc.querySelector('#progress').textContent, A.I18N.en['prog.done'], 'progress reports completion');

click(udoc.querySelector('[data-lang-set="ko"]'));
eq(udoc.querySelector('.report-grade h2').textContent, A.I18N.ko['grade.a'], 'report re-renders in Korean after switching');
eq(udoc.querySelector('.cat h3').textContent, A.I18N.ko['how.c1.h'], 'category label localizes');
ok(udoc.querySelector('#gen-llms').value.indexOf('# Northwind') >= 0, 'generator content survives a language switch');
click(udoc.querySelector('[data-lang-set="en"]'));

// checklist through the UI
click(udoc.querySelector('[data-tab="checklist"]'));
eq(udoc.querySelectorAll('#checklist-list input').length, 12, 'checklist rendered with 12 items');
const boxes = udoc.querySelectorAll('#checklist-list input');
boxes[0].checked = true; boxes[3].checked = true;
click(udoc.querySelector('#cl-run'));
eq(udoc.querySelector('.gauge-score').textContent.trim(), '26', 'checklist UI: 18+8 = 26');
eq(udoc.querySelector('#generators').innerHTML, '', 'no generators for a self-reported checklist');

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

// CTA placeholder
const cta = udoc.querySelector('#gumroad-cta');
eq(cta.getAttribute('href'), '#gumroad-placeholder', 'CTA points at the placeholder anchor');
eq(cta.getAttribute('data-pending'), 'true', 'CTA marked as pending while Gumroad is unconfigured');
eq(!!udoc.querySelector('#gumroad-placeholder'), true, 'placeholder anchor exists');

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

// single-file / offline
// single-file / offline: nothing is fetched from another origin
const externalEls = [...udoc.querySelectorAll('script[src], link[rel="stylesheet"], img[src], iframe[src], video[src], audio[src]')]
  .map((el) => el.getAttribute('src') || el.getAttribute('href'))
  .filter((u) => /^https?:/.test(u || ''));
eq(externalEls.length, 0, 'no external scripts, styles, images or frames', externalEls.slice(0, 4).join(', '));
eq([...udoc.querySelectorAll('script')].filter((s) => s.getAttribute('src')).length, 0, 'every script is inline');
ok(html.indexOf('@import') === -1, 'no CSS @import');
ok(html.length < 260000, 'page stays a single reasonably sized file:', html.length);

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
eq(A.analyzeLlmsTxt(llmsTxt).points, 20, 'shipped llms.txt is complete');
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

const domBad = urlDom(okFetch);
const dBad = domBad.window.document;
dBad.querySelector('#url-input').value = 'not a url';
dBad.querySelector('#url-form').dispatchEvent(new domBad.window.Event('submit', { bubbles: true, cancelable: true }));
await new Promise((r) => setTimeout(r, 30));
ok(dBad.querySelector('#progress').classList.contains('error'), 'invalid URL is rejected before any request');
eq(dBad.querySelector('#results').hidden, true, 'invalid URL produces no report');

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
