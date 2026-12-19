// A1 · Módulo 3 · Mi gente — family, physical description, personality, possessives, adjective agreement, ser vs tener
export default {
  title: 'Mi gente', en: 'My people',
  cando: ['name family members', 'describe what people look like', 'describe personality', 'use mi/tu/su and adjective endings correctly', 'talk about my family'],
  vocab: [
    ['la madre', 'mother', '👩'], ['el padre', 'father', '👨'], ['el hermano', 'brother', '👦'], ['la hermana', 'sister', '👧'],
    ['el abuelo', 'grandfather', '👴'], ['la abuela', 'grandmother', '👵'], ['el hijo', 'son', '🧒'], ['la hija', 'daughter', '👶'],
    ['el tío', 'uncle', '🧔'], ['la tía', 'aunt', '👩‍🦰'], ['el primo / la prima', 'cousin', '🧑‍🤝‍🧑'], ['la pareja', 'partner', '💑'],
    ['alto / alta', 'tall', '🦒'], ['bajo / baja', 'short', '🐭'], ['joven', 'young', '🐣'], ['mayor', 'older / elderly', '🧓'],
    ['simpático / simpática', 'nice, friendly', '😊'], ['divertido / divertida', 'fun', '🤪'], ['el pelo', 'hair', '💇'], ['los ojos', 'eyes', '👀'],
  ],
  sheets: [
    {
      kind: 'palabras', title: 'La familia de Sofía', te: 'Family & describing words', time: 20,
      goal: 'I can name family members and basic describing words.',
      blocks: [
        { t: 'vocab', w: 'all', cols: 5 },
        { t: 'tree', title: 'El árbol de Sofía', te: 'Sofía\'s family tree', rows: [
          [['👵', 'Carmen', 'abuela'], '+', ['👴', 'Luis', 'abuelo']],
          [['👩', 'Rosa'], '+', ['👨', 'Javier'], ['👩‍🦰', 'Elena', 'tía']],
          [['👧', 'Sofía'], ['👦', 'Pablo'], ['🧒', 'Inés', 'prima']],
        ] },
        { t: 'gap', title: '¿Quién es quién?', te: 'Look at the tree and complete', ex: 0, cols: 2, brk: true, bank: true, items: ['Carmen es la [abuela] de Sofía.', 'Rosa es la [madre] de Sofía.', 'Javier es el [padre] de Pablo.', 'Pablo es el [hermano] de Sofía.', 'Elena es la [tía] de Sofía.', 'Inés es la [prima] de Pablo.', 'Luis es el [abuelo] de Inés.', 'Sofía es la [hija] de Rosa.'] },
        { t: 'label', w: ['alto / alta', 'bajo / baja', 'joven', 'mayor', 'simpático / simpática', 'divertido / divertida', 'el pelo', 'los ojos'], ex: 0, cols: 4 },
        { t: 'sort', title: '¿Hombre o mujer?', te: 'Male or female?', cols: ['👨 masculino', '👩 femenino'], items: [['el padre', 0], ['la tía', 1], ['el abuelo', 0], ['la hermana', 1], ['el hijo', 0], ['la madre', 1], ['el primo', 0], ['la abuela', 1]] },
      ],
      exit: { items: ['👵 → la [abuela]', '👦 brother → el [hermano]', '🦒 tall (girl) → [alta]', '👀 → los [ojos]', '🧔 uncle → el [tío]'], cando: 'name family members.' },
    },
    {
      kind: 'descubre', title: '¿Cómo es tu familia?', te: 'Possessives & adjectives', time: 25,
      goal: 'I can work out how mi/mis and adjective endings work.',
      blocks: [
        { t: 'read', style: 'diary', heading: '📓 El diario de Sofía', text: '==Mi== familia es pequeña. ==Mi== madre se llama Rosa: es ==alta== y muy ==simpática==. Tiene el pelo ==largo== y los ojos ==negros==. ==Mi== padre, Javier, es ==bajo== y ==divertido==.\n\n==Mis== abuelos viven en Puebla. Son ==mayores==, pero muy ==activos==. ==Mi== hermano Pablo tiene 19 años: es ==alto==, ==delgado== ((thin)) y un poco ==serio==. ¿Y ==tu== familia, Sam? ¿Cómo es ==tu== madre? ¿Y ==tus== hermanos?' },
        { t: 'row', w: [1, 1.3], items: [
          { t: 'rule', title: 'Posesivos', te: 'Complete', cols: ['', 'one 👤', 'two+ 👥'], rows: [['yo', '[mi] madre', '[mis] abuelos'], ['tú', '[tu] madre', '[tus] hermanos'], ['él / ella / usted', 'su padre', 'sus padres']] },
          { t: 'rule', title: 'Adjetivos', te: 'Complete the endings', cols: ['', '♂', '♀', '♂♂ / ♂♀', '♀♀'], rows: [['-o', 'alto', 'alt[a]', 'alt[os]', 'alt[as]'], ['-e', 'inteligente', 'inteligent[e]', 'inteligente[s]', 'inteligentes'], ['consonant', 'joven', 'joven', 'jóven[es]', 'jóvenes']] },
        ] },
        { t: 'tip', kind: 'tip', title: 'ser or tener?', text: '**ser** + adjective: *Es **alto**. Es **simpática**.*  ·  **tener** + body part: *Tiene **el pelo largo**. Tiene **los ojos azules**.* 💡 Spanish says "she has the hair long", not "she has long hair".' },
        { t: 'choose', ex: 0, cols: 2, items: ['Mi madre es {simpática*|simpático}.', 'Mis abuelos son {mayores*|mayor}.', 'Pablo es {alto*|alta}.', 'Las primas son {divertidas*|divertidos}.', '{Mi|Mis*} hermanos son jóvenes.', '¿Cómo es {tu*|tus} padre?', 'Elena {es*|tiene} muy simpática.', 'Rosa {es|tiene*} los ojos negros.'] },
      ],
      exit: { items: ['[Mis] padres son simpáticos.', 'Ella [tiene] el pelo largo.', 'Mi hermana es alt[a].', 'Ellos son jóven[es].', '¿Cómo son [tus] hermanos?'], cando: 'use mi/tu/su and adjective endings.' },
    },
    {
      kind: 'practica', title: 'Es alto, tiene barba', te: 'Describing people', time: 25,
      goal: 'I can describe people\'s looks and personality.',
      blocks: [
        { t: 'phrases', title: 'Palabras para describir', te: 'Describing words', items: [['el pelo largo / corto', 'long / short hair'], ['el pelo rubio / castaño / negro / rojo', 'blond / brown / black / red hair'], ['los ojos azules / verdes / marrones', 'blue / green / brown eyes'], ['Tiene barba / gafas 👓', 'He has a beard / she wears glasses'], ['delgado/a · fuerte · guapo/a', 'thin · strong · good-looking'], ['serio/a · tímido/a · inteligente', 'serious · shy · smart']] },
        { t: 'sort', title: '¿Es o tiene?', te: 'Sort: ser or tener?', cols: ['✨ Es…', '✋ Tiene…'], items: [['alto', 0], ['el pelo corto', 1], ['simpática', 0], ['barba', 1], ['los ojos verdes', 1], ['inteligente', 0], ['gafas', 1], ['divertido', 0], ['tímida', 0], ['el pelo rizado ((curly))', 1]] },
        { t: 'gap', title: 'La concordancia', te: 'Write the adjective with the right ending', ex: 0, cols: 2, items: ['Mi tía es [divertida](divertido).', 'Mis primos son [altos](alto).', 'Sofía y Vale son [simpáticas](simpático).', 'Mi abuelo es [serio](serio).', 'Mis hermanas son [jóvenes](joven).', 'Diego es [inteligente](inteligente).'] },
        { t: 'tr', title: 'En plural', te: 'Make it plural', ex: 0, items: [['Mi hermano es alto.', 'Mis hermanos son altos.'], ['Tu prima es simpática.', 'Tus primas son simpáticas.'], ['Su abuelo es mayor.', 'Sus abuelos son mayores.'], ['Mi tía es divertida.', 'Mis tías son divertidas.']] },
        { t: 'err', ex: 0, items: [['Mi madre es alto.', 'Mi madre es alta.'], ['Tiene el pelo rubia.', 'Tiene el pelo rubio.'], ['Mi hermanos son serios.', 'Mis hermanos son serios.'], ['Es los ojos azules.', 'Tiene los ojos azules.']] },
      ],
      exit: { items: ['Ella [tiene] los ojos verdes.', 'Mis tías son divertid[as].', 'Diego [es] inteligente.', 'Tus primos son alt[os].', 'Él [tiene] barba.'], cando: 'describe people\'s looks and personality.' },
    },
    {
      kind: 'dialogo', title: 'Fotos de familia', te: 'Family photos', time: 20,
      goal: 'I can talk about family photos.',
      blocks: [
        { t: 'chat', group: '📸 Sam y Sofía miran fotos en el móvil', lines: [
          ['sam', '¿Quién es esta chica? ((this girl))'],
          ['sofia', 'Es mi prima Inés. Tiene 12 años. Es muy divertida… ¡y un poco loca! 😂'],
          ['sam', '¿Y el señor alto con barba?'],
          ['sofia', 'Es mi tío Marcos, el esposo de mi tía Elena. Es serio, pero muy simpático.'],
          ['sam', '¿Tienes hermanos?'],
          ['sofia', 'Sí, un hermano, Pablo. Es menor ((younger)) que yo. ¿Y tú?'],
          ['sam', 'Tengo dos hermanas mayores ((older)). Son gemelas: ((twins)) rubias, con los ojos azules. 👯'],
          ['sofia', '¡Qué bonito! ((how lovely!)) ¿Y tus padres?'],
          ['sam', 'Mi madre es profesora y mi padre es médico. Viven en Chicago.'],
        ] },
        { t: 'tf', ex: 0, items: [['Inés tiene doce años.', true], ['El tío Marcos tiene barba.', true], ['Pablo es mayor que Sofía.', false, 'Es menor.'], ['Sam tiene dos hermanos.', false, 'Tiene dos hermanas.'], ['Las hermanas de Sam son morenas.', false, 'Son rubias.'], ['Los padres de Sam viven en Chicago.', true]] },
        { t: 'tip', kind: 'tip', title: 'mayor / menor', text: 'Brothers and sisters: ***mayor*** = older, ***menor*** = younger. *Mi hermana **mayor*** (my older sister). *Pablo es **menor** que yo.*' },
        { t: 'qa', title: 'Y tú', te: 'Answer about your own family', items: [['¿Tienes hermanos? ¿Cómo son?', 'Sí, tengo una hermana mayor. Es alta y simpática.'], ['¿Cómo es tu madre (o tu padre)?', 'Mi madre es baja y tiene el pelo corto.'], ['¿Dónde vive tu familia?', 'Mi familia vive en…']], open: true },
      ],
      exit: { items: ['older sister → hermana [mayor]', 'younger brother → hermano [menor]', '"Who is this girl?" ¿Quién es esta [chica]?', 'twins → [gemelos|gemelas]'], cando: 'talk about people in photos.' },
    },
    {
      kind: 'mundo', title: '¡Se busca!', te: 'Wanted: lost & found', time: 25,
      goal: 'I can understand and write a description of a person or pet.',
      blocks: [
        { t: 'ad', title: 'Un cartel', te: 'A poster in the street', icon: '📣', pic: '🐶', name: '¡SE BUSCA! ((wanted / lost))  LUPE', text: 'Perra pequeña, **marrón**, con las orejas ((ears)) grandes. Es muy **simpática** y un poco **tímida**. Tiene un collar ((collar)) rojo. ¡Es nuestra familia!', list: ['Zona: Parque México, Condesa', 'Edad: 4 años'], price: 'Recompensa: $500', contact: '📞 55 47 83 26 (Sofía)' },
        { t: 'qa', cols: 2, ex: 0, items: [['¿Cómo se llama la perra?', 'Se llama Lupe.'], ['¿Cómo es?', 'Es pequeña, marrón, simpática y tímida.'], ['¿Cuántos años tiene?', 'Tiene cuatro años.'], ['¿De qué color es el collar?', 'Es rojo.']] },
        { t: 'tip', kind: 'cultura', title: 'Lost pets', text: 'In Mexico, people post lost-pet notices on lamp posts and in neighbourhood WhatsApp groups. Key words: ***se busca*** (wanted), ***recompensa*** (reward).' },
        { t: 'row', items: [
          { t: 'read', style: 'note', title: 'Lee y dibuja', te: 'Read and draw', icon: '🖍️', text: 'Se llama **Tomás**. Es mi abuelo. Es **mayor** y **bajo**. Tiene el pelo **blanco** y **corto**, **barba** y **gafas**. Es muy **divertido**.' },
          { t: 'draw', title: 'Tu dibujo', te: 'Your drawing', h: 42 },
        ] },
        { t: 'write', title: 'Se busca', te: 'Write a "wanted" poster for a person or pet', frame: ['¡SE BUSCA!', 'Se llama', 'Es', 'Tiene', 'Teléfono:'], lines: 5, check: ['name', 'es + 2 adjectives', 'tiene + hair/eyes', 'a number'] },
      ],
      exit: { items: ['Es pequeña y [tímida].', 'Tiene el pelo [blanco].', 'He wears glasses → Tiene [gafas].', 'ears → las [orejas]'], cando: 'understand and write simple descriptions.' },
    },
    {
      kind: 'hablaescribe', title: 'Mi familia', te: 'Talk & write about your family', time: 25,
      goal: 'I can talk and write about my family.',
      blocks: [
        { t: 'mind', center: 'Mi familia 👨‍👩‍👧', branches: ['madre / padre', 'hermanos', 'abuelos', 'tíos / primos', 'mascotas 🐾', 'pareja / amigos'], h: 66 },
        { t: 'talk', secs: 45, prompt: 'Show a photo (real or imagined) and talk about **3 people**:', points: ['*Este es mi… / Esta es mi…* (this is my…)', '*Se llama… Tiene … años.*', '*Es… y… Tiene el pelo…*'] },
        { t: 'role', a: { title: 'Estudiante A', tasks: ['Think of a family member (don\'t say who!).', 'Answer B\'s questions only with *sí* or *no*.'] }, b: { title: 'Estudiante B', tasks: ['Ask questions: *¿Es alto? ¿Tiene barba? ¿Es mayor?*', 'Guess: *¿Es tu abuelo?* (max. 10 questions!)'] }, solo: 'Describe a family member aloud, then check: did you use 3 *es* + 2 *tiene*?' },
        { t: 'write', title: 'Escribe', te: 'A paragraph about your family (40+ words)', lines: 6, check: ['mi / mis', '3+ family words', 'es + adjectives', 'tiene + pelo/ojos', 'one name and age'] },
      ],
      exit: { items: ['This is my mother: [Esta] es mi madre.', 'This is my brother: [Este] es mi hermano.', 'Mis abuelos [son] mayores.', 'Mi prima [tiene] los ojos azules.'], cando: 'talk and write about my family.' },
    },
    {
      kind: 'juego', title: '¿Quién es quién?', te: 'Guess who + puzzles', time: 20,
      goal: 'I can recall family and describing words in games.',
      blocks: [
        { t: 'vocab', title: 'Los sospechosos', te: 'The suspects', icon: '🕵️', cols: 4, items: [['Ana', 'alta, pelo largo', '👩‍🦰'], ['Beto', 'barba, gafas', '🧔'], ['Celia', 'mayor, pelo blanco', '👵'], ['Dani', 'joven, rubio', '👱'], ['Eva', 'pelo rizado', '👩‍🦱'], ['Fede', 'calvo ((bald))', '👨‍🦲'], ['Gloria', 'pelo corto, gafas', '👩'], ['Hugo', 'bebé, muy pequeño', '👶']] },
        { t: 'gap', title: '¿Quién es?', te: 'Read and write the name', ex: 0, cols: 2, items: ['Es mayor y tiene el pelo blanco. → [Celia]', 'Tiene barba y gafas. → [Beto]', 'No tiene pelo. → [Fede]', 'Es muy, muy pequeño. → [Hugo]', 'Tiene el pelo rizado. → [Eva]', 'Es joven y rubio. → [Dani]'] },
        { t: 'cross', items: [['abuela', '👵'], ['hermano', '👦 brother'], ['madre', '👩 mother'], ['primo', 'cousin (♂)'], ['alta', '🦒 tall (♀)'], ['joven', '🐣 young'], ['ojos', '👀'], ['pelo', '💇'], ['tio', '🧔 uncle'], ['hija', 'daughter']] },
      ],
      exit: { items: ['bald → [calvo]', 'curly hair → el pelo [rizado]', '👵 → la [abuela]'], cando: 'recall family and describing words.' },
    },
    {
      kind: 'repaso', title: 'Repaso: Mi gente', te: 'Module 3 review', time: 30, scoring: true, redo: 'sheets 2 and 3',
      goal: 'I can show what I learned in Module 3 (80%+ to move on).',
      blocks: [
        { t: 'vocabtest', n: 8, prev: 4 },
        { t: 'gap', title: 'La familia', te: 'Complete', cols: 2, items: ['La madre de mi madre es mi [abuela].', 'El hijo de mi tío es mi [primo].', 'El hermano de mi padre es mi [tío].', 'La hija de mis padres es mi [hermana].'] },
        { t: 'choose', title: 'Gramática', te: 'Circle', cols: 2, items: ['{Mis*|Mi} abuelos son simpáticos.', 'Mi tía es {divertida*|divertido}.', 'Ella {tiene*|es} el pelo corto.', 'Mis primos son {jóvenes*|joven}.', '¿Cómo es {tu*|tus} hermana?', 'Él {es*|tiene} muy serio.'] },
        { t: 'tr', title: 'Describe', te: 'Write a sentence', items: [['👩‍🦱 Vale / pelo rizado', 'Vale tiene el pelo rizado.'], ['🧔 Diego / barba', 'Diego tiene barba.'], ['😊 Sofía / simpática', 'Sofía es simpática.']] },
        { t: 'cando' }, { t: 'score' }, { t: 'beyond' },
      ],
    },
  ],
};
