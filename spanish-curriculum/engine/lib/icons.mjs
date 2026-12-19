/* Emoji → professional line icons (Tabler, MIT) and flags (flag-icons, MIT).
   Content files may use emoji as shorthand; on the page they become monochrome
   line icons in the level colour. Emoji with no adult-appropriate icon are dropped. */
import fs from 'node:fs';
import path from 'node:path';
import { ENGINE } from './paths.mjs';

const TABLER = path.join(ENGINE, 'node_modules/@tabler/icons/icons/outline');
const FLAGS = path.join(ENGINE, 'node_modules/flag-icons/flags/4x3');

export const EMOJI_ICON = {
  // greetings, gestures, moods
  '👋': 'hand-stop', '✋': 'hand-stop', '🙏': 'pray', '🤝': 'heart-handshake', '👍': 'thumb-up', '👎': 'thumb-down', '👉': 'arrow-right',
  '🙂': 'mood-smile', '😊': 'mood-smile', '😀': 'mood-smile', '😄': 'mood-happy', '😂': 'mood-happy', '😐': 'mood-empty', '😟': 'mood-sad',
  '🥺': 'mood-sad', '😩': 'mood-sad', '😢': 'mood-cry', '😅': 'mood-nervous', '🤷': 'mood-confuzed', '😴': 'zzz', '😋': 'mood-tongue',
  '😠': 'mood-angry', '😡': 'mood-angry', '😮': 'mood-surprised', '😲': 'mood-surprised', '🤒': 'mood-sick', '🤢': 'mood-sick', '😎': 'sunglasses',
  '❓': 'question-mark', '❗': 'exclamation-mark', '✅': 'circle-check', '❌': 'circle-x', '✔️': 'check', '⚠️': 'alert-triangle', '🚫': 'ban',
  // people & family
  '👤': 'user', '👥': 'users', '👨': 'man', '👩': 'woman', '🧔': 'man', '👱': 'user', '👩‍🦰': 'woman', '👩‍🦱': 'woman', '👨‍🦲': 'man',
  '👦': 'mood-boy', '👧': 'mood-kid', '🧒': 'mood-kid', '👶': 'baby-carriage', '👴': 'old', '👵': 'old', '🧓': 'old',
  '🧑‍🤝‍🧑': 'users', '💑': 'heart', '👨‍👩‍👧': 'users-group', '👪': 'users-group', '🕵️': 'spy', '👨‍🍳': 'chef-hat', '🧑‍🍳': 'chef-hat',
  '👩‍⚕️': 'stethoscope', '👨‍⚕️': 'stethoscope', '👩‍🏫': 'school', '👨‍🏫': 'school', '👩‍💻': 'device-laptop', '👨‍💻': 'device-laptop',
  '👮': 'shield', '👷': 'helmet', '💇': 'scissors', '🧑‍🎨': 'palette', '👩‍🎨': 'palette', '🧑‍🌾': 'plant', '👩‍🔧': 'tool', '🧑‍✈️': 'plane',
  // body
  '👁️': 'eye', '👀': 'eye', '👂': 'ear', '👄': 'ear', '👃': 'face-id', '🦷': 'dental', '💪': 'barbell', '🦵': 'walk', '🦶': 'shoe', '🧠': 'brain',
  '❤️': 'heart', '🫀': 'heart', '💔': 'heart-broken', '🤕': 'bandage', '🩹': 'bandage',
  // animals (sober ones only)
  '🐶': 'dog', '🐕': 'dog', '🐱': 'cat', '🐈': 'cat', '🐾': 'paw', '🐟': 'fish', '🐠': 'fish', '🐎': 'horse', '🐴': 'horse',
  // house & objects
  '🏠': 'home', '🏡': 'building-cottage', '🏢': 'building', '🏙️': 'building-skyscraper', '🍳': 'tools-kitchen-2', '🛁': 'bath', '🚿': 'bath',
  '🛌': 'bed', '🛏️': 'bed', '📺': 'device-tv', '🛋️': 'sofa', '🍽️': 'tools-kitchen', '🪑': 'armchair', '🪟': 'window', '🚪': 'door',
  '🔑': 'key', '🔒': 'lock', '🔐': 'lock', '💡': 'bulb', '🧺': 'basket', '🧹': 'brush', '🪴': 'plant-2', '🖼️': 'photo', '📦': 'box',
  '🗑️': 'trash', '🧸': null, '📷': 'camera', '📸': 'camera', '🎁': 'gift', '🕯️': 'flame', '⏳': 'hourglass', '🪞': 'square',
  // town & places
  '🛒': 'shopping-cart', '💊': 'pill', '🏦': 'building-bank', '🏥': 'building-hospital', '🏫': 'school', '🎓': 'school', '🏛️': 'building-arch',
  '⛪': 'building-church', '🏪': 'building-store', '🏬': 'building-store', '🏨': 'building', '🏟️': 'building-stadium', '🏭': 'building-factory',
  '🏰': 'building-castle', '⛲': 'fountain', '🅿️': 'parking', '⛽': 'gas-station', '🌳': 'tree', '🌲': 'trees', '🏞️': 'mountain', '⛰️': 'mountain',
  '🏔️': 'mountain', '🏖️': 'beach', '🌊': 'ripple', '🏝️': 'beach', '🌋': 'mountain', '🗺️': 'map', '📍': 'map-pin', '🧭': 'compass', '🌎': 'world',
  '🌍': 'world', '🌏': 'world', '🏘️': 'building-community', '🎡': 'building-carousel', '🎪': 'tent', '⛺': 'tent', '📮': 'mailbox', '🏤': 'mail',
  // transport & travel
  '🚇': 'train', '🚆': 'train', '🚄': 'train', '🚉': 'train', '🚌': 'bus', '🚏': 'bus-stop', '🚗': 'car', '🚕': 'car', '🚲': 'bike', '🚴': 'bike',
  '🛵': 'scooter', '🏍️': 'motorbike', '✈️': 'plane', '🛫': 'plane-departure', '🛬': 'plane-arrival', '🚢': 'ship', '⛵': 'sailboat', '🚶': 'walk',
  '🏃': 'run', '🧳': 'luggage', '🎒': 'backpack', '🛂': 'id', '🪪': 'id', '🎫': 'ticket', '🎟️': 'ticket', '🚦': 'traffic-lights', '🛣️': 'road',
  '⬆️': 'arrow-up', '⬇️': 'arrow-down', '⬅️': 'arrow-left', '➡️': 'arrow-right', '↔️': 'arrows-horizontal', '↕️': 'arrows-vertical',
  '🔀': 'arrows-shuffle', '⏩': 'arrow-big-right', '⏪': 'arrow-big-left', '🤏': 'viewport-narrow', '🔭': 'telescope', '↩️': 'arrow-back-up',
  '🔄': 'refresh', '🔁': 'repeat', '▶️': 'player-play', '⏸️': 'player-pause', '⏹️': 'player-stop',
  // time
  '📅': 'calendar', '📆': 'calendar-event', '🗓️': 'calendar', '⏰': 'alarm', '⌚': 'clock', '🕐': 'clock-hour-1', '🕑': 'clock-hour-2',
  '🕒': 'clock-hour-3', '🕓': 'clock-hour-4', '🕔': 'clock-hour-5', '🕕': 'clock-hour-6', '🕖': 'clock-hour-7', '🕗': 'clock-hour-8',
  '🕘': 'clock-hour-9', '🕙': 'clock-hour-10', '🕚': 'clock-hour-11', '🕛': 'clock-hour-12', '🕜': 'clock-hour-1', '🕝': 'clock-hour-2',
  '🕞': 'clock-hour-3', '🕟': 'clock-hour-4', '🕠': 'clock-hour-5', '🕡': 'clock-hour-6', '🕢': 'clock-hour-7', '🕣': 'clock-hour-8',
  '🕤': 'clock-hour-9', '🕥': 'clock-hour-10', '🕦': 'clock-hour-11', '🕧': 'clock-hour-12',
  '🌅': 'sunrise', '🌄': 'sunrise', '🌇': 'sunset', '🌆': 'sunset', '🌙': 'moon', '🌃': 'moon-stars', '🌞': 'sun', '☀️': 'sun',
  // weather & nature
  '⛅': 'cloud', '☁️': 'cloud', '🌥️': 'cloud', '🌧️': 'cloud-rain', '⛈️': 'cloud-storm', '🌩️': 'bolt', '⚡': 'bolt', '❄️': 'snowflake',
  '🌨️': 'cloud-snow', '☃️': 'snowman', '🌬️': 'wind', '💨': 'wind', '🌫️': 'mist', '🌡️': 'temperature', '🔥': 'flame', '☂️': 'umbrella',
  '☔': 'umbrella', '🌈': 'rainbow', '🌸': 'flower', '🌷': 'flower', '🌻': 'flower', '🍂': 'leaf', '🍁': 'leaf', '🌿': 'leaf', '🌱': 'seedling',
  '💧': 'droplet', '🌪️': 'tornado', '♻️': 'recycle',
  // food & drink
  '☕': 'coffee', '🍵': 'cup', '🥛': 'milk', '🧃': 'bottle', '🍷': 'glass-full', '🍺': 'beer', '🍻': 'beer', '🥂': 'glass-champagne',
  '🍹': 'glass-cocktail', '🥤': 'cup', '💦': 'droplet', '🚰': 'droplet', '🧊': 'ice-cream-2',
  '🍗': 'meat', '🥩': 'meat', '🍖': 'meat', '🍔': 'burger', '🌭': 'sausage', '🍕': 'pizza', '🌮': 'bowl', '🌯': 'bowl', '🥪': 'bread',
  '🍞': 'bread', '🥖': 'baguette', '🥐': 'bread', '🧀': 'cheese', '🥚': 'egg', '🍫': 'candy', '🍬': 'candy', '🍪': 'cookie',
  '🎂': 'cake', '🍰': 'cake', '🧁': 'cake', '🍦': 'ice-cream', '🍨': 'ice-cream-2', '🍎': 'apple', '🍏': 'apple', '🍊': 'lemon', '🍋': 'lemon-2',
  '🍌': 'apple', '🍇': 'apple', '🍓': 'apple', '🍉': 'apple', '🍑': 'apple', '🍐': 'apple', '🍍': 'apple', '🥑': 'apple', '🍅': 'apple',
  '🥕': 'carrot', '🥔': 'carrot', '🌽': 'carrot', '🥬': 'salad', '🥗': 'salad', '🥦': 'salad', '🧅': 'carrot', '🧄': 'carrot', '🌶️': 'pepper',
  '🍲': 'soup', '🥘': 'soup', '🍜': 'bowl-chopsticks', '🍝': 'bowl', '🍚': 'bowl', '🥣': 'bowl-spoon', '🍤': 'fish', '🦐': 'fish',
  '🧂': 'salt', '🫒': 'bottle', '🍯': 'bottle', '🥫': 'box', '🍴': 'tools-kitchen-2', '🥄': 'tools-kitchen-2', '🔪': 'tools-kitchen-2',
  // shopping & money
  '💵': 'cash', '💶': 'currency-euro', '💰': 'moneybag', '💳': 'credit-card', '🪙': 'coin', '🧾': 'receipt', '🏷️': 'tag', '🛍️': 'shopping-bag',
  '👕': 'shirt', '👔': 'tie', '🎽': 'shirt-sport', '👗': 'hanger-2', '🧶': 'hanger', '💸': 'discount', '👖': 'hanger', '🧥': 'jacket', '👚': 'shirt', '🩳': 'hanger', '👙': 'hanger', '🧦': 'sock',
  '🧣': 'hanger', '🧤': 'hanger', '👟': 'shoe', '👞': 'shoe', '👠': 'shoe', '👢': 'shoe', '🥾': 'shoe', '👜': 'paper-bag', '👓': 'eyeglass',
  '🕶️': 'sunglasses', '🧢': 'hanger', '👒': 'hanger', '💍': 'diamond', '📏': 'ruler-measure', '🎀': 'gift',
  // work, study, media
  '💼': 'briefcase', '💻': 'device-laptop', '🖥️': 'device-desktop', '📱': 'device-mobile', '📞': 'phone', '☎️': 'phone', '📧': 'mail', '✉️': 'mail',
  '📨': 'mail', '📩': 'mail', '📰': 'news', '📓': 'notebook', '📔': 'notebook', '📒': 'notebook', '📚': 'books', '📖': 'book', '📕': 'book',
  '📝': 'notes', '✏️': 'pencil', '🖊️': 'pencil', '🖍️': 'pencil', '✍️': 'writing', '📄': 'file', '📃': 'file', '📋': 'clipboard', '📎': 'paperclip',
  '✂️': 'scissors', '📊': 'chart-bar', '📈': 'trending-up', '📉': 'trending-down', '🔍': 'search', '🔎': 'zoom', '🔢': 'numbers', '🔤': 'abc',
  '🅰️': 'letter-a', '🅱️': 'letter-b', '🆎': 'abc', '🔊': 'volume', '🔈': 'volume-2', '🔇': 'volume-off', '🎧': 'headphones', '🎤': 'microphone',
  '🎙️': 'microphone', '📣': 'speakerphone', '📢': 'speakerphone', '💬': 'message-circle', '🗨️': 'message', '🗣️': 'message-2', '📛': 'id-badge-2',
  '🪧': 'sign-right', '🔔': 'bell', '📌': 'pin', '🗂️': 'folders', '🖨️': 'printer', '💾': 'device-floppy', '🔗': 'link', '🌐': 'world-www',
  '📶': 'wifi', '🔋': 'battery', '🔌': 'plug', '⚙️': 'settings', '🔧': 'tool', '🔨': 'hammer', '🧰': 'tools', '🧪': 'flask', '🔬': 'microscope',
  '⚖️': 'scale', '🩺': 'stethoscope', '💉': 'vaccine', '🚑': 'ambulance', '🆘': 'sos', '🚨': 'alert-octagon', '🧯': 'fire-extinguisher',
  // leisure & sport
  '🎵': 'music', '🎶': 'music', '🎸': 'guitar-pick', '🎹': 'piano', '🎻': 'music', '🥁': 'music', '🎬': 'movie', '🎥': 'movie', '🍿': 'movie',
  '🎮': 'device-gamepad-2', '🎲': 'dice', '♟️': 'chess', '🎨': 'palette', '🖌️': 'brush', '🎭': 'masks-theater', '🎉': 'confetti',
  '🎊': 'confetti', '🥳': 'confetti', '🎈': 'balloon', '⚽': 'ball-football', '🏀': 'ball-basketball', '🎾': 'ball-tennis', '🏐': 'ball-volleyball',
  '🏈': 'ball-american-football', '⚾': 'ball-baseball', '🏊': 'swimming', '🧘': 'yoga', '💃': 'music', '🕺': 'music', '🥊': 'karate', '🥋': 'karate',
  '🏋️': 'barbell', '🚣': 'kayak', '⛷️': 'snowflake', '🏄': 'ripple', '🧗': 'mountain', '🎣': 'fish-hook', '🏕️': 'tent', '🧩': 'puzzle',
  '🃏': 'cards', '🎯': 'target', '🏆': 'trophy', '🥇': 'medal', '🏅': 'medal', '⭐': 'star', '🌟': 'star', '✨': 'sparkles', '🚀': 'rocket',
  '🚩': 'flag', '🏁': 'flag-3', '🌀': 'rotate', '🛎️': 'bell', '⌛': 'hourglass',
  '⏱️': 'stopwatch', '⛱️': 'beach', '🎄': 'christmas-tree', '🎆': 'sparkles', '🎇': 'sparkles', '🕌': 'building-mosque', '🗽': 'building-monument', '🗿': 'building-monument', '🏺': 'building-arch', '🌵': 'plant', '🌴': 'tree', '🍃': 'leaf', '🎒': 'backpack', '🗝️': 'key', '🛃': 'id', '🛄': 'luggage', '🛅': 'luggage', '🚧': 'barrier-block', '🚥': 'traffic-lights', '🚸': 'walk', '🛑': 'hand-stop', '🚖': 'car', '🚐': 'bus', '🚎': 'bus', '🚊': 'train', '🚝': 'train', '🚂': 'train', '🚁': 'helicopter', '🛳️': 'ship', '⛴️': 'ship', '🚤': 'ship', '🛶': 'kayak', '🚠': 'train', '🏩': 'building', '🛗': 'elevator', '🧭': 'compass',
  // A2+
  '🧽': 'spray', '🪣': 'bucket', '🚚': 'truck', '📜': 'certificate', '🤧': 'mood-sick', '🦟': 'bug', '👨‍💼': 'briefcase', '👩‍💼': 'briefcase',
  '💐': 'flower', '🍾': 'bottle', '🎃': 'pumpkin-scary', '💀': 'skull', '👑': 'crown', '🧸': 'horse-toy', '🫧': 'wash-machine', '🧷': 'ironing-1',
  '😨': 'mood-surprised', '🫣': 'mood-look-down', '🤓': 'mood-nerd', '😬': 'mood-nervous', '🤔': 'mood-puzzled', '🙄': 'mood-unamused',
  '🫁': 'lungs', '😷': 'virus', '🧴': 'bottle', '😵': 'mood-sad-dizzy', '🥵': 'temperature-plus',
  '🪜': 'ladder', '🙋': 'hand-finger', '🪛': 'tool', '🧲': 'magnet',
  '🏧': 'cash-banknote', '🚓': 'shield', '🚒': 'firetruck', '📬': 'mailbox', '🗼': 'building-broadcast-tower',
  '🩼': 'bandage', '🦴': 'bone', '🪪': 'id', '🧾': 'receipt', '📑': 'file-cv',
};
// childish / jokey emoji: dropped silently
const DROP = new Set(['😉', '😜', '🤪', '👯', '🦒', '🐭', '🐣', '🐂', '🐄', '🥰', '😍', '😘', '🤗', '🙈', '💩', '🦄', '🐷', '🐸', '🐵', '🐔', '🐤',
  '🐰', '🐻', '🐼', '🐨', '🦁', '🐯', '🐮', '🐑', '🐐', '🦊', '🐺', '🐗', '🦉', '🦋', '🐞', '🐝', '🐢', '🐍', '🐙', '🦀', '🐬', '🐳', '🦈', '🐧',
  '🎃', '👻', '🤖', '👽', '😈', '💯', '🤓', '😇', '🤡', '🥸', '😺', '😸', '🙃', '😏', '😆', '😁', '🤣', '😃', '🫠', '🤩', '😝', '😛', '🧸', '💕', '💖',
  '💗', '💓', '💞', '💘', '💝', '♥️', '😻']);

