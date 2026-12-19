// A1 · Módulo 4 · Mi casa, mi barrio — rooms, furniture, places in town, hay vs estar, articles, prepositions of place
export default {
  title: 'Mi casa, mi barrio', en: 'My home, my neighbourhood',
  cando: ['name rooms, furniture and places in town', 'say what there is with hay', 'say where things are with estar', 'use prepositions of place', 'describe my home and neighbourhood'],
  vocab: [
    ['la casa', 'house', '🏠'], ['el apartamento', 'apartment (Spain: el piso)', '🏢'], ['la cocina', 'kitchen', '🍳'], ['el baño', 'bathroom', '🛁'],
    ['el dormitorio', 'bedroom', '🛌'], ['la sala', 'living room', '📺'], ['la cama', 'bed', '🛏️'], ['el sofá', 'sofa', '🛋️'],
    ['la mesa', 'table', '🍽️'], ['la silla', 'chair', '🪑'], ['la ventana', 'window', '🪟'], ['la puerta', 'door', '🚪'],
    ['el parque', 'park', '🌳'], ['el supermercado', 'supermarket', '🛒'], ['la farmacia', 'pharmacy', '💊'], ['el banco', 'bank', '🏦'],
    ['el restaurante', 'restaurant', '🧑‍🍳'], ['la estación de metro', 'metro station', '🚇'], ['el hospital', 'hospital', '🏥'], ['la escuela', 'school', '🏫'],
  ],
  sheets: [
    {
      kind: 'palabras', title: 'La casa de Sam', te: 'Home & neighbourhood words', time: 20,
      goal: 'I can name rooms, furniture and places in town.',
      blocks: [
        { t: 'vocab', w: 'all', cols: 5 },
        { t: 'tip', kind: 'esp', text: 'In Spain, an apartment is ***un piso*** and the living room is ***el salón***. In Mexico you\'ll also hear ***el departamento*** and ***la recámara*** (bedroom).' },
        { t: 'label', w: ['la cocina', 'el baño', 'la cama', 'la silla', 'la ventana', 'el banco', 'la farmacia', 'el parque'], ex: 0, cols: 4, brk: true },
        { t: 'sort', title: '¿Casa o barrio?', te: 'Home or neighbourhood?', cols: ['🏠 En casa', '🏙️ En el barrio'], items: [['la cocina', 0], ['el sofá', 0], ['la cama', 0], ['el baño', 0], ['el supermercado', 1], ['el hospital', 1], ['el banco', 1], ['la escuela', 1]] },
        { t: 'match', ex: 0, title: '¿Dónde?', te: 'Where do you do it?', pairs: [['🛁 Me ducho ((I shower)) en…', 'el baño'], ['🍳 Cocino en…', 'la cocina'], ['😴 Duermo ((I sleep)) en…', 'el dormitorio'], ['💊 Compro medicinas en…', 'la farmacia'], ['🛒 Compro comida en…', 'el supermercado'], ['💵 Saco dinero en…', 'el banco']] },
      ],
      exit: { items: ['🍳 → la [cocina]', '🛏️ → la [cama]', '💊 → la [farmacia]', '🪟 → la [ventana]', '🚇 → la estación de [metro]'], cando: 'name rooms, furniture and places.' },
    },
    {
      kind: 'descubre', title: '¿Qué hay en tu barrio?', te: 'hay vs estar', time: 25,
      goal: 'I can work out when to use hay and when to use está.',
      blocks: [
        { t: 'read', style: 'email', from: 'Sam', to: 'Mamá', subject: '¡Mi apartamento nuevo! 🏢', text: '¡Hola, mamá! Mi apartamento es pequeño, pero muy bonito. ==Hay== una sala, una cocina, un baño y un dormitorio. En la sala ==hay== un sofá azul y ==hay== dos ventanas grandes. El baño ==está== al lado del dormitorio.\n\nEl barrio es la Condesa. ==Hay== muchos cafés y restaurantes. ==Hay== un parque precioso: el Parque México. El supermercado ==está== cerca, y la estación de metro ==está== a diez minutos. ¡Ah! Y Sofía y Lupe ==están== en el edificio de al lado. 😊\n\nBesos, Sam', ktitle: 'hay / está(n)' },
        { t: 'rule', title: 'Tu regla', te: 'Complete with hay or está / están', cols: ['use', 'example'], rows: [['To say something **exists** (a / some / numbers) → **[hay]**', '[Hay] un parque. [Hay] dos ventanas.'], ['To say **where** a specific thing is (the / names) → **[está]** / **[están]**', 'El baño [está] al lado del dormitorio. Sofía y Lupe [están] en el edificio.']] },
        { t: 'tip', kind: 'tip', title: 'Golden rule', text: '***hay*** + *un, una, unos, unas, dos, muchos…*  ·  ***el / la / mi / Sofía*** + ***está(n)***. And: **de + el = del** → *al lado **del** dormitorio*.' },
        { t: 'choose', ex: 0, cols: 2, items: ['En mi barrio {hay*|está} un hospital.', 'El hospital {hay|está*} cerca.', '{Hay*|Están} muchos restaurantes.', 'Mis libros {hay|están*} en la mesa.', '¿{Hay*|Está} una farmacia por aquí?', '¿Dónde {hay|está*} el baño?', 'En la sala {hay*|está} una tele.', 'Lupe {hay|está*} en el parque.'] },
        { t: 'gap', title: 'Un, una, el, la…', te: 'Complete with the article', ex: 0, cols: 2, bank: true, bankDup: true, items: ['Hay [un] sofá en la sala.', '[La] cocina está a la derecha.', 'Hay [una] silla y [una] mesa.', '[El] banco está cerca.', 'Hay [unos] cafés muy bonitos.', '[Las] ventanas son grandes.'] },
      ],
      exit: { items: ['En mi calle [hay] un banco.', 'El banco [está] cerca.', 'Lupe y Sofía [están] en casa.', 'de + el = [del]', '¿[Hay] un supermercado por aquí?'], cando: 'choose between hay and está.' },
    },
    {
      kind: 'practica', title: '¿Dónde está Lupe?', te: 'Prepositions of place + estar', time: 25,
      goal: 'I can say exactly where things and people are.',
      blocks: [
        { t: 'vocab', title: 'Las preposiciones', te: 'Where?', icon: '📍', cols: 5, items: [['en', 'in / on', '📦'], ['encima de', 'on top of', '⬆️'], ['debajo de', 'under', '⬇️'], ['al lado de', 'next to', '↔️'], ['entre', 'between', '🔀'], ['delante de', 'in front of', '⏩'], ['detrás de', 'behind', '⏪'], ['cerca de', 'near', '🤏'], ['lejos de', 'far from', '🔭'], ['a la derecha de', 'to the right of', '👉']] },
        { t: 'conj', title: 'estar', te: 'Complete', verbs: [{ v: 'estar', en: 'to be (location / state)', f: ['estoy', 'estás', 'está', 'estamos', 'estáis', 'están'], show: [0, 4] }] },
        { t: 'gap', title: '¿Dónde está Lupe?', te: 'Look at the clue and complete', ex: 0, cols: 2, items: ['🐶⬇️🍽️ Lupe está [debajo de] la mesa.', '🐶⬆️🛋️ Lupe está [encima del] sofá.', '🐶↔️🚪 Lupe está [al lado de] la puerta.', '🪑🐶🛏️ Lupe está [entre] la silla y la cama.', '🐶⏪📺 Lupe está [detrás de] la tele.', '🐶📦 Lupe está [en] la caja ((box)).'] },
        { t: 'gap', title: 'estar', te: 'Complete with the right form', ex: 0, cols: 2, items: ['Yo [estoy] en casa.', 'Mis padres [están] en Chicago.', '¿Dónde [estás] tú?', 'Nosotros [estamos] en el parque.', 'La farmacia [está] lejos.', 'Vosotros [estáis] en Madrid. 🇪🇸'] },
        { t: 'write', title: 'Tu cuarto', te: 'Where are 4 things in your room right now?', frame: ['Mi móvil está', 'Mis libros están', 'La lámpara está', 'Hay'], lines: 4, grow: false },
      ],
      exit: { items: ['under → [debajo de]', 'next to → [al lado de]', 'Nosotros [estamos] en la cocina.', 'between → [entre]', 'far from → [lejos de]'], cando: 'say where things are.' },
    },
    {
      kind: 'dialogo', title: '¿Hay una farmacia por aquí?', te: 'Asking where places are', time: 20,
      goal: 'I can ask where a place is and understand the answer.',
      blocks: [
        { t: 'dialog', scene: '🏙️ Calle Ámsterdam, la Condesa. Sam has a headache and asks a neighbour.', right: ['sam'], lines: [
          ['sam', 'Perdone, señora. ¿Hay una farmacia por aquí? ((around here))'],
          ['Vecina', 'Sí, claro. Hay una en esta calle, al lado del banco.'],
          ['sam', '¿Está lejos?'],
          ['Vecina', 'No, no. Está muy cerca, a cinco minutos. Enfrente ((opposite)) hay un café.'],
          ['sam', '¿Y hay un supermercado cerca?'],
          ['Vecina', 'Sí, el supermercado está detrás del parque, entre la escuela y el hospital.'],
          ['sam', '¡Muchas gracias, señora!'],
          ['Vecina', 'De nada, joven. ¡Que se mejore! ((get well!))'],
        ] },
        { t: 'tf', ex: 0, items: [['Sam busca ((is looking for)) una farmacia.', true], ['La farmacia está al lado del hospital.', false, 'Está al lado del banco.'], ['La farmacia está a cinco minutos.', true], ['El supermercado está delante del parque.', false, 'Está detrás del parque.'], ['El supermercado está entre la escuela y el hospital.', true]] },
        { t: 'gap', title: 'Pregunta', te: 'Complete the questions', ex: 0, bank: true, items: ['Perdone, ¿[hay] un banco por aquí?', '¿[Dónde] está la estación de metro?', '¿Está [lejos]?', '¿[Hay] un restaurante cerca?'] },
        { t: 'tip', kind: 'cultura', title: 'Be polite', text: 'To stop a stranger, use ***Perdone*** (usted) or ***Disculpe***. With young people: ***Perdona***. Finish with ***¡Muchas gracias!***' },
      ],
      exit: { items: ['Excuse me (usted): [Perdone] / Disculpe', 'around here → por [aquí]', '¿Está [lejos]? — No, está cerca.', 'opposite → [enfrente]'], cando: 'ask where places are.' },
    },
    {
      kind: 'mundo', title: 'Se alquila', te: 'For rent: apartment ads', time: 25,
      goal: 'I can understand apartment ads and say which I prefer.',
      blocks: [
        { t: 'row', items: [
          { t: 'ad', title: 'Anuncio A', icon: '🅰️', pic: '🏢', name: 'Departamento en la Condesa', list: ['2 dormitorios, 1 baño', 'cocina grande, sala con balcón', 'cerca del metro y del parque', '3.er piso, sin ascensor ((no lift))'], price: '$18 000 / mes' },
          { t: 'ad', title: 'Anuncio B', icon: '🅱️', pic: '🏠', name: 'Casa en Coyoacán', list: ['3 dormitorios, 2 baños', 'jardín ((garden)) y garaje', 'lejos del metro (25 min)', 'mascotas sí 🐶'], price: '$22 000 / mes' },
        ] },
        { t: 'qa', title: 'A o B', te: 'Write A or B, then a full sentence', cols: 2, ex: 0, items: [['¿Dónde hay un jardín?', 'B. En la casa de Coyoacán hay un jardín.'], ['¿Cuál ((which)) está cerca del metro?', 'A. El departamento está cerca del metro.'], ['¿Cuántos baños hay en la casa?', 'Hay dos baños.'], ['¿Hay ascensor en el departamento?', 'No, no hay ascensor.'], ['¿Dónde aceptan mascotas?', 'B. En la casa.'], ['¿Cuál es más barato ((cheaper))?', 'A, el departamento.']] },
        { t: 'write', title: '¿Para Sam o para Sofía?', te: 'Sam works at home and has no car. Sofía has Lupe. Which home is better for each? Why?', frame: ['Para Sam, el anuncio', 'porque', 'Para Sofía, el anuncio', 'porque'], lines: 4 },
      ],
      exit: { items: ['garden → el [jardín]', 'lift / elevator → el [ascensor]', 'Hay dos [baños].', 'for rent → se [alquila]'], cando: 'understand an apartment ad.' },
    },
    {
      kind: 'hablaescribe', title: 'Mi barrio', te: 'Describe your home & area', time: 25,
      goal: 'I can describe my home and neighbourhood.',
      blocks: [
        { t: 'phrases', items: [['En mi casa hay…', 'In my house there is/are…'], ['Mi casa es grande / pequeña / bonita.', 'My house is big / small / pretty.'], ['Está en el centro / en las afueras.', 'It\'s in the centre / in the outskirts.'], ['Cerca de mi casa hay…', 'Near my house there is…'], ['No hay…', 'There isn\'t / aren\'t…'], ['Mi lugar favorito es…', 'My favourite place is…']] },
        { t: 'role', a: { title: 'Estudiante A · turista', tasks: ['Ask if there is: un banco, una farmacia, un café.', 'Ask where each one is.', 'Write the answers.'] }, b: { title: 'Estudiante B · vecino/a', tasks: ['Answer: *Sí, hay uno… / No, no hay.*', 'Say where: *está al lado de… / detrás de…*', 'Add: *Está cerca / lejos.*'] }, solo: 'Look at a map of your own town and answer A\'s questions about your real street.' },
        { t: 'talk', secs: 45, prompt: 'Give a "video tour" of your home 📱:', points: ['*Esta es la cocina. Aquí hay…*', '*El baño está al lado de…*', '*Mi lugar favorito es… porque…*'] },
        { t: 'write', title: 'Escribe a Sofía', te: 'Describe your home and neighbourhood (50+ words)', lines: 6, check: ['hay × 3', 'está / están × 2', '2 prepositions', '2 adjectives', 'no hay…'] },
      ],
      exit: { items: ['There isn\'t a park: No [hay] un parque.', 'It\'s in the centre: Está en el [centro].', 'Mi casa [está] cerca del metro.', 'outskirts → las [afueras]'], cando: 'describe where I live.' },
    },
    {
      kind: 'juego', title: 'Paseo por el barrio', te: 'Board game & puzzles', time: 20,
      goal: 'I can use home and town words quickly in a game.',
      blocks: [
        { t: 'board', squares: ['Name 3 rooms', '¿Dónde está tu cama?', 'Say 2 places in your town', '!⭐ Bonus: go forward 2', '¿Qué hay en tu cocina?', 'hay or está? "___ un parque"', 'Say 4 prepositions', '¿Dónde está tu móvil?', '!🌀 Go back 3', 'Describe your sala', '¿Hay un banco cerca?', 'Spell FARMACIA', '!⭐ Bonus: go forward 1', '¿Dónde estás ahora?', 'Name 5 pieces of furniture', '¿Qué no hay en tu casa?'], rules: '🎲 Use a dice (or flip a coin: heads = 1, tails = 2). Answer in Spanish to stay on the square; wrong answer = go back 1. Playing alone? Race against a 5-minute timer!' },
        { t: 'ws', w: ['la cocina', 'el baño', 'la cama', 'el sofá', 'la mesa', 'la silla', 'la ventana', 'la puerta', 'el parque', 'el banco'], size: 11, side: 'Find **10** home & town words.' },
      ],
      exit: { items: ['🛋️ → el [sofá]', '🚪 → la [puerta]', 'behind → [detrás de]'], cando: 'use home and town words in a game.' },
    },
    {
      kind: 'repaso', title: 'Repaso: Mi casa, mi barrio', te: 'Module 4 review', time: 30, scoring: true, redo: 'sheets 2 and 3',
      goal: 'I can show what I learned in Module 4 (80%+ to move on).',
      blocks: [
        { t: 'vocabtest', n: 8, prev: 4 },
        { t: 'choose', title: 'hay / está', te: 'Circle', cols: 2, items: ['{Hay*|Está} dos baños.', 'El metro {hay|está*} lejos.', 'Mis llaves {hay|están*} aquí.', '¿{Hay*|Está} un café cerca?'] },
        { t: 'gap', title: 'Preposiciones', te: 'Complete', cols: 2, items: ['🐶⬇️🛏️ Lupe está [debajo de] la cama.', '📚⬆️🍽️ Los libros están [encima de] la mesa.', '🏦↔️💊 El banco está [al lado de] la farmacia.', '🏠🤏🌳 Mi casa está [cerca del] parque.'] },
        { t: 'gap', title: 'estar', te: 'Complete', cols: 3, items: ['Yo [estoy] aquí.', 'Ellos [están] en casa.', '¿Tú [estás] bien?'] },
        { t: 'cando' }, { t: 'score' }, { t: 'beyond' },
      ],
    },
  ],
};
