import { readFileSync, writeFileSync } from 'node:fs';

const plain = ['spacing', 'radius', 'size', 'blur', 'zIndex', 'opacity'];
const themed = ['color', 'shadow'];
const tokens = JSON.parse(readFileSync(new URL('tokens.json', import.meta.url), 'utf8'));
const themes = tokens.color.themes.map((theme) => theme.id);

const valueOf = (token, theme) => (typeof token.value === 'string' ? token.value : (token.value[theme] ?? token.value[themes[0]]));
const block = (selector, lines) => `${selector} {\n${lines.map((line) => `  ${line}`).join('\n')}\n}\n`;
const themeBlock = (theme, index) =>
  block(
    index ? `[data-theme="${theme}"]` : `:root,\n[data-theme="${theme}"]`,
    themed.flatMap((family) => tokens[family].tokens.map((token) => `--${token.name}: ${valueOf(token, theme)};`)),
  );
const rootBlock = block(':root', [
  ...plain.flatMap((family) => tokens[family].tokens.map((token) => `--${token.name}: ${token.value};`)),
  ...Object.entries(tokens.type.families).map(([name, stack]) => `--font-${name}: ${stack};`),
]);

writeFileSync(
  new URL('tokens.css', import.meta.url),
  `/* Generated from tokens.json by build-tokens.mjs. Do not edit by hand. */\n${themes.map(themeBlock).join('')}${rootBlock}`,
);