const cache = new Map();
export const missingIcons = new Set();
export function iconSvg(name, cls = 'ic') {
  if (!name) return '';
  if (!cache.has(name)) {
    const f = path.join(TABLER, name + '.svg');
    if (!fs.existsSync(f)) { missingIcons.add(name); cache.set(name, ''); }
    else {
      const src = fs.readFileSync(f, 'utf8');
      const inner = (src.match(/<svg[^>]*>([\s\S]*?)<\/svg>/) || [, ''])[1]
        .replace(/<path stroke="none" d="M0 0h24v24H0z" fill="none"\s*\/>/, '').replace(/\s*\n\s*/g, '').trim();
      cache.set(name, inner);
    }
  }
  const inner = cache.get(name);
  return inner ? `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${inner}</svg>` : '';
}

const flagCache = new Map();
export function flagSvg(cc) {
  cc = cc.toLowerCase();
  if (!flagCache.has(cc)) {
    const f = path.join(FLAGS, cc + '.svg');
    flagCache.set(cc, fs.existsSync(f) ? 'data:image/svg+xml;base64,' + fs.readFileSync(f).toString('base64') : '');
  }
  const d = flagCache.get(cc);
  return d ? `<img class="flag" src="${d}" alt="${cc.toUpperCase()}">` : '';
}

