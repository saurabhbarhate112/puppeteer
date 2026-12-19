// A1 · Módulo 2 · ¿Quién eres? — countries, nationalities, languages, ser (all forms), tener (age), hablar/vivir, 21–100
export default {
  title: '¿Quién eres?', en: 'Who are you?',
  cando: ['say where I\'m from and my nationality', 'say my age and ask other people\'s', 'say what languages I speak and where I live', 'introduce another person', 'use numbers 21–100'],
  vocab: [
    ['México', 'Mexico', '🇲🇽'], ['España', 'Spain', '🇪🇸'], ['Estados Unidos', 'United States', '🇺🇸'], ['Argentina', 'Argentina', '🇦🇷'],
    ['Colombia', 'Colombia', '🇨🇴'], ['Canadá', 'Canada', '🇨🇦'], ['el Reino Unido', 'United Kingdom', '🇬🇧'], ['Francia', 'France', '🇫🇷'],
    ['Alemania', 'Germany', '🇩🇪'], ['Italia', 'Italy', '🇮🇹'], ['Brasil', 'Brazil', '🇧🇷'], ['Japón', 'Japan', '🇯🇵'],
    ['China', 'China', '🇨🇳'], ['Perú', 'Peru', '🇵🇪'], ['el país', 'country', '🗺️'], ['la ciudad', 'city', '🏙️'],
    ['el idioma', 'language', '🗣️'], ['hablar', 'to speak', '💬'], ['vivir', 'to live', '🏠'], ['tener … años', 'to be … years old', '🎂'],
  ],
  sheets: [
    {
      kind: 'palabras', title: 'Países del mundo', te: 'Countries & languages', time: 20,
      goal: 'I can name 14 countries and ask "¿De dónde eres?"',
      blocks: [
        { t: 'vocab', w: 'all', cols: 5 },
        { t: 'tip', kind: 'ojo', text: 'Countries start with a **capital letter** (*México, España*), but nationalities and languages **don\'t**: *mexicano, español, inglés*.' },
        { t: 'label', w: ['España', 'Japón', 'Argentina', 'Alemania', 'Canadá', 'Brasil', 'Francia', 'Italia'], ex: 0, cols: 4, brk: true, te: 'Write the country (no peeking!)' },
        { t: 'match', title: '¿Qué idioma hablan?', te: 'Which language do they speak?', ex: 0, pairs: [['🇫🇷 Francia', 'francés'], ['🇩🇪 Alemania', 'alemán'], ['🇧🇷 Brasil', 'portugués'], ['🇯🇵 Japón', 'japonés'], ['🇮🇹 Italia', 'italiano'], ['🇨🇴 Colombia', 'español']] },
        { t: 'odd', ex: 0, items: [['México', 'Perú', 'Colombia', 'inglés', 3], ['francés', 'alemán', 'Italia', 'chino', 2], ['la ciudad', 'el país', 'hablar', 'el idioma', 2], ['Madrid', 'Bogotá', 'Japón', 'Lima', 2]] },
        { t: 'talk', secs: 30, title: 'Tu reto', te: 'Your challenge', prompt: 'Point at a map (or imagine one 🗺️) and say: ***Esto es México. Esto es Japón…*** Then answer aloud: *¿De dónde eres?* → *Soy de…*' },
      ],
      exit: { items: ['🇪🇸 → [España]', '🗣️ language → el [idioma]', '"Where are you from?" ¿De dónde [eres]?', '🇩🇪 → [Alemania]', '🇯🇵 → [Japón]'], cando: 'name countries and languages.' },
    },
    {
      kind: 'descubre', title: 'Perfiles', te: 'Profiles: ser + nationality', time: 25,
      goal: 'I can work out how ser and nationalities change.',
      blocks: [
        { t: 'row', items: [
          { t: 'read', style: 'post', who: 'sam', handle: '@sam.en.mx', place: '📍 Ciudad de México', title: 'El perfil de Sam', te: 'Sam\'s profile', text: '¡Hola! ==Soy== Sam. ==Soy estadounidense==, de Chicago. ==Tengo== 28 años. ==Hablo== inglés y un poco de español. ==Vivo== en la Ciudad de México. 🌮', likes: 87, comments: 12 },
          { t: 'read', style: 'post', who: 'vale', handle: '@vale.musica', place: '📍 Buenos Aires', title: 'El perfil de Vale', te: 'Vale\'s profile', text: '¡Hola! ==Soy== Valentina, Vale. ==Soy argentina==. ==Tengo== 26 años. ==Hablo== español, inglés e italiano. ==Vivo== en Buenos Aires y ==soy== música. 🎸', likes: 203, comments: 31 },
        ] },
        { t: 'read', title: 'Y los amigos', te: 'And the friends', icon: '👥', text: 'Diego ==es español==, de Madrid. Mateo ==es colombiano==, de Bogotá, y Sofía ==es mexicana==. Diego y Mateo ==son== amigos de Sofía. Ellos ==hablan== español… ¡y ==son== muy simpáticos! ((very nice))', ktitle: 'ser / nationality forms' },
        { t: 'row', w: [0.8, 1.25], items: [
  { t: 'rule', title: 'Tu regla: ser', te: 'Find the forms and complete', cols: ['', 'ser ((to be))'], rows: [['yo', '[soy]'], ['tú', 'eres'], ['él / ella / usted', '[es]'], ['nosotros/as', 'somos'], ['vosotros/as 🇪🇸', 'sois'], ['ellos / ellas / ustedes', '[son]']] },
  { t: 'rule', title: 'Tu regla: nacionalidades', te: 'Masculine → feminine', cols: ['él 👨', 'ella 👩', 'pattern'], rows: [['mexicano', 'mexican[a]', '-o → -a'], ['español', 'español[a]', 'consonant → +a'], ['inglés', 'ingles[a]', '-és → -esa (no accent!)'], ['estadounidense', 'estadounidens[e]', '-e → no change'], ['canadiense', 'canadiens[e]', '-e → no change']] },
        ] },
        { t: 'choose', ex: 0, cols: 2, items: ['Sofía es {mexicana*|mexicano}.', 'Diego es {español*|española}.', 'Vale es {argentina*|argentino}.', 'Emma es {inglés|inglesa*}.', 'Sam es {estadounidense*|estadounidensa}.', 'Lucía es {francés|francesa*}.', 'Mateo es {colombiano*|colombiana}.', 'Ana y Sofía son {mexicanas*|mexicanos}.'] },
      ],
      exit: { items: ['Ella [es] mexicana.', 'Nosotros [somos] amigos.', 'Emma es ingl[esa].', 'Ellos [son] colombianos.', 'Yo [soy] estadounidense.'], cando: 'say nationalities for men and women.' },
    },
    {
      kind: 'practica', title: 'Soy, tengo, hablo, vivo', te: 'Four key verbs', time: 25,
      goal: 'I can use ser, tener, hablar and vivir to talk about people.',
      blocks: [
        { t: 'conj', title: 'Los cuatro verbos', te: 'Complete the table', verbs: [
          { v: 'ser', en: 'to be', f: ['soy', 'eres', 'es', 'somos', 'sois', 'son'], show: [0, 4] },
          { v: 'tener', en: 'to have', f: ['tengo', 'tienes', 'tiene', 'tenemos', 'tenéis', 'tienen'], show: [0, 4] },
          { v: 'habl^^ar^^', en: 'to speak', f: ['habl^^o^^', 'habl^^as^^', 'habl^^a^^', 'habl^^amos^^', 'habl^^áis^^', 'habl^^an^^'], show: [0, 3, 4] },
          { v: 'viv^^ir^^', en: 'to live', f: ['viv^^o^^', 'viv^^es^^', 'viv^^e^^', 'viv^^imos^^', 'viv^^ís^^', 'viv^^en^^'], show: [0, 3, 4] },
        ] },
        { t: 'tip', kind: 'tip', title: 'Age = "have" years', text: 'In Spanish you **have** years: *Tengo 28 años* (I am 28). ❌ *Soy 28 años*. Ask: ***¿Cuántos años tienes?*** (how many years do you have?)' },
        { t: 'gap', title: 'Completa', te: 'Use the verb in brackets', ex: 0, cols: 2, items: ['Yo [soy](ser) de Chicago.', 'Sofía [tiene](tener) 27 años.', 'Nosotros [hablamos](hablar) español.', 'Diego [vive](vivir) en Madrid.', '¿Tú [eres](ser) colombiana?', 'Ellos [tienen](tener) un perro.', '¿Dónde [vives](vivir) tú?', 'Vale y yo [somos](ser) amigos.'] },
        { t: 'tr', title: 'Habla de ellos', te: 'Change "yo" to "ella" (Vale)', ex: 0, items: [['Soy argentina.', 'Es argentina.'], ['Tengo 26 años.', 'Tiene 26 años.'], ['Hablo italiano.', 'Habla italiano.'], ['Vivo en Buenos Aires.', 'Vive en Buenos Aires.'], ['Soy música.', 'Es música.']] },
        { t: 'err', ex: 0, items: [['Soy 30 años.', 'Tengo 30 años.'], ['Sofía es mexicano.', 'Sofía es mexicana.'], ['Ellos es de Perú.', 'Ellos son de Perú.'], ['Yo vive en Lima.', 'Yo vivo en Lima.']] },
      ],
      exit: { items: ['Yo [tengo] 28 años.', 'Ellos [hablan] inglés.', '¿Dónde [vives]?', 'Nosotros [somos] de Bogotá.', '¿Cuántos años [tienes]?'], cando: 'use ser, tener, hablar and vivir.' },
    },
    {
      kind: 'dialogo', title: 'Videollamada', te: 'A video call', time: 20,
      goal: 'I can understand people introducing themselves and others.',
      blocks: [
        { t: 'dialog', scene: '💻 Sofía organises a video call so Sam can meet her friends.', right: ['sam'], lines: [
          ['sofia', '¡Hola, chicos! Os presento a Sam. ((let me introduce Sam to you all))'],
          ['diego', '¡Hola, Sam! Yo soy Diego. ¿De dónde eres?'],
          ['sam', 'Soy de Chicago, pero ahora vivo en México. ¿Y vosotros? ¿De dónde sois?'],
          ['diego', 'Yo soy de Madrid. Tengo 30 años y soy cocinero. ((cook)) 👨‍🍳'],
          ['vale', '¡Hola! Yo soy Vale, de Buenos Aires. Tengo 26 años.'],
          ['mateo', 'Y yo soy Mateo. Soy colombiano, de Bogotá. ¿Cuántos años tienes, Sam?'],
          ['sam', 'Tengo 28. ¿Habláis inglés?'],
          ['vale', 'Sí, un poco. Pero aquí… ¡hablamos español! 😄'],
        ] },
        { t: 'tip', kind: 'esp', title: 'Vosotros', text: 'Diego is from Spain, so he uses ***vosotros*** for "you all" (friends): *¿De dónde **sois**? ¿**Habláis** inglés?* In Latin America everyone says ***ustedes***: *¿De dónde **son**?* Just recognise *vosotros* for now!' },
        { t: 'qa', title: 'Responde', te: 'Answer in Spanish', cols: 2, ex: 0, items: [['¿De dónde es Diego?', 'Es de Madrid.'], ['¿Cuántos años tiene Vale?', 'Tiene 26 años.'], ['¿Qué es Diego? ((what\'s his job?))', 'Es cocinero.'], ['¿De dónde es Mateo?', 'Es de Bogotá, Colombia.'], ['¿Dónde vive Sam ahora?', 'Vive en México.'], ['¿Hablan inglés los amigos?', 'Sí, un poco.']] },
        { t: 'order', title: 'Ordena', te: 'Number the conversation 1–6', lines: [['sofia', 'Mateo, te presento a mi abuela, Carmen.'], ['mateo', '¡Mucho gusto, señora!'], ['carmen', 'Encantada, Mateo. ¿De dónde eres?'], ['mateo', 'Soy de Bogotá, Colombia.'], ['carmen', '¿Y cuántos años tienes?'], ['mateo', 'Tengo 29 años.']] },
      ],
      exit: { items: ['Te [presento] a Diego.', 'Spain: ¿De dónde sois? = LatAm: ¿De dónde [son]?', '¿Cuántos años [tiene] Mateo?', 'Diego [es] cocinero.'], cando: 'follow a conversation where people introduce themselves.' },
    },
    {
      kind: 'mundo', title: 'Números y datos', te: 'Numbers 21–100 & personal data', time: 25,
      goal: 'I can understand ages, phone numbers and fill in a form.',
      blocks: [
        { t: 'alpha', title: 'Los números 21–100', te: 'Look for the patterns', icon: '🔢', cols: 7, items: [['21', 'veintiuno'], ['22', 'veintidós'], ['23', 'veintitrés'], ['26', 'veintiséis'], ['29', 'veintinueve'], ['30', 'treinta'], ['31', 'treinta y uno'], ['35', 'treinta y cinco'], ['40', 'cuarenta'], ['50', 'cincuenta'], ['60', 'sesenta'], ['70', 'setenta'], ['80', 'ochenta'], ['90', 'noventa'], ['99', 'noventa y nueve'], ['100', 'cien'], ['47', 'cuarenta y siete'], ['58', 'cincuenta y ocho'], ['64', 'sesenta y cuatro'], ['76', 'setenta y seis'], ['83', 'ochenta y tres']] },
        { t: 'tip', kind: 'tip', title: 'The pattern', text: '21–29 are **one word**: *veinti + número* (veintidós, veintitrés). From 31: **tens + y + units**: *treinta **y** uno, cuarenta **y** dos*. 100 = ***cien***.' },
        { t: 'gap', title: 'Escribe el número', te: 'Write in words', ex: 0, cols: 3, items: ['25 → [veinticinco]', '33 → [treinta y tres]', '48 → [cuarenta y ocho]', '50 → [cincuenta]', '61 → [sesenta y uno]', '77 → [setenta y siete]', '84 → [ochenta y cuatro]', '92 → [noventa y dos]', '100 → [cien]'] },
        { t: 'row', items: [
          { t: 'ticket', title: 'Credenciales', te: 'ID cards', icon: '🪪', name: '🪪 Gimnasio FUERZA · Socia', fields: [['Nombre', 'Sofía Ramírez'], ['Edad ((age))', '27 años'], ['Nacionalidad', 'mexicana'], ['Ciudad', 'CDMX'], ['Teléfono', '55 47 83 26'], ['Idiomas', 'español, inglés']], stub: 'Socia nº\n**64**' },
        ] },
        { t: 'tf', ex: 0, items: [['Sofía tiene veintisiete años.', true], ['Es colombiana.', false, 'Es mexicana.'], ['Habla dos idiomas.', true], ['Es la socia número cuarenta y seis.', false, 'Es la número sesenta y cuatro.'], ['Su teléfono es el 55 47 83 26.', true]] },
        { t: 'form', title: 'Tu credencial', te: 'Fill in your own card', name: '🪪 Escuela de Español Lupita · Estudiante', fields: ['Nombre', 'Apellido', 'Edad', 'Nacionalidad', 'Ciudad', 'Idiomas'] },
      ],
      exit: { items: ['45 → [cuarenta y cinco]', '22 → [veintidós]', '100 → [cien]', '70 → [setenta]', '38 → [treinta y ocho]'], cando: 'read and write numbers up to 100.' },
    },
    {
      kind: 'hablaescribe', title: 'Te presento a…', te: 'Introducing people', time: 25,
      goal: 'I can introduce myself and another person, aloud and in writing.',
      blocks: [
        { t: 'phrases', items: [['Te presento a… / Le presento a…', 'This is… (informal / formal)'], ['Él / Ella es…', 'He / She is…'], ['Es de… / Vive en…', 'He/She is from… / lives in…'], ['Tiene … años.', 'He/She is … years old.'], ['Habla … y …', 'He/She speaks … and …'], ['¿De dónde eres? / ¿Cuántos años tienes?', 'Where are you from? / How old are you?']] },
        { t: 'fsw', solo: 'Answer each question yourself, then imagine Sofía\'s, Diego\'s and Vale\'s answers (you know a lot about them!).', items: [['habla tres idiomas', '¿Hablas tres idiomas?'], ['vive en una ciudad grande ((big))'], ['tiene más de 30 años ((more than))'], ['es de otro país ((another))'], ['tiene un perro 🐶']] },
        { t: 'talk', secs: 45, title: '¿Quién es?', te: 'Who is it? Introduce a famous person', prompt: 'Choose a famous person and introduce them, **without saying the name**. Can someone guess?', points: ['*Es… (nacionalidad)*  ·  *Es de… (ciudad)*', '*Tiene … años*  ·  *Habla…*', '*Vive en…*  ·  *Es cantante / actor / actriz / deportista…*'] },
        { t: 'write', title: 'Tu perfil', te: 'Write your profile for a language-exchange app', modelTitle: '📱 Modelo: Mateo', model: '¡Hola! Soy Mateo. Soy colombiano, de Bogotá. Tengo 29 años. Hablo español e inglés. Vivo en Bogotá con mi gato. 🐱 ¡Quiero hablar con estudiantes de español!', lines: 5, check: ['name', 'nationality', 'age', 'languages', 'city'] },
      ],
      exit: { items: ['Te [presento] a Sofía.', 'Ella [es] de México.', 'Mateo [tiene] 29 años.', 'Formal: [Le] presento a la señora Ruiz.'], cando: 'introduce myself and other people.' },
    },
    {
      kind: 'juego', title: 'Vuelta al mundo', te: 'Around the world: puzzles', time: 20,
      goal: 'I can recall countries, nationalities and verb forms fast.',
      blocks: [
        { t: 'cross', items: [['mexicana', '🇲🇽 Sofía es…'], ['español', '🇪🇸 Diego es…'], ['argentina', '🇦🇷 Vale es…'], ['colombiano', '🇨🇴 Mateo es…'], ['francés', '🇫🇷 language'], ['alemán', '🇩🇪 language'], ['japonés', '🇯🇵 language'], ['inglesa', '🇬🇧 Emma es…'], ['canadiense', '🇨🇦 Liam es…'], ['italiano', '🇮🇹 Marco es…']] },
        { t: 'escape', story: '🔐 Sam is locked in the language school! Choose the right answers: each one has a number. Write the numbers in order to open each lock.', locks: [
          { title: 'Candado 1 · ser', items: [['Nosotros ___ amigos.', ['somos', 'son', 'es'], 0], ['Tú ___ de Perú.', ['es', 'eres', 'soy'], 1], ['Ellas ___ mexicanas.', ['somos', 'es', 'son'], 2]] },
          { title: 'Candado 2 · tener', items: [['Yo ___ 28 años.', ['tengo', 'tiene', 'soy'], 0], ['¿Cuántos años ___?', ['eres', 'tienes', 'tiene'], 1], ['Mateo ___ un gato.', ['tengo', 'tienen', 'tiene'], 2]] },
          { title: 'Candado 3 · números', items: [['47', ['cuarenta y siete', 'setenta y cuatro', 'cuatro y siete'], 0], ['22', ['dos y veinte', 'veintidós', 'doce'], 1], ['100', ['ciento', 'mil', 'cien'], 2]] },
          { title: 'Candado 4 · nacionalidades', items: [['Lucía (🇫🇷) es…', ['francés', 'francesa', 'francia'], 1], ['Sam (🇺🇸) es…', ['estadounidense', 'estadounidensa', 'americana'], 0], ['Ana (🇩🇪) es…', ['alemán', 'alemania', 'alemana'], 2]] },
        ], final: '¡Libre! ¡Sam is free!' },
      ],
      exit: { items: ['🇮🇹 Marco es [italiano].', 'Ellos [son] de Lima.', '90 → [noventa]'], cando: 'recall countries, nationalities and numbers.' },
    },
    {
      kind: 'repaso', title: 'Repaso: ¿Quién eres?', te: 'Module 2 review', time: 30, scoring: true, redo: 'sheets 2 and 3',
      goal: 'I can show what I learned in Module 2 (80%+ to move on).',
      blocks: [
        { t: 'vocabtest', n: 8, prev: 4, title: 'Vocabulario', te: 'Write the Spanish' },
        { t: 'gap', title: 'Verbos', te: 'ser, tener, hablar, vivir', cols: 2, items: ['Yo [soy] estadounidense.', 'Sofía [tiene] 27 años.', 'Nosotros [vivimos] en Lima.', '¿Tú [hablas] francés?', 'Ellos [son] de Colombia.', 'Vosotros [sois] españoles.'] },
        { t: 'choose', title: 'Nacionalidades', te: 'Circle', cols: 2, items: ['Ella es {inglesa*|inglés}.', 'Él es {canadiense*|canadienso}.', 'Ellas son {japonesas*|japoneses}.', 'Diego es {española|español*}.'] },
        { t: 'gap', title: 'Números', te: 'Write in words', cols: 2, items: ['56 → [cincuenta y seis]', '29 → [veintinueve]', '81 → [ochenta y uno]', '100 → [cien]'] },
        { t: 'err', title: 'Errores', te: 'Fix the mistake', items: [['Tengo de Chicago.', 'Soy de Chicago.'], ['Soy 25 años.', 'Tengo 25 años.'], ['Ella vivo en Madrid.', 'Ella vive en Madrid.']] },
        { t: 'cando' }, { t: 'score' }, { t: 'beyond' },
      ],
    },
  ],
};
