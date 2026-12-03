import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const out = path.join(root, '_site');
const repo = 'https://github.com/cyenite/OpenTerm5';

const escapeHtml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// README links point at files in the repository; on the site the guides live under docs/#/.
function hrefOf(target) {
  if (/^(https?:|#|mailto:)/.test(target)) return target;
  const guide = target.match(/^docs\/(.+)\.md(#.*)?$/);
  if (guide) return `docs/#/${guide[1]}${guide[2] ? `?id=${guide[2].slice(1)}` : ''}`;
  return `${repo}/blob/main/${target}`;
}

function inline(text) {
  const kept = [];
  const keep = (html) => `\u0000${kept.push(html) - 1}\u0000`;
  const marked = text
    .replace(/<\/?kbd>/g, keep)
    .replace(/`([^`]+)`/g, (_, code) => keep(`<code>${escapeHtml(code)}</code>`))
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, target) => keep(`<a href="${hrefOf(target)}">${escapeHtml(label)}</a>`));
  return escapeHtml(marked)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\u0000(\d+)\u0000/g, (_, index) => kept[Number(index)]);
}

// The feature list is written once, in the README, as <details> groups of bullets.
function featureGroups(readme) {
  const section = readme.split(/^## Everything in the box$/m)[1]?.split(/^---$/m)[0] ?? '';
  return [...section.matchAll(/<summary><strong>(.+?)<\/strong><\/summary>([\s\S]*?)<\/details>/g)].map(([, title, body]) => ({
    title,
    items: body.trim().split(/\n(?=- )/).map((item) => item.replace(/^- /, '').replace(/\s*\n\s*/g, ' ')),
  }));
}

function featuresHtml(groups) {
  return groups.map((group) => `<section class="group"><h2>${escapeHtml(group.title)}</h2><ul>${group.items.map((item) => `<li>${inline(item)}</li>`).join('')}</ul></section>`).join('\n');
}

rmSync(out, { recursive: true, force: true });
mkdirSync(path.join(out, 'assets'), { recursive: true });
cpSync(path.join(root, 'docs'), path.join(out, 'docs'), { recursive: true });
cpSync(path.join(here, 'static'), out, { recursive: true });
cpSync(path.join(root, 'docs', 'images', 'brand'), path.join(out, 'assets'), { recursive: true });
cpSync(path.join(root, 'build', 'icons', '256x256.png'), path.join(out, 'assets', 'icon.png'));
cpSync(path.join(root, 'build', 'icons', '32x32.png'), path.join(out, 'favicon.png'));

const groups = featureGroups(readFileSync(path.join(root, 'README.md'), 'utf8'));
if (!groups.length) throw new Error('README.md has no "Everything in the box" feature groups to publish.');
const template = readFileSync(path.join(here, 'features.template.html'), 'utf8');
writeFileSync(path.join(out, 'features.html'), template.replace('<!-- features -->', featuresHtml(groups)));
writeFileSync(path.join(out, '.nojekyll'), '');
console.log(`Built _site with ${groups.length} feature groups and ${groups.reduce((sum, group) => sum + group.items.length, 0)} features.`);
