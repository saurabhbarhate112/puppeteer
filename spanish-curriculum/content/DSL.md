# ¡Practica! content format (DSL)

Each module is `content/<LEVEL>/Mxx.mjs`, exporting:

```js
export default {
  title, en, cando: [...],              // module can-do list (used in Repaso)
  vocab: [[es, en, emoji, pron?], ...],  // pron shown only at A1; emoji = picture key (see Icons below)
  sheets: [ { kind, title, te, goal, time, blocks: [...], exit: { items: [...], cando } }, ... ]
}
```

Sheet kinds: `palabras descubre practica dialogo mundo habla escribe hablaescribe cultura juego repaso`
(+ tests: `entry check examA examB` in `tests.mjs`). Sheet options: `recall:false`, `scoring:true` (Repaso),
`redo:'sheets 1 and 3'`, `bands:[[label, advice]×3]` (tests), `maxpages`, `notes:false`, `pool:[...]` (extra spaced-recall items).

The engine automatically adds: header and progress dots, **Recuerda** (spaced recall pulled from the sheets 1, 2, 3, 7, 15 and 30 back,
using each earlier sheet's `exit.items` + `pool` + vocab), **¿Lo logré?** (first 3 `exit.items`), page layout, grow-to-fill writing lines,
"Mis notas", answer keys, the interactive web version and PDFs.

## Inline markup
`**bold**` `*italic*` `==target==` (hidden; highlighted in key) `^^ending^^` `((English gloss))` `{el}`/`{la}` (coloured article) `\n` line break.
Blanks: `[answer]` or `[ans|alt]`, with an optional hint: `[soy](ser)`. Choice: `{right*|wrong|wrong}`.

## Common block fields
`t` (type), `title`, `te` (English subtitle), `i`/`ie` (instruction es/en), `ex:0` (first item = worked example),
`cols:2|3|4`, `step: 'dis'|'pra'|'use'|'rec'|'chk'`, `icon`, `solo` (tip for self-study), `brk:true` (start new page),
`after` (text after block), `tint:true`, `end:true` (push to page bottom).

## Block types
| t | fields |
|---|---|
| vocab | `w:'all'|[words]|'0-9'`, cols — picture dictionary |
| label | `w`, `bank`, `bare` — write the word under each picture |
| match | `pairs:[[l,r]]` |
| gap | `items:['Yo [soy] Sam.']`, `bank:true|[extra distractors]` |
| choose | `items:['Yo {soy*|estoy} Sam.']` |
| scramble | `items:['sentence']` |
| tr | `items:[[prompt, answer]]` (transform/translate) |
| err | `items:[[wrong, right]]` |
| conj | `verbs:[{v, en, f:[6 forms], show:[0]}]`, `pron` |
| tf | `items:[[statement, true|false, correction?]]` |
| qa | `items:[[question, model answer]]`, `open` |
| sort | `cols:[...]`, `items:[[word, colIndex]]` |
| odd | `items:[[w1,w2,w3,w4, indexOfOdd]]` |
| order | `lines:[[who, text]]` (written in the correct order; the engine shuffles them) |
| read | `text` (paragraphs split by blank line), `style: story|note|email|post|diary|article|cols`, `heading`, `from/to/subject`, `who/handle/place` |
| dialog / chat | `lines:[[who, text]]`, `scene`, `right:[who]`, `group` |
| rule | `cols`, `rows` (cells may contain blanks), `note` |
| tip | `kind: ojo|tip|cultura|esp|pron|arg`, `title`, `text` |
| phrases | `items:[[es, en]]`, `cols:1` |
| fsw | `items:[[prompt, example question]]` |
| role | `a:{who,title,text,tasks}`, `b:{...}` |
| talk | `prompt`, `points`, `secs` |
| write | `prompt`, `model`, `modelTitle`, `frame:[starters]`, `lines`, `check:[...]`, `sample` |
| mind | `center`, `branches` |
| cross | `items:[[word, clue]]` or `w` (vocab) |
| ws | `items:[words]` or `w`, `size`, `side` |
| cipher | `text`, `then`, `thenA`, `hide:[letters]` |
| escape | `story`, `locks:[{title, items:[[q, [opts], correctIndex]]}]`, `final` |
| board | `squares:[...]` ('!' prefix = special square), `rules` |
| shadow | `items:[[es, en]]` |
| sounds / alpha | pronunciation cards / letter & number tiles |
| menu / ticket / ad / form / sched / sign | realia (`name` = inner title) |
| map | street map: `cols`, `h` (block height mm), `blocks:[[cell…]…]` (cell = `[[emoji, name]…]` or `'park:Name'`), `streetsH`, `streetsV`, `you:[streetRow, streetCol]` |
| listen | `items:[{s: script, q: 'question with [gap] or {a*|b}'}]` — speaker button in web; scripts print in the key |
| rubric | `rows:[[criterion, descriptor]]`, `max` (default 2) — scored self/partner/teacher assessment |
| vocabtest | auto: `n` current-module words + `prev` earlier words |
| cando / beyond / score | auto (Repaso) |
| row | `items:[block, block]`, `w:[flex, flex]` — side-by-side |

## Icons (adult design)
Emoji in content are **shorthand only**. On the page they become monochrome line icons
(Tabler) in the level colour, via the map in `engine/lib/icons.mjs`; flag pairs (🇲🇽) become
flag images. Emoji are **removed** from running prose (read, dialog, chat, order, tips, facts).
Childish emoji (animals as jokes, winks, hearts…) are dropped. The build prints any emoji
with no mapping — add it to `EMOJI_ICON` or choose another emoji. Characters are shown as
monogram initials (`engine/lib/cast.mjs`). Keep tone adult: no baby talk, no jokey asides.
