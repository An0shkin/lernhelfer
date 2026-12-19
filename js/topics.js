// Справочник тем немецкой грамматики по уровням CEFR (основа — «Profile Deutsch» и списки Goethe-Institut).
// id — общий ключ для всей статистики: ошибки в разговоре, тесты, уроки, шкалы прогресса.
// w — вес темы при расчёте уровня (1 = обычная, 0.5 = второстепенная).
export const TOPICS = [
  // ---- A1 ----
  { id: 'a1.praesens', lvl: 'A1', ru: 'Präsens: правильные и неправильные глаголы', de: 'Präsens (regelmäßige und unregelmäßige Verben, sein, haben)', w: 1 },
  { id: 'a1.satzbau', lvl: 'A1', ru: 'Порядок слов в простом предложении и вопросе', de: 'Wortstellung: Aussagesatz, W-Frage, Ja/Nein-Frage', w: 1 },
  { id: 'a1.artikel', lvl: 'A1', ru: 'Артикли, род и число существительных', de: 'Artikel, Genus und Plural der Nomen', w: 1 },
  { id: 'a1.nom_akk', lvl: 'A1', ru: 'Nominativ и Akkusativ, личные местоимения', de: 'Nominativ und Akkusativ, Personalpronomen', w: 1 },
  { id: 'a1.negation', lvl: 'A1', ru: 'Отрицание: nicht и kein', de: 'Negation: nicht und kein', w: 1 },
  { id: 'a1.modal', lvl: 'A1', ru: 'Модальные глаголы: können, müssen, wollen, möchten', de: 'Modalverben', w: 1 },
  { id: 'a1.trennbar', lvl: 'A1', ru: 'Отделяемые приставки и Imperativ', de: 'Trennbare Verben, Imperativ', w: 1 },
  { id: 'a1.possessiv', lvl: 'A1', ru: 'Притяжательные артикли', de: 'Possessivartikel', w: 0.5 },
  { id: 'a1.praep_basis', lvl: 'A1', ru: 'Предлоги места и времени (in, an, um, am)', de: 'Lokale und temporale Präpositionen (Basis)', w: 1 },
  { id: 'a1.konj_basis', lvl: 'A1', ru: 'Союзы und, oder, aber', de: 'Konjunktionen und, oder, aber', w: 0.5 },
  // ---- A2 ----
  { id: 'a2.perfekt', lvl: 'A2', ru: 'Perfekt: haben/sein + Partizip II', de: 'Perfekt (haben/sein + Partizip II)', w: 1 },
  { id: 'a2.praet_hilfs', lvl: 'A2', ru: 'Präteritum sein, haben и модальных', de: 'Präteritum von sein, haben und Modalverben', w: 1 },
  { id: 'a2.dativ', lvl: 'A2', ru: 'Dativ: артикль, местоимения, глаголы с Dativ', de: 'Dativ (Artikel, Pronomen, Verben mit Dativ)', w: 1 },
  { id: 'a2.praep_dativ', lvl: 'A2', ru: 'Предлоги с Dativ (mit, nach, bei, von, zu, aus, seit)', de: 'Präpositionen mit Dativ', w: 1 },
  { id: 'a2.wechsel', lvl: 'A2', ru: 'Предлоги Akkusativ или Dativ (wo? wohin?)', de: 'Wechselpräpositionen', w: 1 },
  { id: 'a2.nebensatz', lvl: 'A2', ru: 'Придаточные: weil, dass, wenn', de: 'Nebensätze mit weil, dass, wenn', w: 1 },
  { id: 'a2.hauptsatz_konj', lvl: 'A2', ru: 'Союзы denn, deshalb, trotzdem', de: 'Konnektoren denn, deshalb, trotzdem', w: 0.5 },
  { id: 'a2.komparation', lvl: 'A2', ru: 'Сравнительная и превосходная степень', de: 'Komparativ und Superlativ', w: 1 },
  { id: 'a2.reflexiv', lvl: 'A2', ru: 'Возвратные глаголы', de: 'Reflexive Verben', w: 1 },
  { id: 'a2.adj_basis', lvl: 'A2', ru: 'Склонение прилагательных (после артикля)', de: 'Adjektivdeklination nach Artikel', w: 1 },
  { id: 'a2.futur_zu', lvl: 'A2', ru: 'Будущее время (werden) и Infinitiv mit zu', de: 'Futur I und Infinitiv mit zu', w: 0.5 },
  // ---- B1 ----
  { id: 'b1.praeteritum', lvl: 'B1', ru: 'Präteritum (правильные и неправильные глаголы)', de: 'Präteritum', w: 1 },
  { id: 'b1.plusquam', lvl: 'B1', ru: 'Plusquamperfekt', de: 'Plusquamperfekt', w: 1 },
  { id: 'b1.adj_voll', lvl: 'B1', ru: 'Склонение прилагательных полностью', de: 'Adjektivdeklination (vollständig, auch ohne Artikel)', w: 1 },
  { id: 'b1.relativ', lvl: 'B1', ru: 'Относительные придаточные', de: 'Relativsätze (Nominativ, Akkusativ, Dativ)', w: 1 },
  { id: 'b1.passiv', lvl: 'B1', ru: 'Passiv (Präsens и Präteritum)', de: 'Passiv (Präsens, Präteritum)', w: 1 },
  { id: 'b1.konjunktiv2', lvl: 'B1', ru: 'Konjunktiv II: вежливость, желания, нереальные условия', de: 'Konjunktiv II (Höflichkeit, Wünsche, irreale Bedingungen)', w: 1 },
  { id: 'b1.nebensatz2', lvl: 'B1', ru: 'Придаточные: obwohl, damit, um … zu, während, bevor, nachdem, als/wenn', de: 'Nebensätze: obwohl, damit, um … zu, während, bevor, nachdem, als/wenn', w: 1 },
  { id: 'b1.indirekt_frage', lvl: 'B1', ru: 'Косвенные вопросы', de: 'Indirekte Fragen', w: 0.5 },
  { id: 'b1.genitiv', lvl: 'B1', ru: 'Genitiv (основы, wegen, trotz)', de: 'Genitiv (Basis, wegen, trotz)', w: 1 },
  { id: 'b1.verb_praep', lvl: 'B1', ru: 'Глаголы с предлогами', de: 'Verben mit Präpositionen', w: 1 },
  { id: 'b1.doppelkonj', lvl: 'B1', ru: 'Двойные союзы (entweder … oder, sowohl … als auch)', de: 'Zweiteilige Konnektoren', w: 0.5 },
  // ---- B2 ----
  { id: 'b2.passiv_erw', lvl: 'B2', ru: 'Passiv с модальными, Zustandspassiv, замены пассива', de: 'Passiv mit Modalverben, Zustandspassiv, Passiversatzformen', w: 1 },
  { id: 'b2.konjunktiv1', lvl: 'B2', ru: 'Konjunktiv I (косвенная речь)', de: 'Konjunktiv I (indirekte Rede)', w: 1 },
  { id: 'b2.konj2_verg', lvl: 'B2', ru: 'Konjunktiv II прошедшего времени', de: 'Konjunktiv II der Vergangenheit', w: 1 },
  { id: 'b2.partizip_attr', lvl: 'B2', ru: 'Причастные определения', de: 'Partizipialattribute', w: 1 },
  { id: 'b2.nominalisierung', lvl: 'B2', ru: 'Номинализация (Nominalstil)', de: 'Nominalisierung und Nominalstil', w: 1 },
  { id: 'b2.relativ_erw', lvl: 'B2', ru: 'Расширенные относительные придаточные', de: 'Relativsätze mit wo, was, Präposition + Relativpronomen', w: 1 },
  { id: 'b2.konnektoren', lvl: 'B2', ru: 'Коннекторы: indem, sodass, falls, es sei denn', de: 'Konnektoren: indem, sodass, falls, es sei denn, anstatt dass', w: 1 },
  { id: 'b2.funktionsverb', lvl: 'B2', ru: 'Funktionsverbgefüge и Futur II', de: 'Funktionsverbgefüge, Futur II', w: 0.5 },
  { id: 'b2.genitiv_praep', lvl: 'B2', ru: 'Предлоги с Genitiv', de: 'Präpositionen mit Genitiv', w: 0.5 },
  // ---- C1 ----
  { id: 'c1.modal_subj', lvl: 'C1', ru: 'Субъективное значение модальных глаголов', de: 'Subjektiver Gebrauch der Modalverben', w: 1 },
  { id: 'c1.stil', lvl: 'C1', ru: 'Стиль и регистр: научный, деловой, разговорный язык', de: 'Stil und Register', w: 1 },
  { id: 'c1.partizip_konstr', lvl: 'C1', ru: 'Сложные причастные конструкции', de: 'Komplexe Partizipialkonstruktionen', w: 1 },
  // ---- сквозные темы (без уровня; считаются отдельно) ----
  { id: 'x.wortschatz', lvl: '', ru: 'Выбор слова, лексика', de: 'Wortwahl und Wortschatz', w: 1 },
  { id: 'x.praeposition', lvl: '', ru: 'Выбор предлога', de: 'Präpositionswahl', w: 1 },
  { id: 'x.wortbildung', lvl: '', ru: 'Словообразование, сложные слова', de: 'Wortbildung und Komposita', w: 0.5 },
  { id: 'x.verbformen', lvl: '', ru: 'Формы сильных и неправильных глаголов', de: 'Starke und unregelmäßige Verbformen', w: 1 },
  { id: 'x.aussprache', lvl: '', ru: 'Произношение', de: 'Aussprache', w: 0.5 },
  { id: 'x.register', lvl: '', ru: 'Вежливость, «ты» или «Вы»', de: 'Höflichkeit, du/Sie', w: 0.5 }
];

export const OTHER = 'other';
const BY_ID = new Map(TOPICS.map((t) => [t.id, t]));
export const topicById = (id) => BY_ID.get(id) || null;
// отдаём только известный id: всё остальное — «other» (ИИ не должен придумывать темы)
export const cleanTopic = (id) => (BY_ID.has(String(id || '').trim()) ? String(id).trim() : OTHER);
// компактный список для промпта: «id — немецкое название»
export const topicsForPrompt = () => TOPICS.map((t) => `${t.id} — ${t.de}`).join('\n');
export const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1'];
