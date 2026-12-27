export const AUTH_AUTOCOMPLETE_REGEX =
  /\b(username|current-password|new-password|one-time-code)\b/i;

export const AUTH_CORE_REGEX =
  /\b(password|passcode|otp|2fa|mfa|verification.?code|login|log.?in|sign.?in|signin|username|user.?name|email)\b/i;

export const AUTH_PIN_REGEX = /\bpin\b/i;

export const PAYMENT_AUTOCOMPLETE_REGEX = /\b(cc-[a-z-]+|transaction-[a-z-]+)\b/i;

export const PAYMENT_REGEX =
  /\b(card.?number|credit.?card|debit|cvv|cvc|expir|billing|checkout|promo.?code|coupon|gift.?card|routing|iban)\b/i;

export const NEWSLETTER_REGEX =
  /\b(newsletter|subscribe|mailing.?list|updates.?via.?email|enter.?your.?email|sign.?up.?for)\b/i;

export const NEWSLETTER_FOOTER_REGEX =
  /\b(email|subscribe|newsletter|updates|mailing)\b/i;

export const COMMENT_REGEX =
  /\b(comment|reply|leave.?a.?reply|write.?a.?comment|review|feedback|your.?message|message|bio|description|notes)\b/i;

export const AI_PROMPT_STRONG_REGEX =
  /\b(ask anything|prompt|send a message|how can i help|ask ai|chat with)\b|\bmessage\s+(chatgpt|claude|ai|assistant|bot|copilot|gemini|perplexity)\b/i;

export const AI_PROMPT_ASK_REGEX = /\b(ask|chat)\b/i;

export const SEARCH_KEYWORDS_REGEX =
  /(?:^|[\s_\-./:,;!?…()[\]"'])(search|find|lookup|look.?up|query|buscar|rechercher|suche|cerca|pesquisar|zoek)(?=$|[\s_\-./:,;!?…()[\]"'])|search(?:box|bar|input|query|field)|検索|搜索|검색|поиск/i;

export const FILTER_KEYWORDS_REGEX =
  /\b(filter|narrow|refine|search list|filter by)\b/i;

export const SHORT_QUERY_ATTR_REGEX = /^(q|query|search|kw|keyword|keywords|term|s)$/i;

export const EXPLICIT_SEARCH_CONTEXT_REGEX =
  /(?:^|[\s_\-./:,;!?…()[\]"'])(search|find|lookup|look.?up|filter|buscar|rechercher|suche|cerca|pesquisar|zoek)(?=$|[\s_\-./:,;!?…()[\]"'])|検索|搜索|검색|поиск/i;
