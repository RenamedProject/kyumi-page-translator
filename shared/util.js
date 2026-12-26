// KYUMI Page Translator — shared utilities (classic script, no modules).
// Loaded before content scripts; also imported via importScripts() in the service worker.

(function (root) {
  "use strict";

  var LANGS = [
    { code: "ru", native: "Русский", en: "Russian" },
    { code: "en", native: "English", en: "English" },
    { code: "uk", native: "Українська", en: "Ukrainian" },
    { code: "be", native: "Беларуская", en: "Belarusian" },
    { code: "kk", native: "Қазақша", en: "Kazakh" },
    { code: "de", native: "Deutsch", en: "German" },
    { code: "fr", native: "Français", en: "French" },
    { code: "es", native: "Español", en: "Spanish" },
    { code: "it", native: "Italiano", en: "Italian" },
    { code: "pt", native: "Português", en: "Portuguese" },
    { code: "pl", native: "Polski", en: "Polish" },
    { code: "tr", native: "Türkçe", en: "Turkish" },
    { code: "zh", native: "中文", en: "Chinese" },
    { code: "ja", native: "日本語", en: "Japanese" },
    { code: "ko", native: "한국어", en: "Korean" },
    { code: "ar", native: "العربية", en: "Arabic" }
  ];

  var TARGET_LANGS = LANGS;
  var SOURCE_LANGS = [{ code: "auto", native: null, en: null }].concat(LANGS);

  function langName(code, locale) {
    if (!code || code === "auto") return "";
    var norm = normalizeLang(code);
    for (var i = 0; i < LANGS.length; i++) {
      if (LANGS[i].code === norm) {
        if (locale && String(locale).slice(0, 2) === "en") return LANGS[i].en;
        return LANGS[i].native;
      }
    }
    return code;
  }

  // "en-US" -> "en", "pt_BR" -> "pt", "zh-CN" -> "zh", unknown -> lowercased base
  function normalizeLang(code) {
    if (!code) return "";
    var base = String(code).toLowerCase().split(/[-_]/)[0];
    if (base === "iw") base = "he";
    if (base === "in") base = "id";
    if (base === "ji") base = "yi";
    return base;
  }

  function isSupportedLang(code) {
    var norm = normalizeLang(code);
    for (var i = 0; i < LANGS.length; i++) {
      if (LANGS[i].code === norm) return true;
    }
    return false;
  }

  // Simple language guesser for pages without a useful <html lang>.
  // Scores a handful of common stop words per language. Not perfect, good enough
  // to decide whether to offer translation.
  var STOP_WORDS = {
    en: "the and you that with have this from they will for are not was but his her their which there been would about when into than more some what can out other were all one",
    ru: "и в не на что я с он как а то все она так его но да ты к у же вы за бы по только ее мне было вот от меня еще нет о из ему теперь когда даже ну вдруг ли если уже или ни",
    uk: "і в не на що я з він як а то всі вона так його але да ти до у же ви за б по тільки її мені було ось від мене ще ні про із йому тепер коли навіть ну чи вже або",
    de: "der die und in den von zu das mit sich des auf für ist im dem nicht ein eine als auch es an werden aus er hat dass sie nach wird bei einer um am sind noch wie einen so zum war haben nur oder",
    fr: "le la les de des et en un une du que qui dans est pour pas sur au avec ce il elle sont mais ou nous vous ils par plus se son sa",
    es: "el la los las de que y en un una por con no para es al lo como más pero sus le ya o este sí porque esta entre cuando muy sin sobre también me hasta hay donde quien desde todo nos",
    it: "il lo la gli le di che e un una per non con del della sono come anche mais più ma nel al dei delle da se ci si ha sono",
    pt: "o a os as de que e do da em um uma para com não por mais como mas ao se na no dos das se foi ser tem quando muito também",
    pl: "i w na z do nie że się to jest o jak co ale za od po tak tylko jego jej ich by dla przez są być może",
    tr: "ve bir bu da de için ile değil ne çok daha gibi ama var yok olan sonra kadar en her şey ben sen o biz siz onlar",
    kk: "және бір бұл мен үшін емес не көп оның бар жоқ сияқты бірақ соңғы дейін әр нәрсе біз сіз олар ол",
    // Extra languages without built-in morphological hints: stop words are
    // enough to offer translation when <html lang> is missing.
    vi: "và là của có không được cho một những các người trong này khi với để đã sẽ từ cũng như nhưng hay thì ở ra vào lên nếu mà rất nhưng",
    nl: "de het een van en in is op dat zijn voor met niet aan er ook maar door om bij uit naar wie wat hoe als nog dan zij",
    id: "yang dan di ke dari ini itu dengan untuk tidak akan pada dalam adalah sebagai juga oleh karena sudah bisa seperti atau",
    fa: "و در به از که این را با است برای آن یک می شود بود هم تا یا هم نه چه بر",
    hi: "के है और में की को से पर यह है कि एक भी नहीं होता जा रहा कर किया लिए साथ तो",
    th: "และ ใน ของ ที่ เป็น การ ได้ ไม่ มี กับ ให้ ว่า จะ จาก นี้ นั้น ขึ้น ลง",
    sv: "och att det som en på för med av den till är inte om sig men från har de var ett kan",
    cs: "a se je v na že to s z do jako ale pro jeho jsou byl která které který tak když",
    ro: "și în de la că cu pe nu este pentru din se o un mai sunt care ce",
    el: "και το η σε της των που με για από να δεν είναι μια ένα ως",
    hu: "és a az hogy nem is egy van meg de ez mint csak még el ki fel",
    da: "og det at en den til er som på med af for ikke har de var han hun"
  };

  function guessLang(text) {
    var sample = String(text || "").toLowerCase().slice(0, 6000);
    if (!sample || sample.length < 12) return "";
    // Non-Latin scripts are easy to spot.
    var counts = { cyr: 0, lat: 0, han: 0, kana: 0, hangul: 0, arab: 0 };
    for (var i = 0; i < sample.length; i++) {
      var c = sample.charCodeAt(i);
      if (c >= 0x0400 && c <= 0x04ff) counts.cyr++;
      else if (c >= 0x0041 && c <= 0x007a) counts.lat++;
      else if (c >= 0x4e00 && c <= 0x9fff) counts.han++;
      else if ((c >= 0x3040 && c <= 0x30ff)) counts.kana++;
      else if (c >= 0xac00 && c <= 0xd7af) counts.hangul++;
      else if (c >= 0x0600 && c <= 0x06ff) counts.arab++;
    }
    var total = counts.cyr + counts.lat + counts.han + counts.kana + counts.hangul + counts.arab;
    if (!total) return "";
    if (counts.kana / total > 0.05) return "ja";
    if (counts.hangul / total > 0.05) return "ko";
    if (counts.han / total > 0.3) return "zh";
    // Arabic script covers both Arabic and Persian. Score the stop words first
    // so Persian isn't mislabeled "ar"; only then fall back to "ar".
    var arabicScript = counts.arab / total > 0.4;

    var tokens = sample.replace(/[^\p{L}\s]+/gu, " ").split(/\s+/);
    var set = Object.create(null);
    for (var t = 0; t < tokens.length; t++) if (tokens[t]) set[tokens[t]] = true;

    var best = "";
    var bestScore = 0;
    Object.keys(STOP_WORDS).forEach(function (lang) {
      var words = STOP_WORDS[lang].split(" ");
      var score = 0;
      for (var w = 0; w < words.length; w++) if (set[words[w]]) score++;
      if (score > bestScore) {
        bestScore = score;
        best = lang;
      }
    });
    if (bestScore < 2) {
      // Script fallback: Cyrillic without a strong hit is likely Russian;
      // Arabic script without a hit is Arabic.
      if (counts.cyr / total > 0.5) return "ru";
      if (arabicScript) return "ar";
      return "";
    }
    return best;
  }

  function hostOf(url) {
    try {
      return new URL(url).hostname.replace(/^www\./, "");
    } catch (e) {
      return "";
    }
  }

  // Normalize a blocked-sites entry: trim, lowercase, drop the scheme / path /
  // port and a leading "*." or "." wildcard. "https://*.Example.com/x" ->
  // "example.com".
  function normalizeSite(site) {
    var s = String(site || "").trim().toLowerCase();
    if (!s) return "";
    s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, ""); // scheme
    s = s.split(/[/?#]/)[0]; // path / query / hash
    s = s.replace(/^[^@]*@/, ""); // userinfo
    s = s.split(":")[0]; // port
    s = s.replace(/^\*?\.+/, ""); // *.example.com / .example.com -> example.com
    s = s.replace(/^www\./, ""); // www.example.com -> example.com
    s = s.replace(/\.+$/, "");
    return s;
  }

  // A blocked entry always covers the domain itself and its subdomains (and the
  // UI says so), so "example.com" and "*.example.com" behave the same; the
  // wildcard is accepted for explicitness.
  function isBlocked(host, blockedSites) {
    if (!host || !blockedSites || !blockedSites.length) return false;
    host = String(host).toLowerCase().replace(/^www\./, "");
    for (var i = 0; i < blockedSites.length; i++) {
      var b = normalizeSite(blockedSites[i]).replace(/^www\./, "");
      if (!b) continue;
      if (host === b || host.endsWith("." + b)) return true;
    }
    return false;
  }

  root.KyumiUtil = {
    LANGS: LANGS,
    TARGET_LANGS: TARGET_LANGS,
    SOURCE_LANGS: SOURCE_LANGS,
    STOP_WORDS: STOP_WORDS,
    langName: langName,
    normalizeLang: normalizeLang,
    isSupportedLang: isSupportedLang,
    guessLang: guessLang,
    hostOf: hostOf,
    normalizeSite: normalizeSite,
    isBlocked: isBlocked
  };
})(typeof self !== "undefined" ? self : this);
