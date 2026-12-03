const BLUE = '#0A84FF';
const RED = '#FF453A';
const GRID = 'rgba(255,255,255,0.045)';
const INK = 'rgba(235,235,245,0.5)';
const PAPER = '#F5F5F7';
const AMBER = '#FF9F0A';

const AXIS = 78;
const BARS = 150;
const BASE = 1.0812;
const ENTRY = 1.08377;
const LOTS = 1.2;
const PIP = 0.0001;

// A fixed seed, so the chart looks the same on every visit until it starts ticking.
function seeded(seed) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function history() {
  const random = seeded(51);
  const bars = [];
  let price = BASE;
  for (let index = 0; index < BARS; index += 1) {
    const drift = Math.sin(index / 19) * 0.00022 + (index > 95 ? 0.00012 : -0.00003);
    const close = price + drift + (random() - 0.5) * 0.0011;
    const high = Math.max(price, close) + random() * 0.00042;
    const low = Math.min(price, close) - random() * 0.00042;
    bars.push({ open: price, high, low, close });
    price = close;
  }
  return bars;
}

function drawChart(canvas, bars, labelEdge) {
  const ratio = window.devicePixelRatio || 1;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (canvas.width !== Math.round(width * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  const context = canvas.getContext('2d');
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);

  const plot = width - AXIS;
  const step = Math.max(7, plot / 118);
  const shown = bars.slice(-Math.ceil(plot / step) - 1);
  const high = Math.max(ENTRY + 0.0048, ...shown.map((bar) => bar.high)) + 0.0008;
  const low = Math.min(ENTRY - 0.0024, ...shown.map((bar) => bar.low)) - 0.0012;
  const y = (price) => 70 + (high - price) / (high - low) * (height - 150);
  const x = (index) => plot - (shown.length - index) * step + step / 2;

  context.lineWidth = 1;
  context.strokeStyle = GRID;
  context.font = '500 11.5px "IBM Plex Sans", system-ui, sans-serif';
  context.fillStyle = INK;
  context.textBaseline = 'middle';
  for (let price = Math.ceil(low / 0.001) * 0.001; price < high; price += 0.001) {
    const at = Math.round(y(price)) + 0.5;
    context.beginPath();
    context.moveTo(0, at);
    context.lineTo(plot, at);
    context.stroke();
    context.fillText(price.toFixed(5), plot + 12, at);
  }

  const body = Math.max(3, step * 0.62);
  shown.forEach((bar, index) => {
    const isUp = bar.close >= bar.open;
    const centre = Math.round(x(index)) + 0.5;
    context.strokeStyle = context.fillStyle = isUp ? BLUE : RED;
    context.beginPath();
    context.moveTo(centre, y(bar.high));
    context.lineTo(centre, y(bar.low));
    context.stroke();
    const top = y(Math.max(bar.open, bar.close));
    context.fillRect(centre - body / 2, top, body, Math.max(1.5, y(Math.min(bar.open, bar.close)) - top));
  });

  let mean = shown[0].close;
  context.strokeStyle = AMBER;
  context.lineWidth = 1.5;
  context.beginPath();
  shown.forEach((bar, index) => {
    mean += (bar.close - mean) * (2 / 22);
    if (index === 0) context.moveTo(x(index), y(mean));
    else context.lineTo(x(index), y(mean));
  });
  context.stroke();

  const last = shown[shown.length - 1].close;
  const tag = (price, label, colour, isDashed) => {
    const at = Math.round(y(price)) + 0.5;
    context.strokeStyle = colour;
    context.lineWidth = 1;
    context.setLineDash(isDashed ? [5, 5] : []);
    context.beginPath();
    context.moveTo(plot * 0.46, at);
    context.lineTo(plot, at);
    context.stroke();
    context.setLineDash([]);
    context.fillStyle = colour;
    context.beginPath();
    context.roundRect(plot + 4, at - 11, AXIS - 10, 22, 7);
    context.fill();
    context.fillStyle = '#fff';
    context.font = '600 11.5px "IBM Plex Sans", system-ui, sans-serif';
    context.fillText(price.toFixed(5), plot + 11, at + 0.5);
    if (!label || width < 720) return;
    const wide = context.measureText(label).width + 20;
    context.fillStyle = 'rgba(26,26,30,0.92)';
    context.beginPath();
    const edge = Math.min(labelEdge, plot - 10);
    context.roundRect(edge - wide, at - 12, wide, 24, 12);
    context.fill();
    context.fillStyle = PAPER;
    context.fillText(label, edge - wide + 10, at + 0.5);
  };
  const profit = (last - ENTRY) / PIP * 10 * LOTS;
  tag(ENTRY + 0.0048, 'Target', 'rgba(10,132,255,0.75)', true);
  tag(ENTRY - 0.0024, 'Stop', 'rgba(255,69,58,0.8)', true);
  tag(ENTRY, `Buy 1.20   ${profit >= 0 ? '+' : '−'}${Math.abs(profit).toFixed(2)}`, 'rgba(120,120,128,0.9)', true);
  tag(last, '', last >= shown[shown.length - 1].open ? BLUE : RED, false);
  return { last, profit };
}

function money(value) {
  return value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function startHero() {
  const canvas = document.querySelector('.hero canvas');
  if (!canvas) return;
  const random = seeded(7);
  const bars = history();
  const equity = document.querySelector('[data-equity]');
  const open = document.querySelector('[data-open]');
  const position = document.querySelector('[data-position]');
  const knob = document.querySelector('[data-knob]');
  const panel = document.querySelector('.panel');
  let ticks = 0;

  const paint = () => {
    const isPanelShown = panel && panel.offsetParent !== null;
    const { profit } = drawChart(canvas, bars, isPanelShown ? panel.offsetLeft - 14 : Infinity);
    const others = 593.53;
    if (equity) equity.textContent = money(25000 + others + profit);
    if (open) {
      open.textContent = `${profit + others >= 0 ? '+' : '−'}${money(Math.abs(profit + others))} open`;
      open.className = `pl ${profit + others >= 0 ? 'up' : 'down'}`;
    }
    if (position) {
      position.textContent = `${profit >= 0 ? '+' : '−'}${money(Math.abs(profit))}`;
      position.className = profit >= 0 ? 'up' : 'down';
    }
    if (knob) knob.style.left = `${Math.min(96, Math.max(4, 33 + profit / 5.76 * 0.67))}%`;
  };

  paint();
  document.fonts?.ready.then(paint);
  window.addEventListener('resize', paint);
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  setInterval(() => {
    const bar = bars[bars.length - 1];
    const pull = (ENTRY + 0.0016 - bar.close) * 0.04;
    bar.close += pull + (random() - 0.5) * 0.00026;
    bar.high = Math.max(bar.high, bar.close);
    bar.low = Math.min(bar.low, bar.close);
    ticks += 1;
    if (ticks % 14 === 0) {
      bars.push({ open: bar.close, high: bar.close, low: bar.close, close: bar.close });
      bars.shift();
    }
    paint();
  }, 850);
}

function startTicket() {
  const ticket = document.querySelector('[data-ticket]');
  if (!ticket) return;
  const balance = 25000;
  const state = { risk: 1, stop: 20 };
  const limits = { risk: [0.25, 3, 0.25], stop: [5, 80, 5] };
  const show = (name, text) => { ticket.querySelector(`[data-show="${name}"]`).textContent = text; };

  const paint = () => {
    const lots = Math.floor(balance * state.risk / 100 / (state.stop * 10) * 100) / 100;
    const risk = lots * state.stop * 10;
    show('risk', `${state.risk.toFixed(2)}%`);
    show('stop', `${state.stop} pips`);
    show('stopAt', `At ${(1.08528 - state.stop * PIP).toFixed(5)}`);
    show('lots', lots.toFixed(2));
    show('money', `−${money(risk)}`);
    show('reward', `+${money(risk * 1.5)}`);
    show('t1', (1.08528 + state.stop * PIP).toFixed(5));
    show('t2', (1.08528 + state.stop * 2 * PIP).toFixed(5));
    show('t1lots', `50% of ${lots.toFixed(2)}`);
    show('t2lots', `50% of ${lots.toFixed(2)}`);
    show('t1gain', `+${money(risk * 0.5)}`);
    show('t2gain', `+${money(risk)}`);
    show('send', `Buy ${lots.toFixed(2)} lots at market`);
  };

  ticket.addEventListener('click', (event) => {
    const button = event.target.closest('[data-nudge]');
    if (!button) return;
    const [name, direction] = button.dataset.nudge.split(':');
    const [least, most, step] = limits[name];
    state[name] = Math.min(most, Math.max(least, Math.round((state[name] + Number(direction) * step) * 100) / 100));
    paint();
  });
  paint();
}

startHero();
startTicket();
