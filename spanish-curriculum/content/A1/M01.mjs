// A1 · Módulo 1 · ¡Hola! — sounds, greetings, names, ser (soy/eres/es), tú vs usted, 0–20
export default {
  title: '¡Hola!', en: 'Hello!',
  cando: ['say hello, goodbye, please and thank you', 'say my name and ask other people\'s names', 'pronounce Spanish vowels and key sounds', 'spell my name and give numbers 0–20', 'choose between tú and usted'],
  vocab: [
    ['hola', 'hello / hi', '👋', 'OH-lah'],
    ['adiós', 'goodbye', '🚶', 'ah-DYOHS'],
    ['buenos días', 'good morning', '🌅', 'BWEH-nohs DEE-ahs'],
    ['buenas tardes', 'good afternoon', '🌇', 'BWEH-nahs TAR-dehs'],
    ['buenas noches', 'good evening / night', '🌙', 'BWEH-nahs NOH-chehs'],
    ['hasta luego', 'see you later', '⏳', 'AHS-tah LWEH-goh'],
    ['hasta mañana', 'see you tomorrow', '📅', 'AHS-tah mah-NYAH-nah'],
    ['¿qué tal?', 'how\'s it going?', '🙂', 'keh TAHL'],
    ['bien', 'well / fine', '👍', 'BYEN'],
    ['muy bien', 'very well', '😄', 'mwee BYEN'],
    ['mal', 'bad / not well', '👎', 'MAHL'],
    ['más o menos', 'so-so', '🤷', 'MAHS oh MEH-nohs'],
    ['gracias', 'thank you', '🙏', 'GRAH-syahs'],
    ['de nada', 'you\'re welcome', '😊', 'deh NAH-dah'],
    ['por favor', 'please', '🥺', 'por fah-VOR'],
    ['perdón', 'sorry / excuse me', '😅', 'per-DOHN'],
    ['mucho gusto', 'nice to meet you', '🤝', 'MOO-choh GOOS-toh'],
    ['¿cómo te llamas?', 'what\'s your name?', '❓', 'KOH-moh teh YAH-mahs'],
    ['me llamo…', 'my name is…', '📛', 'meh YAH-moh'],
    ['sí / no', 'yes / no', '✅', 'SEE / NOH'],
  ],
  sheets: [
    /* ---------------- W1 PALABRAS ---------------- */
    {
      kind: 'palabras', title: '¡Hola, Sam!', te: 'Greetings & goodbyes', time: 20,
      goal: 'I can say hello, goodbye, please and thank you.',
      recall: false,
      blocks: [
        { t: 'read', step: 'dis', title: 'Conoce a Sam', te: 'Meet Sam', icon: '👋', style: 'note',
          text: '**Hi! I\'m Sam** 🇺🇸. I just moved from Chicago to **Mexico City** 🇲🇽 to learn Spanish, and you\'re coming with me! You\'ll meet my new friends Sofía, Diego, Vale and Mateo… and Lupe, Sofía\'s dog 🐶. Before we start: how many of these do you already know? *taco, fiesta, amigo, plaza, chocolate, hola*… See? You already speak a little Spanish! 😉' },
        { t: 'vocab', w: 'all', cols: 5 },
        { t: 'tip', kind: 'pron', title: 'How to read [OH-lah]', text: 'The guides in [brackets] are written for English speakers: **CAPITALS** = stressed syllable. So *gracias* [GRAH-syahs] → say **GRAH** louder. In the digital version, press the speaker icon to hear every word.' },
        { t: 'talk', title: 'Tu reto de hoy', te: 'Today\'s challenge', secs: 30, prompt: 'Say these aloud **right now**, as if you were meeting Sam:', points: ['A greeting for the time of day (*buenos días / buenas tardes / buenas noches*)', '*¿Qué tal?* and an answer: *bien / muy bien / más o menos*', '*Gracias* and *¡Hasta luego!*'] },
        { t: 'label', w: ['hola', 'gracias', 'buenas noches', 'mucho gusto', 'perdón', 'buenos días', 'adiós', 'por favor'], ex: 0, cols: 4, brk: true, te: 'Turn the page: no peeking! Write the Spanish', },
        { t: 'match', ex: 0, pairs: [['hasta luego', 'see you later'], ['de nada', 'you\'re welcome'], ['¿qué tal?', 'how\'s it going?'], ['más o menos', 'so-so'], ['hasta mañana', 'see you tomorrow'], ['buenas tardes', 'good afternoon']] },
        { t: 'sort', title: '¿Hola o adiós?', te: 'Is it a greeting or a goodbye?', cols: ['👋 Saludos ((hello))', '🚶 Despedidas ((goodbye))'],
          items: [['hola', 0], ['buenos días', 0], ['¿qué tal?', 0], ['buenas tardes', 0], ['adiós', 1], ['hasta luego', 1], ['hasta mañana', 1], ['chau', 1]] },
      ],
      exit: { items: ['🙏 thank you → [gracias]', '🌙 good night → [buenas noches]', '🤝 nice to meet you → [mucho gusto]', '🥺 please → [por favor]', '😊 you\'re welcome → [de nada]'], cando: 'say hello, goodbye, please and thank you.' },
    },
    /* ---------------- W2 DESCUBRE: sounds ---------------- */
    {
      kind: 'descubre', title: 'Suena así', te: 'The sounds of Spanish', time: 20,
      goal: 'I can read any Spanish word aloud: vowels, ñ, j, ll, rr and silent h.',
      blocks: [
        { t: 'tip', kind: 'tip', title: 'Great news', text: 'Spanish is **phonetic**: every letter almost always sounds the same. Learn these sounds once and you can read **any** word aloud, even words you don\'t know!' },
        { t: 'sounds', items: [
          ['a', 'like *a* in "f**a**ther"', 'casa', '🏠'], ['e', 'like *e* in "b**e**d"', 'leche', '🥛'], ['i', 'like *ee* in "s**ee**"', 'sí', '✅'], ['o', 'short *o*, like "**o**r" (no "ow")', 'ojo', '👁️'],
          ['u', 'like *oo* in "f**oo**d"', 'luna', '🌙'], ['h', 'always **silent**!', 'hola', '👋'], ['j', 'strong *h*, like "**h**ot"', 'jugo', '🧃'], ['ñ', 'like *ny* in "ca**ny**on"', 'niño', '👦'],
          ['ll / y', 'like *y* in "**y**es"', 'pollo', '🍗'], ['rr', 'rolled *r* (trill)', 'perro', '🐕'], ['r', 'quick tap, like *tt* in "be**tt**er" (US)', 'toro', '🐂'], ['z / ce / ci', 'like *s* (Spain: *th*)', 'zapato', '👟'],
          ['v', 'same as **b**', 'vaca', '🐄'], ['qu', 'like *k*: the *u* is silent', 'queso', '🧀'], ['ch', 'like *ch* in "**ch**air"', 'chocolate', '🍫'], ['ge / gi', 'same as **j**', 'gente', '👥'],
        ] },
        { t: 'choose', title: 'Detective de sonidos', te: 'Sound detective: circle the right sound', ex: 0, items: [
          'In **hola**, the *h* is… {silent*|like "h" in "hat"}',
          'In **jugo**, the *j* sounds like… {"h" in "hot"*|"j" in "jam"}',
          'In **niño**, the *ñ* sounds like… {"ny" in "canyon"*|"n" in "no"}',
          'In **pollo**, the *ll* sounds like… {"y" in "yes"*|"l" in "lip"}',
          'In **vaca**, the *v* sounds like… {"b" in "boy"*|"v" in "very"}',
          'In **queso**, the *u* is… {silent*|"oo" in "food"}',
        ] },
        { t: 'tip', kind: 'pron', title: 'Where\'s the stress?', text: '① Word ends in a **vowel, n or s** → stress the 2nd-to-last syllable: *HO-la, GRA-cias*. ② Any other ending → stress the last syllable: *Ma-DRID, se-ÑOR*. ③ An **accent mark** (á é í ó ú) breaks the rules: *a-DIÓS, MÉ-xi-co*.' },
        { t: 'choose', title: '¿Dónde está el acento?', te: 'Circle the stressed syllable', ex: 0, cols: 2, items: [
          '{ho*|la}', '{gra*|cias}', '{Ma|drid*}', '{a|diós*}', '{ma|ña*|na}', '{pa|pel*}', '{Mé*|xi|co}', '{se|ñor*}',
        ] },
        { t: 'shadow', items: [
          ['**Ho**la, me **lla**mo **Lu**pe.', 'Hi, my name is Lupe.'],
          ['**Jor**ge **jue**ga en Ja**lis**co.', 'Jorge plays in Jalisco.'],
          ['El **pe**rro de **Ro**sa **co**rre.', 'Rosa\'s dog runs.'],
          ['La **ni**ña **co**me **pi**ña.', 'The girl eats pineapple.'],
          ['¿**Quie**res **que**so?', 'Do you want cheese?'],
        ], i: 'Read each line aloud 3 times, stressing the **bold** syllables. Tick a circle each time.', },
      ],
      exit: { items: ['Spanish has [5] vowel sounds.', 'The *h* in *hotel* is [silent].', 'Stressed syllable in *México*: [Mé]', '*ñ* sounds like "[ny]" in canyon.', '*ll* in *pollo* sounds like "[y]" in yes.', '*v* sounds the same as [b].'], cando: 'read Spanish words aloud with the right sounds.' },
    },
    /* ---------------- W3 PRACTICA: me llamo / soy / tú-usted ---------------- */
    {
      kind: 'practica', title: '¿Cómo te llamas?', te: 'Names: me llamo, soy, eres', time: 25,
      goal: 'I can say my name, ask someone\'s name and choose tú or usted.',
      blocks: [
        { t: 'row', items: [
          { t: 'chat', title: 'En el parque', te: 'At the park', group: '🌳 Parque México', lines: [
            ['sofia', '¡Hola! ==¿Cómo te llamas?=='],
            ['sam', 'Hola. ==Me llamo== Sam. ¿Y tú?'],
            ['sofia', '==Me llamo== Sofía. Y ella ==es== Lupe. 🐶'],
            ['sam', '¡Hola, Lupe! Mucho gusto, Sofía. ==Soy== de Chicago.'],
            ['sofia', '¿==Eres== estudiante? ((student))'],
            ['sam', 'Sí, ==soy== estudiante de español. 🙂'],
          ], ktitle: 'Forms to find' },
          { t: 'rule', title: 'Tu regla', te: 'Your rule', cols: ['', 'llamarse ((to be called))', 'ser ((to be))'],
            rows: [['yo ((I))', 'me [llamo]', '[soy]'], ['tú ((you))', 'te [llamas]', '[eres]'], ['él / ella / usted', 'se [llama]', '[es]']],
            note: '👉 Find the forms in the chat and complete the table. Spanish often drops *yo* and *tú*: **Soy Sam** = I am Sam.' },
        ], w: [1, 1.05] },
        { t: 'tip', kind: 'tip', title: 'Tú or usted?', text: '**tú** = friends, family, children, people your age. **usted** = older people, strangers, formal places (hotel, bank, your boss). *¿Cómo te llamas?* (tú) → *¿Cómo se llama usted?* (usted). When in doubt, start with **usted**: it\'s polite!' },
        { t: 'gap', title: 'Completa', te: 'Complete with the words from the bank', bank: true, ex: 0, cols: 2, items: [
          'Hola, [me llamo] Sam.', '¿Cómo [te llamas]?', 'Ella [es] Lupe.', 'Yo [soy] de Chicago.', '¿Tú [eres] de México?', 'Usted [se llama] Carmen, ¿no?', 'Sofía [es] de la Ciudad de México.', 'Y tú, ¿[eres] estudiante?',
        ] },
        { t: 'choose', title: '¿Tú o usted?', te: 'Circle the best option', ex: 0, items: [
          'To your new friend Sofía: ¿Cómo {te llamas*|se llama usted}?',
          'To an older lady at the bank: ¿Cómo {se llama usted*|te llamas}?',
          'To a child at the park: ¿Cómo {te llamas*|se llama usted}?',
          'To the hotel receptionist: Buenos días, ¿cómo {está usted*|estás}?',
          'To your friend Mateo: Hola, ¿qué tal {estás*|está usted}?',
        ] },
        { t: 'scramble', cols: 2, ex: 0, items: ['Me llamo Sofía.', '¿Cómo te llamas?', 'Yo soy de Chicago.', 'Ella es Lupe.'] },
        { t: 'write', title: 'Ahora tú', te: 'Now you: answer Sofía', lines: 2, grow: false, frame: ['🐶 Sofía: ¡Hola! ¿Cómo te llamas?  →  Me llamo', '🐶 Sofía: ¿Eres estudiante?  →'] },
      ],
      exit: { items: ['Hola, me [llamo] Sam.', '¿Cómo [te llamas]?', 'Yo [soy] de Chicago.', 'Ella [es] Lupe.', '(formal) ¿Cómo se llama [usted]?'], cando: 'say my name and ask someone else\'s.' },
    },
    /* ---------------- W4 DIÁLOGO ---------------- */
    {
      kind: 'dialogo', title: 'En la cafetería', te: 'At the café', time: 20,
      goal: 'I can follow and act out a short greeting conversation.',
      blocks: [
        { t: 'dialog', scene: '☕ Café Lupita, Ciudad de México. Sofía introduces Sam to her grandma.', right: ['sam'], lines: [
          ['carmen', 'Buenos días, Sofía. ¿Qué tal?'],
          ['sofia', '¡Muy bien, abuela! ((grandma)) Mira, él es Sam.'],
          ['sam', 'Buenos días, señora. Mucho gusto.'],
          ['carmen', 'Encantada, Sam. ((nice to meet you)) ¿De dónde eres? ((where are you from?))'],
          ['sam', 'Soy de Chicago. ¿Y usted, señora? ¿Cómo está?'],
          ['carmen', 'Muy bien, gracias. ¿Un café?'],
          ['sam', 'Sí, por favor. ¡Gracias!'],
          ['carmen', 'De nada. ¡Bienvenido a México! ((welcome))'],
        ] },
        { t: 'tf', ex: 0, items: [
          ['Carmen es la abuela de Sofía.', true],
          ['Sam es de Madrid.', false, 'Es de Chicago.'],
          ['Carmen está muy bien.', true],
          ['Sam dice "no, gracias" al café.', false, 'Dice "sí, por favor".'],
          ['Carmen dice "de nada".', true],
        ] },
        { t: 'tip', kind: 'cultura', title: 'Notice!', text: 'Carmen uses **tú** with Sam (*¿De dónde **eres**?*), but Sam uses **usted** with Carmen (*¿Cómo **está**?*). Why? Respect for an older person! In Mexico, people also say ***señora*** and ***señor*** a lot.' },
        { t: 'order', title: 'Ordena el chat', te: 'Number Vale and Mateo\'s chat 1–6', lines: [
          ['mateo', '¡Hola! ¿Qué tal?'], ['vale', '¡Hola! Muy bien. ¿Y vos? ((and you? in Argentina))'], ['mateo', 'Bien, gracias. Me llamo Mateo.'], ['vale', 'Yo soy Vale. Mucho gusto.'], ['mateo', 'Mucho gusto. ¡Hasta luego!'], ['vale', '¡Chau! ¡Hasta luego!'],
        ] },
        { t: 'gap', title: 'Mini-diálogos', te: 'Complete the mini-dialogues', bank: true, ex: 0, items: [
          '— ¡Hola! ¿Qué [tal]? — Muy [bien], gracias.', '— ¿Cómo te [llamas]? — Me llamo Ana.', '— Mucho [gusto], Ana. — Igualmente. ((likewise))', '— ¿Un café? — Sí, por [favor].', '— ¡Gracias! — De [nada].', '— ¡Hasta [mañana]! — ¡Adiós!',
        ] },
        { t: 'tip', kind: 'arg', title: 'In Argentina', text: 'Vale is from Buenos Aires: she says ***chau*** for "bye" and ***vos*** instead of *tú*. You\'ll hear it, so it\'s good to recognise it.' },
      ],
      exit: { items: ['— Gracias. — De [nada].', '— ¿Qué tal? — Muy [bien].', 'To an older lady: ¿Cómo está [usted]?', 'Argentina: "bye" (informal) = [chau]'], cando: 'understand and act out a greeting at a café.' },
    },
    /* ---------------- W5 MUNDO REAL ---------------- */
    {
      kind: 'mundo', title: '¿Cómo se escribe?', te: 'Spelling and numbers 0–20', time: 25,
      goal: 'I can spell my name and give numbers 0–20 (phone, table, order).',
      blocks: [
        { t: 'alpha', title: 'El alfabeto', te: 'Say each letter name aloud', items: [['A', 'a'], ['B', 'be'], ['C', 'ce'], ['D', 'de'], ['E', 'e'], ['F', 'efe'], ['G', 'ge'], ['H', 'hache'], ['I', 'i'], ['J', 'jota'], ['K', 'ka'], ['L', 'ele'], ['M', 'eme'], ['N', 'ene'], ['Ñ', 'eñe'], ['O', 'o'], ['P', 'pe'], ['Q', 'cu'], ['R', 'erre'], ['S', 'ese'], ['T', 'te'], ['U', 'u'], ['V', 'uve'], ['W', 'uve doble'], ['X', 'equis'], ['Y', 'ye'], ['Z', 'zeta']] },
        { t: 'alpha', title: 'Los números 0–20', te: 'The numbers', icon: '🔢', cols: 7, items: [['0', 'cero'], ['1', 'uno'], ['2', 'dos'], ['3', 'tres'], ['4', 'cuatro'], ['5', 'cinco'], ['6', 'seis'], ['7', 'siete'], ['8', 'ocho'], ['9', 'nueve'], ['10', 'diez'], ['11', 'once'], ['12', 'doce'], ['13', 'trece'], ['14', 'catorce'], ['15', 'quince'], ['16', 'dieciséis'], ['17', 'diecisiete'], ['18', 'dieciocho'], ['19', 'diecinueve'], ['20', 'veinte']] },
        { t: 'row', items: [
          { t: 'ticket', title: 'El pedido', te: 'Sam\'s café order', icon: '🧾', name: '☕ Café Lupita · Pedido #17', fields: [['Nombre', 'S-A-M'], ['Bebida', 'café con leche'], ['Mesa ((table))', '12'], ['Teléfono', '55 18 09 14'], ['Hora', '9:00'], ['Total', '$ 45']], stub: '¡Gracias, Sam! 😊\n\nWi-fi: **LUPITA20**' },
        ], w: [1] },
        { t: 'qa', title: 'Lee el pedido', te: 'Read the café order', cols: 2, items: [['¿Cómo se llama el cliente?', 'Se llama Sam.'], ['¿Qué número de pedido es?', 'Diecisiete.'], ['¿Qué mesa es?', 'La doce.'], ['¿Cuál es la contraseña del wi-fi? ((password))', 'LUPITA20 (ele-u-pe-i-te-a, veinte).']] },
        { t: 'gap', title: 'Escribe el número', te: 'Write the number in words', ex: 0, cols: 3, items: ['7 → [siete]', '12 → [doce]', '15 → [quince]', '0 → [cero]', '20 → [veinte]', '16 → [dieciséis]', '3 → [tres]', '19 → [diecinueve]', '11 → [once]'] },
        { t: 'form', title: '🎓 Escuela de Español Lupita · Tarjeta de estudiante', fields: ['Nombre', 'Apellido ((surname))', 'País ((country))', 'Teléfono', ['Email (@ = arroba · . = punto)', true]] },
        { t: 'talk', title: '¿Cómo se escribe?', te: 'Spell it aloud', secs: 30, prompt: 'Spell aloud, letter by letter: **your name**, **your city**, and **SOFÍA**, **LUPE**, **CHICAGO**. Then say your phone number one digit at a time: *cinco, cinco, uno, ocho…*' },
      ],
      exit: { items: ['14 → [catorce]', 'The letter H is called [hache]', '"How do you spell it?" ¿Cómo se [escribe]?', '9 → [nueve]', 'The letter J is called [jota]'], cando: 'spell names and say numbers 0–20.' },
    },
    /* ---------------- W6 HABLA Y ESCRIBE ---------------- */
    {
      kind: 'hablaescribe', title: '¡Mucho gusto!', te: 'Meeting new people', time: 25,
      goal: 'I can introduce myself in a short conversation and a written message.',
      blocks: [
        { t: 'phrases', items: [
          ['¡Hola! ¿Qué tal?', 'Hi! How\'s it going?'], ['Buenos días, ¿cómo está usted?', 'Good morning, how are you? (formal)'],
          ['Me llamo… / Soy…', 'My name is… / I\'m…'], ['¿Y tú? / ¿Y usted?', 'And you? (informal / formal)'],
          ['Mucho gusto. / Encantado/a.', 'Nice to meet you.'], ['¿Cómo se escribe?', 'How do you spell it?'],
          ['Perdón, ¿cómo?', 'Sorry, what? (I didn\'t catch that)'], ['¡Hasta luego! / ¡Chau!', 'See you later! / Bye!'],
        ] },
        { t: 'role', a: { who: 'sam', title: 'At Sofía\'s party 🎉', tasks: ['Greet B (it\'s 8 p.m.!).', 'Say your name.', 'Ask B\'s name and how to spell it.', 'Say "nice to meet you".', 'Say goodbye.'] },
          b: { title: 'A guest at the party', tasks: ['Answer the greeting.', 'Say your name and spell it.', 'Ask how A is.', 'Say "likewise" (*igualmente*).', 'Say goodbye: *¡Chau!*'] },
          solo: 'Play both roles aloud, or record card A on your phone and answer as B.' },
        { t: 'talk', secs: 30, prompt: 'Introduce yourself to the camera 📱:', points: ['a greeting for the time of day', 'your name and how to spell it', 'how you are today', 'a goodbye'] },
        { t: 'write', title: 'Escribe a Sofía', te: 'Write a WhatsApp message to introduce yourself', lines: 5, frame: ['¡Hola, Sofía! Me llamo', 'Soy de', 'Mi número es el', '¿Y tú? ¿Qué', '¡Hasta'], check: ['a greeting', 'my name', 'where I\'m from', 'a number', 'a question', 'a goodbye'] },
      ],
      exit: { items: ['Formal: Buenos días, ¿cómo está [usted]?', '"Sorry, what?" → [Perdón], ¿cómo?', 'Nice to meet you: Mucho [gusto].', 'Likewise: [Igualmente].'], cando: 'introduce myself aloud and in writing.' },
    },
    /* ---------------- W7 JUEGO ---------------- */
    {
      kind: 'juego', title: '¡A jugar!', te: 'Puzzles & games', time: 20,
      goal: 'I can recall the module\'s words quickly, in a fun way!',
      blocks: [
        { t: 'cross', items: [['hola', '👋 hello'], ['adiós', '🚶 goodbye'], ['gracias', '🙏 thank you'], ['perdón', '😅 sorry'], ['bien', '👍 well'], ['noches', '🌙 buenas ____'], ['gusto', '🤝 mucho ____'], ['nada', '😊 de ____'], ['favor', '🥺 por ____'], ['luego', '⏳ hasta ____'], ['mañana', '📅 hasta ____'], ['tardes', '🌇 buenas ____']] },
        { t: 'ws', items: ['uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce'], size: 11, side: 'Find the numbers **1–12** (→ ↓ ↘). Then write the digit next to each word!' },
        { t: 'cipher', text: '¡Mucho gusto, me llamo Lupe!', then: 'What does it mean? Who is Lupe?', thenA: 'Nice to meet you, my name is Lupe! (Sofía\'s dog 🐶)' },
      ],
      exit: { items: ['🌙 → buenas [noches]', '12 → [doce]', '🙏 → [gracias]'], cando: 'recall the greetings and numbers quickly.' },
    },
    /* ---------------- W8 REPASO ---------------- */
    {
      kind: 'repaso', title: 'Repaso: ¡Hola!', te: 'Module 1 review', time: 30, scoring: true, redo: 'sheets 1 and 3',
      goal: 'I can show what I learned in Module 1 (score 80%+ to move on).',
      blocks: [
        { t: 'vocabtest', n: 10, prev: 0, title: 'Vocabulario', te: 'Write the Spanish' },
        { t: 'gap', title: 'Gramática', te: 'Complete', items: ['Yo [soy] Sam y ella [es] Sofía.', '¿Cómo te [llamas]?', 'Buenas [noches], señora.', '— Gracias. — De [nada].', 'Él [se llama] Diego.', '¿Tú [eres] de Bogotá?'] },
        { t: 'choose', title: '¿Tú o usted?', te: 'Circle', items: ['To your boss: ¿Cómo {está usted*|estás}?', 'To your little cousin: ¿Cómo {te llamas*|se llama usted}?', 'To a new classmate (25): ¿Y {tú*|usted}?'] },
        { t: 'gap', title: 'Números', te: 'Write in words', cols: 4, items: ['9 → [nueve]', '13 → [trece]', '18 → [dieciocho]', '6 → [seis]'] },
        { t: 'choose', title: 'Sonidos', te: 'Circle', items: ['The *h* in *hotel* is {silent*|pronounced}.', '*Jorge* starts with a sound like {"h" in "hot"*|"j" in "jam"}.', 'Stress in *señor*: {SE-ñor|se-ÑOR*}'] },
        { t: 'cando' },
        { t: 'score' },
        { t: 'beyond' },
      ],
    },
  ],
};
