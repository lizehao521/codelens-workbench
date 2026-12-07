function slugify(str) {
  if (typeof str !== 'string') throw new TypeError('slugify expects a string');

  // Accent folding map (common Latin accents)
  var accentMap = {
    'à': 'a', 'á': 'a', 'â': 'a', 'ã': 'a', 'ä': 'a', 'å': 'a', 'ā': 'a',
    'è': 'e', 'é': 'e', 'ê': 'e', 'ë': 'e', 'ē': 'e', 'ė': 'e', 'ę': 'e',
    'ì': 'i', 'í': 'i', 'î': 'i', 'ï': 'i', 'ī': 'i', 'į': 'i',
    'ò': 'o', 'ó': 'o', 'ô': 'o', 'õ': 'o', 'ö': 'o', 'ø': 'o', 'ō': 'o', 'ő': 'o',
    'ù': 'u', 'ú': 'u', 'û': 'u', 'ü': 'u', 'ū': 'u', 'ů': 'u', 'ű': 'u',
    'ç': 'c', 'ć': 'c', 'č': 'c', 'ĉ': 'c',
    'ñ': 'n', 'ń': 'n', 'ň': 'n',
    'ś': 's', 'š': 's', 'ß': 'ss',
    'ž': 'z', 'ź': 'z', 'ż': 'z',
    'ý': 'y', 'ÿ': 'y',
    'đ': 'd', 'ł': 'l',
    'ğ': 'g',
    // uppercase
    'À': 'a', 'Á': 'a', 'Â': 'a', 'Ã': 'a', 'Ä': 'a', 'Å': 'a', 'Ā': 'a',
    'È': 'e', 'É': 'e', 'Ê': 'e', 'Ë': 'e', 'Ē': 'e', 'Ė': 'e', 'Ę': 'e',
    'Ì': 'i', 'Í': 'i', 'Î': 'i', 'Ï': 'i', 'Ī': 'i', 'Į': 'i',
    'Ò': 'o', 'Ó': 'o', 'Ô': 'o', 'Õ': 'o', 'Ö': 'o', 'Ø': 'o', 'Ō': 'o', 'Ő': 'o',
    'Ù': 'u', 'Ú': 'u', 'Û': 'u', 'Ü': 'u', 'Ū': 'u', 'Ů': 'u', 'Ű': 'u',
    'Ç': 'c', 'Ć': 'c', 'Č': 'c', 'Ĉ': 'c',
    'Ñ': 'n', 'Ń': 'n', 'Ň': 'n',
    'Ś': 's', 'Š': 's',
    'Ž': 'z', 'Ź': 'z', 'Ż': 'z',
    'Ý': 'y',
    'Đ': 'd', 'Ł': 'l',
    'Ğ': 'g',
  };

  // Step 1: Fold accents
  var folded = '';
  for (var i = 0; i < str.length; i++) {
    var ch = str[i];
    folded += accentMap[ch] || ch;
  }

  // Step 2: Convert to lowercase, replace non-alphanumeric with hyphen, trim hyphens
  return folded
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

module.exports = { slugify };