const SWATCH = { '🔴': '#D64545', '🟥': '#D64545', '🟠': '#E8873A', '🟧': '#E8873A', '🟡': '#E9C23B', '🟨': '#E9C23B', '🟢': '#3E9B5A', '🟩': '#3E9B5A',
  '🔵': '#3A6FC4', '🟦': '#3A6FC4', '🟣': '#7A4FB0', '🟪': '#7A4FB0', '🟤': '#7A5235', '🟫': '#7A5235', '⚫': '#1B2230', '⬛': '#1B2230',
  '⚪': '#FFFFFF', '⬜': '#FFFFFF', '🩷': '#E58FB0', '🩶': '#9AA2B1', '🩵': '#8EC9E8' };
/* emoji sequence → html ('' when dropped) */
export const unmappedEmoji = new Set();
export function emojiToHtml(seq) {
  const cps = [...seq];
  if (cps.length === 2 && cps.every(c => /\p{RI}/u.test(c))) {
    const cc = cps.map(c => String.fromCharCode(c.codePointAt(0) - 0x1F1E6 + 65)).join('');
    return flagSvg(cc);
  }
  const k = seq.replace(/[\u{1F3FB}-\u{1F3FF}]/gu, '');
  const sw = SWATCH[k] || SWATCH[k.replace(/\uFE0F/g, '')];
  if (sw) return `<span class="sw" style="--c:${sw}"></span>`;
  const name = EMOJI_ICON[k] ?? EMOJI_ICON[k.replace(/\uFE0F/g, '')] ?? EMOJI_ICON[k + '\uFE0F'];
  if (name) return iconSvg(name);
  if (!DROP.has(k) && !DROP.has(k.replace(/\uFE0F/g, ''))) unmappedEmoji.add(seq);
  return '';
}
