export interface FilterResult {
  maskedText: string;
  hadMasked: boolean;
}

const ENGLISH_PROFANITY = [
  'fuck',
  'fucking',
  'fucker',
  'motherfucker',
  'bitch',
  'bitches',
  'asshole',
  'bastard',
  'slut',
  'whore',
  'dick',
  'pussy',
  'cunt',
  'cock',
  'faggot',
  'retard',
  'nigger',
  'nigga',
];

const BANGLISH_PROFANITY = [
  'madarchod',
  'maaderchod',
  'behenchod',
  'banchod',
  'bokachoda',
  'choda',
  'chodna',
  'chudi',
  'chutiya',
  'khanki',
  'khankir',
  'magi',
  'magir',
  'harami',
  'haramjada',
  'kuttar',
  'shala',
  'shalar',
  'bara',
  'baler',
  'gud',
  'voda',
  'chod',
];

const BANGLA_PROFANITY = [
  'খানকি',
  'খানকির',
  'মাগি',
  'মাগির',
  'বোকাচোদা',
  'মাদারচোদ',
  'বাইনচোদ',
  'চোদা',
  'চুদ',
  'হারামি',
  'হারামজাদা',
  'কুত্তার',
  'বাড়া',
  'ভোদা',
];

const ASCII_PROFANITY_REGEX = new RegExp(
  `\\b(?:${[...ENGLISH_PROFANITY, ...BANGLISH_PROFANITY].join('|')})\\b`,
  'gi'
);

const BANGLA_PROFANITY_REGEX = new RegExp(
  `(?:^|[\\s.,!?।])(?:${BANGLA_PROFANITY.join('|')})(?=$|[\\s.,!?।])`,
  'g'
);

// Matches Bangladeshi numbers in ASCII (017..., +880 17...) and Bangla digits (০১৭..., +৮৮০ ১৭...)
const BD_PHONE_REGEX =
  /(?:\+?[\s.-]*[8৮]{2}[\s.-]*)?(?:[0০][\s.-]*)?[1১][3-9৩-৯](?:[\s.-]*[0-9০-৯]){8}/g;

// Matches general phone numbers with 8+ digits (ASCII or Bangla) separated by spaces/dashes/dots
const GENERAL_PHONE_REGEX =
  /(?<![a-zA-Z0-9০-৯])(?:\+?[0-9০-৯]{1,3}[\s.-]?)?(?:\([0-9০-৯]{2,4}\)[\s.-]?)?(?:[0-9০-৯][\s.-]?){7,14}[0-9০-৯](?![a-zA-Z0-9০-৯])/g;

const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;

const OBFUSCATED_EMAIL_REGEX =
  /\b[a-zA-Z0-9._%+-]+\s*(?:\[at\]|\(at\)|\bat\b)\s*[a-zA-Z0-9.-]+\s*(?:\[dot\]|\(dot\)|\bdot\b)\s*[a-zA-Z]{2,}\b/gi;

const URL_PROTOCOL_REGEX = /https?:\/\/[^\s<>"{}|\\^`[\]]+/gi;
const URL_WWW_REGEX = /\bwww\.[^\s<>"{}|\\^`[\]]+/gi;
const DOMAIN_LINK_REGEX =
  /\b(?:[a-zA-Z0-9-]+\.)+(?:com|net|org|edu|gov|bd|io|me|co|info|xyz|app|dev|gg|ly|tv|uk|us)(?:\/[^\s<>"{}|\\^`[\]]*)?\b/gi;

const SOCIAL_HANDLE_REGEX = /(^|\s)(@[a-zA-Z0-9_.]{2,32})\b/g;

export function sanitizeRawText(input: string): string {
  return input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, 1000);
}

export function maskSensitiveContent(rawInput: string): FilterResult {
  const cleaned = sanitizeRawText(rawInput);
  if (!cleaned) {
    return { maskedText: '', hadMasked: false };
  }

  let text = cleaned;
  let hadMasked = false;

  const replaceWithMask = (regex: RegExp) => {
    text = text.replace(regex, () => {
      hadMasked = true;
      return '***';
    });
  };

  // 1. Emails first (before @handle or domain regex partially touches them)
  replaceWithMask(EMAIL_REGEX);
  replaceWithMask(OBFUSCATED_EMAIL_REGEX);

  // 2. URLs and social links/handles
  replaceWithMask(URL_PROTOCOL_REGEX);
  replaceWithMask(URL_WWW_REGEX);
  replaceWithMask(DOMAIN_LINK_REGEX);

  text = text.replace(SOCIAL_HANDLE_REGEX, (_match, leading: string) => {
    hadMasked = true;
    return `${leading}***`;
  });

  // 3. Phone numbers (Bangladeshi ASCII + Bangla digits, then general 8+ digit phone sequences)
  replaceWithMask(BD_PHONE_REGEX);
  replaceWithMask(GENERAL_PHONE_REGEX);

  // 4. Profanity / abusive words
  replaceWithMask(ASCII_PROFANITY_REGEX);

  text = text.replace(BANGLA_PROFANITY_REGEX, (match) => {
    hadMasked = true;
    const leading = /^[\s.,!?।]/.test(match) ? match[0] : '';
    return `${leading}***`;
  });

  return {
    maskedText: text,
    hadMasked,
  };
}
