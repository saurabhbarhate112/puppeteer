// A1 · Módulo 7 · Me gusta — hobbies, sport, music; gustar/encantar, también/tampoco, poder, jugar, inviting
export default {
  title: 'Me gusta', en: 'I like it',
  cando: ['talk about my free time and hobbies', 'say what I like, love and don\'t like', 'agree and disagree: a mí también / tampoco', 'invite someone and accept or decline', 'say what I can and can\'t do'],
  vocab: [
    ['leer', 'to read', '📖'], ['escuchar música', 'to listen to music', '🎧'], ['bailar', 'to dance', '💃'], ['cantar', 'to sing', '🎤'],
    ['tocar la guitarra', 'to play the guitar', '🎸'], ['ver series', 'to watch series', '📺'], ['ir al cine', 'to go to the cinema', '🎬'], ['cocinar', 'to cook', '🍳'],
    ['viajar', 'to travel', '✈️'], ['pintar', 'to paint', '🎨'], ['sacar fotos', 'to take photos', '📸'], ['jugar al fútbol', 'to play football', '⚽'],
    ['jugar al tenis', 'to play tennis', '🎾'], ['nadar', 'to swim', '🏊'], ['correr', 'to run', '🏃'], ['hacer senderismo', 'to go hiking', '⛰️'],
    ['ir de compras', 'to go shopping', '🛍️'], ['salir con amigos', 'to go out with friends', '🍻'], ['los videojuegos', 'video games', '🎮'], ['el concierto', 'concert', '🎵'],
  ],
  sheets: [
    {
      kind: 'palabras', title: 'Tiempo libre', te: 'Free-time words', time: 20,
      goal: 'I can name hobbies, sports and free-time activities.',
      blocks: [
        { t: 'vocab', w: 'all', cols: 5 },
        { t: 'tip', kind: 'ojo', title: 'play = jugar or tocar?', text: 'A sport or a game → ***jugar*** (*jugar **al** fútbol, jugar **a los** videojuegos*). An instrument → ***tocar*** (*tocar **la** guitarra, tocar el piano*). Some activities use ***hacer***: *hacer yoga, hacer senderismo, hacer deporte*.' },
        { t: 'label', w: ['leer', 'bailar', 'cocinar', 'viajar', 'nadar', 'pintar', 'correr', 'cantar'], ex: 0, cols: 4, brk: true },
        { t: 'match', ex: 0, title: 'Verbo + actividad', te: 'Match to make an activity', pairs: [['jugar', 'al tenis'], ['tocar', 'el piano'], ['hacer', 'yoga'], ['ir', 'al cine'], ['sacar', 'fotos'], ['ver', 'una película']] },
        { t: 'sort', title: '¿Activo o tranquilo?', te: 'Active or relaxing?', cols: ['🏃 Activo', '📖 Tranquilo'], items: [['nadar', 0], ['bailar', 0], ['hacer senderismo', 0], ['jugar al fútbol', 0], ['leer', 1], ['ver series', 1], ['pintar', 1], ['escuchar música', 1]] },
        { t: 'gap', title: 'Y tú', te: 'Write 2 activities you do and 1 you never do', items: ['En mi tiempo libre, [leo|cocino|nado] y [veo series|corro|viajo].', 'Nunca [juego al fútbol|bailo|canto].'], key: false, points: false },
      ],
      exit: { items: ['🎸 → tocar la [guitarra]', 'to go hiking → hacer [senderismo]', '⚽ → [jugar] al fútbol', 'to take photos → [sacar] fotos', '🎬 → ir al [cine]'], cando: 'name free-time activities.' },
      pool: ['to cook → [cocinar]', 'to travel → [viajar]'],
    },
    {
      kind: 'descubre', title: 'Me encanta bailar', te: 'How gustar works', time: 25,
      goal: 'I can work out how to say what I like with gustar.',
      blocks: [
        { t: 'read', style: 'post', who: 'vale', handle: '@vale.musica', place: '📍 Buenos Aires', text: '¡Hola! Soy Vale, música ((musician)) de Buenos Aires. ==Me encanta== la música: toco la guitarra y canto en una banda. ==Me gustan== mucho los conciertos pequeños y ==me gusta== bailar tango los domingos. ==No me gusta== el fútbol (¡sí, soy argentina y no ==me gusta== el fútbol!). A mi hermano ==le encantan== los videojuegos, pero a mí no. Busco amigos para practicar inglés. ¿==Te gusta== la música latina? ¡Escribime! ((write to me, voseo))', likes: 218, comments: 31, ktitle: 'gustar / encantar' },
        { t: 'row', w: [1.15, 1], items: [
          { t: 'rule', title: 'gustar', te: 'one thing or many?', cols: ['', 'example'], rows: [['+ **infinitive**', 'Me [gusta] bailar.'], ['+ **singular** noun', 'Me [gusta] la música.'], ['+ **plural** noun', 'Me [gustan] los conciertos.'], ['**no** goes first', '[No] me gusta el fútbol.']] },
          { t: 'rule', title: '¿A quién?', te: 'who likes it?', cols: ['', ''], rows: [['(a mí)', '[me] gusta'], ['(a ti)', '[te] gusta'], ['(a él / ella / usted)', '[le] gusta'], ['(a nosotros/as)', 'nos gusta'], ['(a vosotros/as) 🇪🇸', 'os gusta'], ['(a ellos / ustedes)', '[les] gusta']] },
        ] },
        { t: 'tip', kind: 'tip', title: 'Think "pleases"', text: '***Me gusta el café*** = coffee **pleases** me. That\'s why the verb agrees with the thing: *me gust**a** el café*, *me gust**an** los cafés*. ***Encantar*** (to love) works the same: *me encant**a** viajar*, *me encant**an** los gatos*.' },
        { t: 'choose', ex: 0, cols: 2, items: ['Me {gusta*|gustan} leer.', 'Me {gusta|gustan*} las series.', 'A Vale {le*|te} encanta la música.', '¿{Te*|Le} gusta bailar, Sam?', 'Nos {encanta*|encantan} el cine.', 'A mis padres {les*|le} gusta viajar.', 'No me {gusta|gustan*} los videojuegos.', 'A mí {me*|le} encantan los conciertos.'] },
        { t: 'gap', title: '¿Qué les gusta?', te: 'Complete with the pronoun and gusta / gustan', ex: 0, cols: 2, items: ['A Diego [le gusta] cocinar.', 'A mí [me gustan] los perros.', 'A nosotros [nos gusta] el tango.', '¿A ti [te gustan] las películas de terror?', 'A Sofía [le gusta] pintar.', 'A ellos [les gustan] los deportes.'] },
      ],
      exit: { items: ['Me [gusta] bailar.', 'Me [gustan] las series.', 'A Vale [le] encanta cantar.', 'I don\'t like football: [No] me gusta el fútbol.', 'Do you like…? ¿[Te] gusta…?'], cando: 'use gustar and encantar.' },
    },
    {
      kind: 'practica', title: 'A mí también', te: 'también / tampoco · jugar · poder', time: 25,
      goal: 'I can agree or disagree about likes, and say what I can do.',
      blocks: [
        { t: 'rule', title: '¿De acuerdo?', te: 'Agree or disagree?', cols: ['I say…', 'You agree', 'You disagree'], rows: [['Me gusta el cine.', 'A mí [también].', 'A mí [no].'], ['No me gusta el fútbol.', 'A mí [tampoco].', 'A mí [sí].'], ['Me encantan los gatos.', 'A mí también.', 'A mí no.']] },
        { t: 'choose', ex: 0, cols: 2, items: ['— Me gusta nadar. — A mí {también*|tampoco}. (agree)', '— No me gusta correr. — A mí {también|tampoco*}. (agree)', '— Me encanta bailar. — A mí {no*|sí}. (disagree)', '— No me gustan las series. — A mí {sí*|no}. (disagree)', '— Me gusta el jazz. — A mí {no*|tampoco}. (disagree)', '— No me gusta cocinar. — A mí {tampoco*|también}. (agree)'] },
        { t: 'conj', title: 'jugar · poder', te: 'u → ue, o → ue', verbs: [
          { v: 'jugar (u→ue)', en: 'to play', f: ['juego', 'juegas', 'juega', 'jugamos', 'jugáis', 'juegan'], show: [0, 4] },
          { v: 'poder (o→ue)', en: 'can, to be able', f: ['puedo', 'puedes', 'puede', 'podemos', 'podéis', 'pueden'], show: [0, 4] },
        ] },
        { t: 'tip', kind: 'tip', title: 'poder + infinitive', text: '***Puedo*** nadar = I can swim. ***No puedo*** ir = I can\'t go. ***¿Puedes…?*** = Can you…? *jugar* + ***al*** (a + el) / ***a la*** / ***a los***: *jugamos **al** tenis, juego **a los** videojuegos*.' },
        { t: 'gap', title: 'jugar y poder', te: 'Complete', ex: 0, cols: 2, items: ['Yo [juego] al tenis los sábados.', 'Mateo [juega] al fútbol.', '¿Tú [puedes] venir el viernes?', 'Nosotros no [podemos] ir.', 'Ellos [juegan] a los videojuegos.', 'Yo no [puedo] cantar bien.'] },
        { t: 'tr', title: 'Tu opinión', te: 'Answer with your real opinion', ex: 0, cols: 2, items: [['¿Te gusta el fútbol?', 'No, no me gusta. / Sí, me encanta.'], ['¿Te gustan los gatos?', 'Sí, me gustan mucho.'], ['¿Puedes tocar un instrumento?', 'Sí, puedo tocar el piano.'], ['¿Juegas a algún deporte?', 'Sí, juego al tenis.'], ['¿Qué te gusta hacer los domingos?', 'Me gusta leer y cocinar.'], ['¿Qué no te gusta hacer?', 'No me gusta ir de compras.']] },
      ],
      exit: { items: ['— No me gusta el té. — A mí [tampoco].', '— Me gusta leer. — A mí [también].', 'Yo [juego] al fútbol.', 'Can you come? ¿[Puedes] venir?', 'We can\'t: No [podemos].'], cando: 'agree and disagree, use jugar and poder.' },
      pool: ['— Me gusta el cine. — A mí [también].', 'Yo no [puedo] ir.'],
    },
    {
      kind: 'dialogo', title: '¿Quieres venir?', te: 'Inviting, accepting, declining', time: 20,
      goal: 'I can understand and use invitations.',
      blocks: [
        { t: 'chat', group: 'Mateo', right: ['sam'], lines: [
          ['mateo', '¡Hola, Sam! Estoy en México toda la semana. ¿Quieres ir al fútbol el sábado? Juega el América.'],
          ['sam', '¡Qué bien que estás aquí! Lo siento, el sábado no puedo: trabajo todo el día.'],
          ['mateo', 'Qué pena. ¿Y el domingo? Hay un concierto gratis ((free)) en el Zócalo.'],
          ['sam', '¡Me encanta la idea! ¿Qué grupo toca?'],
          ['mateo', 'Una banda de cumbia. ¿Te gusta la cumbia?'],
          ['sam', 'No sé bailar cumbia, ¡pero me gusta mucho la música! ¿A qué hora quedamos ((shall we meet))?'],
          ['mateo', 'A las seis, en la estación de metro Zócalo. ¿Vale?'],
          ['sam', '¡Perfecto! ¿Puede venir Sofía también?'],
          ['mateo', '¡Claro! Cuantos más, mejor ((the more the merrier)).'],
        ] },
        { t: 'tf', ex: 0, items: [['Mateo invita a Sam al fútbol el sábado.', true], ['Sam puede ir el sábado.', false, 'Trabaja todo el día.'], ['El concierto del domingo es gratis.', true], ['Sam baila muy bien la cumbia.', false, 'No sabe bailar cumbia.'], ['Quedan a las seis en el metro.', true]] },
        { t: 'sort', title: 'Invitar, aceptar, rechazar', te: 'Sort the phrases: invite, accept, decline', cols: ['Invitar', 'Aceptar', 'Rechazar'], items: [['¿Quieres ir al cine?', 0], ['¿Te apetece ((do you fancy)) un café?', 0], ['¿Vamos al concierto?', 0], ['¡Claro! / ¡Vale!', 1], ['¡Me encanta la idea!', 1], ['¡Genial! ¿A qué hora?', 1], ['Lo siento, no puedo.', 2], ['Qué pena, tengo trabajo.', 2], ['Otro día, ¿vale?', 2]] },
        { t: 'gap', title: 'Quedar', te: 'Complete the plan', ex: 0, bank: true, items: ['¿[Quieres] venir al cine?', 'Lo [siento], no puedo.', '¿A qué hora [quedamos]?', '¿[Dónde] quedamos? — En el metro.'] },
        { t: 'tip', kind: 'cultura', title: 'Making plans', text: '***Quedar*** = to arrange to meet: *¿Quedamos el viernes?* In Spain, ***¿Te apetece…?*** is very common. In Mexico you\'ll hear ***¿Te late?*** (informal). Saying no? Always give a reason: *Lo siento, no puedo: **es que** trabajo.*' },
      ],
      exit: { items: ['Do you want to come? ¿[Quieres] venir?', 'Sorry, I can\'t: Lo siento, no [puedo].', 'What time shall we meet? ¿A qué hora [quedamos]?', 'free (no money) → [gratis]'], cando: 'invite, accept and decline.' },
    },
    {
      kind: 'mundo', title: 'La cartelera', te: 'What\'s on this weekend', time: 25,
      goal: 'I can understand event listings and choose a plan.',
      blocks: [
        { t: 'row', items: [
          { t: 'ad', title: 'Evento A', pic: '🎵', name: 'Noche de cumbia en el Zócalo', list: ['domingo 18:00', 'entrada libre ((free entry))', 'banda en vivo ((live)) y clase de baile'], price: 'Gratis' },
          { t: 'ad', title: 'Evento B', pic: '🎨', name: 'Frida Kahlo: color y vida', list: ['Museo de Arte Moderno', 'martes a domingo, 10:00–18:00', 'lunes cerrado ((closed))'], price: '$95 · estudiantes $45' },
        ] },
        { t: 'row', items: [
          { t: 'ad', title: 'Evento C', pic: '⚽', name: 'Fútbol: América vs. Pumas', list: ['sábado 19:00', 'Estadio Azteca', 'boletos en línea'], price: 'desde $350' },
          { t: 'ad', title: 'Evento D', pic: '🧘', name: 'Yoga en el parque', list: ['sábados y domingos, 8:00', 'Parque México', 'trae ((bring)) tu tapete ((mat))'], price: '$60 por clase' },
        ] },
        { t: 'qa', title: '¿Qué plan?', te: 'Answer with the letter and a sentence', cols: 2, ex: 0, items: [['¿Qué evento es gratis?', 'A, la noche de cumbia.'], ['¿Qué día cierra el museo?', 'Los lunes.'], ['¿Cuánto paga un estudiante en el museo?', 'Cuarenta y cinco pesos.'], ['¿A qué hora es el partido?', 'A las siete de la tarde.'], ['¿Qué necesitas para el yoga?', 'Un tapete.'], ['¿Cuál es el plan más caro?', 'C, el fútbol.']] },
        { t: 'write', title: 'Un plan para cada uno', te: 'Choose a plan for each person and say why', frame: ['Sofía es ilustradora: para ella, el evento… porque…', 'Mateo juega al fútbol: para él…', 'Vale es música: para ella…', 'Para mí, el evento… porque me gusta…'], lines: 4, grow: false },
        { t: 'write', title: 'Invita a un amigo', te: 'Write a message inviting a friend to one event: day, time, place, price', frame: ['¡Hola! ¿Quieres ir a…?', 'Es el… a las…', 'Cuesta…', '¿Quedamos en…?'], lines: 5, brk: true },
        { t: 'gap', title: 'Las respuestas', te: 'Your friend answers. Complete', ex: 0, items: ['¡Me [encanta] la idea! ¿A qué hora quedamos?', 'Lo siento, el sábado no [puedo]: trabajo.', 'Qué [pena]. ¿Otro día?'] },
      ],
      exit: { items: ['free entry → entrada [libre]', 'closed → [cerrado]', 'live band → banda en [vivo]', 'ticket (Mexico) → el [boleto]'], cando: 'understand listings and choose a plan.' },
    },
    {
      kind: 'hablaescribe', title: 'Mis aficiones', te: 'Talk & write about your free time', time: 25,
      goal: 'I can talk and write about my hobbies.',
      blocks: [
        { t: 'phrases', items: [['En mi tiempo libre…', 'In my free time…'], ['Me encanta… / Me gusta mucho…', 'I love… / I really like…'], ['No me gusta nada…', 'I don\'t like … at all'], ['Prefiero…', 'I prefer…'], ['Los fines de semana suelo ((I usually))…', 'At weekends I usually…'], ['Juego / toco / hago…', 'I play / play (instrument) / do…']] },
        { t: 'fsw', solo: 'Answer each question about yourself, then ask a friend or family member in English and translate their answers.', items: [['le encanta cocinar', '¿Te gusta cocinar?'], ['juega a un deporte'], ['puede tocar un instrumento'], ['no le gustan los videojuegos'], ['ve series en español'], ['prefiere la playa a la montaña']] },
        { t: 'talk', secs: 60, prompt: 'Talk about your free time.', points: ['*Me encanta… porque…*', '*No me gusta nada…*', '*Los sábados suelo…*', '*Puedo… pero no puedo…*'] },
        { t: 'write', title: 'Tu perfil de intercambio', te: 'Write a profile for a language-exchange website (60+ words)', lines: 6, check: ['3 things you like', '1 thing you love', '1 thing you don\'t like', 'jugar / tocar / hacer', 'a question for readers'] },
      ],
      exit: { items: ['I don\'t like it at all: No me gusta [nada].', 'I usually go: [Suelo] ir.', 'I prefer → [Prefiero]'], cando: 'describe my hobbies.' },
    },
    {
      kind: 'juego', title: 'Gustos y disgustos', te: 'Board game & secret code', time: 20,
      goal: 'I can talk about likes quickly in a game.',
      blocks: [
        { t: 'board', squares: ['¿Te gusta cocinar?', 'Name 4 sports', 'Say something you love', '!⭐ Bonus: go forward 2', '¿Qué instrumento tocas?', 'gusta or gustan? "Me ___ los perros"', '¿Puedes nadar?', 'Invite a friend to the cinema', '!🌀 Go back 3', 'Decline politely', '¿Qué haces los domingos?', '"A mí también" or "tampoco"? No me gusta el té.', '!⭐ Bonus: go forward 1', 'Say 3 things you can\'t do', '¿Juegas a los videojuegos?', 'Describe your perfect Saturday'], rules: '🎲 Use a dice (or a coin: heads = 1, tails = 2). Answer in Spanish to stay on the square; a wrong answer = go back 1. Playing alone? Race a 5-minute timer and say every answer aloud.' },
        { t: 'cipher', text: 'Sobre gustos no hay nada escrito.', then: 'A Spanish saying: *sobre* = about, *escrito* = written. What\'s the English equivalent?', thenA: 'There\'s no accounting for taste.' },
      ],
      exit: { items: ['Me [gustan] los conciertos.', '🎾 → jugar al [tenis]', 'Ella [puede] cantar.'], cando: 'use likes and invitations in a game.' },
    },
    {
      kind: 'repaso', title: 'Repaso: Me gusta', te: 'Module 7 review', time: 30, scoring: true, redo: 'sheets 2 and 3',
      goal: 'I can show what I learned in Module 7 (80%+ to move on).',
      blocks: [
        { t: 'vocabtest', n: 8, prev: 4 },
        { t: 'choose', title: 'gustar', te: 'Circle', cols: 2, items: ['Me {gusta*|gustan} viajar.', 'A Diego le {gusta|gustan*} las películas.', '¿{Te*|Le} gusta bailar, Vale?', 'A nosotros {nos*|les} encanta el cine.'] },
        { t: 'choose', title: '¿También o tampoco?', te: 'Circle', cols: 2, items: ['— Me gusta el jazz. — A mí {también*|tampoco}.', '— No me gusta correr. — A mí {también|tampoco*}.'] },
        { t: 'gap', title: 'jugar · poder', te: 'Complete', cols: 2, items: ['Yo [juego](jugar) al tenis.', 'Nosotros [podemos](poder) ir.', 'Ellos [juegan](jugar) al fútbol.', '¿Tú [puedes](poder) venir?'] },
        { t: 'gap', title: 'Invitar', te: 'Complete', cols: 2, items: ['¿[Quieres] ir al cine?', 'Lo siento, no [puedo].'] },
        { t: 'cando' }, { t: 'score' }, { t: 'beyond' },
      ],
    },
  ],
};
