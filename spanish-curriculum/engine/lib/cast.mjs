// Recurring cast — shown as monogram initials (no cartoons)
import { esc, hash } from './util.mjs';
import { iconSvg } from './icons.mjs';

export const CAST = {
  sam:    { name: 'Sam',    full: 'Sam Carter',       ini: 'SC', from: 'Chicago 🇺🇸',            col: '#3E5C8A' },
  sofia:  { name: 'Sofía',  full: 'Sofía Ramírez',    ini: 'SR', from: 'Ciudad de México 🇲🇽',    col: '#A2493A' },
  diego:  { name: 'Diego',  full: 'Diego Martín',     ini: 'DM', from: 'Madrid 🇪🇸',              col: '#3D7A5C' },
  vale:   { name: 'Vale',   full: 'Valentina Gómez',  ini: 'VG', from: 'Buenos Aires 🇦🇷',        col: '#6A4C93' },
  mateo:  { name: 'Mateo',  full: 'Mateo Rojas',      ini: 'MR', from: 'Bogotá 🇨🇴',              col: '#9A6B1F' },
  carmen: { name: 'Abuela Carmen', full: 'Carmen López', ini: 'CL', from: 'Puebla 🇲🇽',          col: '#8A3F62' },
  lupe:   { name: 'Lupe',   full: 'Lupe (dog)',       ini: '', from: '',                         col: '#8A6A4A', icon: 'paw' },
};

const GEN = ['#4A5B78', '#7A5A3A', '#4F6F5F', '#6B4F7A', '#7A4A4A', '#3F6F7A'];
const key = who => String(who).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
export function avatar(who, size = 26) {
  const c = CAST[key(who)];
  const col = c ? c.col : GEN[hash(String(who)) % GEN.length];
  let ini = c ? c.ini : String(who).trim().split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
  const inner = c?.icon ? iconSvg(c.icon, 'ic av-ic') : `<span>${esc(ini)}</span>`;
  return `<span class="av" style="--avc:${col};--avs:${size}px" title="${esc(c ? c.full : who)}">${inner}</span>`;
}
export const castName = who => CAST[key(who)]?.name ?? who;
export const isCast = who => !!CAST[key(who)];
