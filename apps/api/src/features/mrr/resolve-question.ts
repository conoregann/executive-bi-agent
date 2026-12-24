import {
  previousMonthOf,
  resolveQuestionResponseSchema,
  type InvestigationOptions,
  type ModelReading,
  type QuestionFollowUp,
  type QuestionResolution,
  type ResolvedQuestion,
} from '@executive-bi/schemas';

type Options = Pick<InvestigationOptions, 'customers' | 'months'>;
type Customer = Options['customers'][number];

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const MONTH_NAME =
  '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const CUSTOMERS = '(?:customers|accounts|clients)';
const MAX_CHOICES = 5;
const MAX_CUSTOMERS = 50;

/** Metrics people ask for that this product does not calculate. */
const OTHER_METRICS: readonly (readonly [string, RegExp])[] = [
  ['ARR', /\b(?:arr|annual(?:ly)? recurring revenue)\b/giu],
  [
    'Retention',
    /\b(?:nrr|grr|(?:(?:net|gross) )?(?:revenue |dollar )?retention)\b/giu,
  ],
  [
    'MRR churn rate',
    /\b(?:mrr|(?:recurring )?revenue|gross|net) churn(?: rate)?\b/giu,
  ],
  [
    'The number of active customers',
    /\b(?:active customers|customer count|number of customers|how many customers (?:do|did) we have)\b/giu,
  ],
  ['Acquisition cost', /\b(?:cac|(?:customer )?acquisition costs?)\b/giu],
  ['Lifetime value', /\b(?:ltv|clv|(?:customer )?lifetime value)\b/giu],
  ['Conversion', /\b(?:(?:trial )?conversions?(?: rate)?|trials?)\b/giu],
  ['Revenue per customer', /\b(?:arpu|arpa|revenue per \w+)\b/giu],
  ['Profit', /\b(?:profits?|profitability|margins?|ebitda|costs?)\b/giu],
  ['Sales', /\b(?:sales|bookings|pipeline)\b/giu],
];

/** Words that ask for nothing beyond what the reader has already found. */
const PLAIN_WORDS = new Set(
  `a about account accounts affect affected all and any are at be because
    been behind between biggest break breakdown broken by can cause caused
    change changed changes client clients come compare compared comparison
    contribute contributed could customer customers decline declined declining
    decrease decreased did do does down drive driven driver drivers drop
    dropped drove due during each every explain explains fall fallen falling
    fell find for from gain gained gains get give go going grew grow growth
    had happen happened has have help how i impact in increase increased is it
    largest lead led less like lose losing loss losses lost lower matter me
    month monthly most move moved much my of on or our overall paid part pay paying
    percent percentage play played please rate reason reasons reduce reduced
    rise risen rose share should show shrank shrink so tell than that the
    their there they this to total up us versus vs was we went were what whats
    when where which who whose why with would you`.split(/\s+/u),
);

const DIRECTION =
  /\b(?:rise|rose|risen|increased?|fall|fell|fallen|drop(?:ped)?|decreased?|changed?|grew)\b/iu;

/** Words that narrow, exclude, or state a figure. No model may set them aside. */
const BINDING =
  /[\d€$£%*;<>=]|\b(?:except|excluding|exclude|without|not|no|but|other|only|above|below|over|under|since|until|before|after|between|will|if|top|first|second)\b|n't\b/iu;

type Reading = {
  resolution: QuestionResolution;
  /**
   * The question for a model to read, without customer names. Only present when
   * the rules met words that they do not know.
   */
  forModel?: string;
};

/** Reads a question with the fixed rules alone. */
export function resolveQuestion(
  input: string,
  options: Options,
  now = new Date(),
) {
  return readQuestion(input, options, now).resolution;
}

/**
 * Reads a question into a request. Every word must be understood: what cannot be
 * used is named, with questions that can be asked instead. Nothing runs here.
 * A `suggested` topic replaces the words the rules do not know, and no others.
 */
export function readQuestion(
  input: string,
  { customers, months }: Options,
  now = new Date(),
  suggested?: Exclude<ModelReading['topic'], 'none'>,
): Reading {
  const question = input.trim();
  let rest = question.replace(/[’‘]/gu, "'");
  /** Removes what a pattern matches, so that only unread words remain. */
  const take = (pattern: RegExp): string[] => {
    const found: string[] = [];
    rest = rest.replace(pattern, (text) => {
      found.push(text);
      return ' ~ ';
    });
    return found;
  };
  const has = (pattern: RegExp) => take(pattern).length > 0;

  const named = takeCustomers(customers, take, question);
  const masked = rest.replaceAll(' ~ ', '[customer]');
  const otherMetric = OTHER_METRICS.filter(([, pattern]) => has(pattern))[0];

  // Topics. Leaving comes first, because “customers churned” is not the rate.
  const why = /\b(?:why|reasons?|causes?|caused|explain)\b/iu.test(rest);
  const count =
    /\b(?:how many|(?:what|which) (?:share|percentage|percent|proportion)|rate)\b/iu.test(
      rest,
    );
  take(/\b(?:how many|proportion)\b/giu);
  // “Did [customer] churn” is about leaving, unless it asks how churn moved.
  // Losing a customer is leaving too, but losing something from one is not.
  const customerLeft =
    (!DIRECTION.test(question) &&
      has(/\bdid\s+~(?:[\s,]+(?:and\s+)?~)*\s+churn\b(?! rate)/giu)) ||
    has(/\b(?:lose|lost|losing)\s+~/giu);
  const left = has(
    new RegExp(
      `\\b(?:leave|left|leaving|cancel(?:s|led|ed|ling|lations?)?|churned|quit|downgraded?|${CUSTOMERS} churn|(?:lose|lost|losing) (?:\\w+ )?${CUSTOMERS}|${CUSTOMERS} (?:did |have |has )?(?:we )?(?:lose|lost)|pa(?:y|id) less)\\b`,
      'giu',
    ),
  );
  const leaving = customerLeft || left;
  const churn = has(/\b(?:customer )?churn(?: rate)?\b/giu);
  const mrr = has(/\b(?:mrr|(?:monthly )?recurring revenue)\b/giu);
  const revenue = has(/\brevenues?\b/giu);
  const usage = has(
    /\b(?:(?:customer )?support(?: (?:tickets?|escalations?|issues?))?|escalations?|(?:product )?usage|use the product)\b/giu,
  );
  const pricing = has(/\b(?:pric(?:e|es|ing))\b/giu);
  const country = has(/\b(?:country|countries)\b/giu);
  const segment = has(/\bsegments?\b/giu);
  const dimension = take(
    /\b(?:plans?|tiers?|regions?|industry|industries|sectors?|company sizes?)\b/giu,
  )[0];
  const place = [
    ...take(/\b(?:UK|USA?|U\.S\.|U\.K\.)(?!\w)/gu),
    ...take(countryNames()),
  ];

  const period = readPeriod(take, now);
  const unknown = rest
    .split(/[^\p{L}\p{N}_€$%&'.*/-]+/u)
    .map((word) => word.replace(/^[.'-]+|[.'-]+$/gu, ''))
    .filter(
      (word) => word && word !== 's' && !PLAIN_WORDS.has(word.toLowerCase()),
    );
  // A capital inside a question is probably a name, which only the reader can
  // confirm: setting it aside would answer for every customer instead.
  const mayHoldName = unknown.some(
    (word) => /^\p{Lu}/u.test(word) && !question.startsWith(word),
  );
  const unread = suggested ? [] : unknown;

  const available = months.filter((item) => item.available);
  const latest = available.at(-1)?.month;
  /** The month to offer: the one asked about, where that is possible. */
  const offered =
    (
      available.find(({ month }) => month === period.month) ??
      available
        .filter(({ month }) => period.names.at(-1) === monthIndex(month))
        .at(-1)
    )?.month ?? latest;
  /** Writes a question this function reads back as exactly this request. */
  const ask = (
    topic: QuestionFollowUp | undefined,
    month = offered,
    scope: readonly Customer[] = named,
  ) => (month ? [phrase(topic, month, scope)] : []);
  const refuse = (
    status: 'clarification_required' | 'unsupported',
    message: string,
    choices: readonly string[],
  ): Reading => ({
    resolution: resolveQuestionResponseSchema.parse({
      status,
      message,
      choices: [...new Set(choices)]
        .filter((choice) => choice.length <= 1000)
        .slice(0, MAX_CHOICES),
    }),
  });

  if (otherMetric)
    return refuse(
      'unsupported',
      `${otherMetric[0]} is not available. You can ask about MRR or customer churn.`,
      [...ask(undefined), ...ask(CHURN)],
    );
  const topics: QuestionFollowUp[] = [
    ...(country ? [COUNTRY] : []),
    ...(usage ? [USAGE] : []),
    ...(pricing ? [PRICING] : []),
  ];
  // Reasons already concern the customers who left or paid less.
  if (!usage && !pricing) {
    if (leaving && why) topics.push(LOSSES);
    else if (churn || (leaving && (count || country))) topics.push(CHURN);
  } else if ((churn || leaving) && count) {
    topics.push(CHURN);
  }
  const asksWhyChurnChanged =
    churn && !mrr && topics[0] === CHURN && (why || DIRECTION.test(question));
  const forModel =
    suggested ||
    mayHoldName ||
    asksWhyChurnChanged ||
    BINDING.test(unknown.join(' '))
      ? {}
      : { forModel: masked };
  if (suggested) {
    const chosen = topicOf(suggested);
    topics.splice(0, topics.length, ...(chosen ? [chosen] : []));
  }
  // A named customer's change can only be in MRR, which the reading then shows.
  const customerChanged =
    named.length > 0 &&
    (DIRECTION.test(question) || /\b(?:gain|lose|lost)\b/iu.test(question));
  const known =
    suggested !== undefined ||
    customerChanged ||
    topics.length > 0 ||
    [leaving, mrr, revenue, segment].includes(true) ||
    dimension !== undefined ||
    place.length > 0;
  if (!known)
    return {
      ...refuse(
        'unsupported',
        'This question names no available metric. You can ask about MRR or customer churn.',
        [...ask(undefined), ...ask(CHURN)],
      ),
      ...forModel,
    };
  const [topic] = topics;

  if (unread.length > 0) {
    // A shortened name could be anyone's, so it is never guessed.
    const similar = customers.filter(({ customerName }) =>
      unread.some((word) => isShortFor(word, customerName)),
    );
    const choices = similar.flatMap((customer) =>
      ask(topic, undefined, [...named, customer]),
    );
    if (
      unread.every((word) =>
        similar.some(({ customerName }) => isShortFor(word, customerName)),
      )
    )
      return refuse(
        'clarification_required',
        similar.length > 1
          ? 'Which customer do you mean? Several names match, so use the full name.'
          : 'Which customer do you mean?',
        choices,
      );
    const text = unread.join(' ');
    // Leaving someone out is the opposite of asking about them.
    const excludes = /\b(?:except|excluding|exclude|without|not|but|other)\b/iu;
    return {
      ...refuse(
        'unsupported',
        `This part of the question cannot be used: “${text.length > 80 ? `${text.slice(0, 80)}…` : text}”.`,
        choices.length > 0
          ? choices
          : ask(topic, undefined, excludes.test(text) ? [] : named),
      ),
      ...forModel,
    };
  }
  if (place.length > 0)
    return refuse(
      'unsupported',
      `An investigation cannot be limited to one country (${place[0]}). It can compare all of them.`,
      ask(COUNTRY),
    );
  if (dimension)
    return refuse(
      'unsupported',
      `Changes cannot be broken down by ${dimension.toLowerCase()}, only by country.`,
      [...ask(COUNTRY), ...ask(undefined)],
    );
  if (segment)
    return refuse(
      'clarification_required',
      'Which kind of segment do you mean? Changes can be broken down by country or by customer.',
      [...ask(COUNTRY), ...ask(undefined)],
    );
  if (topics.length > 1)
    return refuse(
      'clarification_required',
      'Which of these do you want to know first? One question covers one of them.',
      topics.flatMap((item) => ask(item)),
    );
  if (asksWhyChurnChanged)
    return refuse(
      'unsupported',
      'Customer churn is available for a month, but not how or why it changed.',
      [...ask(CHURN), ...ask(LOSSES)],
    );
  if (revenue && !mrr && topic === undefined && !leaving)
    return refuse(
      'clarification_required',
      'Do you mean monthly recurring revenue (MRR)? Total revenue is not available.',
      ask(undefined),
    );
  if (named.length > MAX_CUSTOMERS)
    return refuse(
      'unsupported',
      `An investigation covers at most ${MAX_CUSTOMERS} named customers.`,
      ask(topic, undefined, []),
    );

  if (period.unsupported) {
    const inPeriod = available.filter(({ month }) =>
      period.choices.includes(month),
    );
    return refuse(
      'unsupported',
      'An investigation covers one month, compared with the month before.',
      inPeriod.length > 0
        ? inPeriod.reverse().flatMap(({ month }) => ask(topic, month))
        : ask(topic),
    );
  }
  if (period.names.length > 0) {
    // The other months named must be the one each is compared with.
    const matches = available.filter(
      ({ month }) =>
        period.names.includes(monthIndex(month)) &&
        period.names.every((index) =>
          [month, previousMonthOf(month)].some(
            (item) => monthIndex(item) === index,
          ),
        ),
    );
    const name = MONTHS[period.names.at(-1)!]!;
    return refuse(
      'clarification_required',
      `Which year do you mean for ${name}?`,
      matches.reverse().flatMap(({ month }) => ask(topic, month)),
    );
  }
  if (period.month === undefined)
    return refuse(
      'clarification_required',
      'Which month do you mean? Include the year, for example August 2026.',
      available
        .slice(-3)
        .reverse()
        .flatMap(({ month }) => ask(topic, month)),
    );
  if (!available.some(({ month }) => month === period.month))
    return refuse(
      'clarification_required',
      `There is not enough data for ${monthLabel(period.month)}. ${latest ? `The latest month available is ${monthLabel(latest)}.` : 'No month is available.'}`,
      ask(topic, latest),
    );
  return {
    resolution: resolveQuestionResponseSchema.parse({
      status: 'resolved',
      question,
      metric: 'mrr',
      month: period.month,
      comparison: 'previous_period',
      responseMode: 'investigation',
      customerIds: named.map(({ customerId }) => customerId),
      ...(topic ? { followUp: topic } : {}),
      readBy: suggested ? 'model' : 'rules',
      ...(suggested && unknown.length > 0
        ? { unknownWords: unknown.join(' ') }
        : {}),
    } satisfies ResolvedQuestion),
  };
}

/** What each topic a model may choose stands for. It decides nothing else. */
const topicOf = (topic: Exclude<ModelReading['topic'], 'none'>) =>
  ({
    change: undefined,
    churn: CHURN,
    countries: COUNTRY,
    reasons: LOSSES,
    support: USAGE,
    pricing: PRICING,
  })[topic];

const isShortFor = (word: string, customerName: string) =>
  word.length > 2 &&
  customerName.split(' ')[0]!.toLowerCase() === word.toLowerCase();

const COUNTRY = { kind: 'mrr_country_follow_up' } as const;
const CHURN = { kind: 'customer_churn_follow_up' } as const;
const LOSSES = {
  kind: 'mrr_cross_source',
  question: 'Investigate revenue losses across sources',
} as const;
const USAGE = {
  kind: 'mrr_cross_source',
  question: 'Did those accounts have support escalations or declining usage?',
} as const;
const PRICING = {
  kind: 'mrr_cross_source',
  question: 'What evidence supports a pricing-related explanation?',
} as const;

function phrase(
  topic: QuestionFollowUp | undefined,
  month: string,
  scope: readonly Customer[],
) {
  const start =
    topic === undefined
      ? 'Why did MRR change'
      : topic === COUNTRY
        ? 'Which countries did the MRR change come from'
        : topic === CHURN
          ? 'What was customer churn'
          : topic === USAGE
            ? 'Did support or usage play a part in lost MRR'
            : topic === PRICING
              ? 'Did pricing play a part in lost MRR'
              : 'Why did customers leave or pay less';
  const names = scope.map(({ customerName }) => customerName).join(' and ');
  return `${start} in ${monthLabel(month)}${names && ` for ${names}`}?`;
}

/** Finds customers by full name or ID, among those the user may see. */
function takeCustomers(
  customers: readonly Customer[],
  take: (pattern: RegExp) => string[],
  question: string,
) {
  const text = question.toLowerCase();
  return (
    customers
      .filter(({ customerId, customerName }) =>
        [customerId, customerName].some((name) =>
          text.includes(name.toLowerCase()),
        ),
      )
      // A longer name can contain a shorter one.
      .sort((a, b) => b.customerName.length - a.customerName.length)
      .filter(
        ({ customerId, customerName }) =>
          take(
            new RegExp(
              `(?<![\\p{L}\\p{N}_])(?:${[customerName, customerId].map(escape).join('|')})(?![\\p{L}\\p{N}_])`,
              'giu',
            ),
          ).length > 0,
      )
  );
}

const escape = (text: string) => text.replace(/[$()*+.?[\\\]^{|}/]/gu, '\\$&');

/** The month asked about, and anything that makes it unclear or unsupported. */
function readPeriod(take: (pattern: RegExp) => string[], now: Date) {
  const inMonths = (offset: number) =>
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1))
      .toISOString()
      .slice(0, 10);
  const nameIndex = (text: string) =>
    MONTHS.findIndex((name) =>
      name.toLowerCase().startsWith(text.slice(0, 3).toLowerCase()),
    );
  const dated: string[] = [];
  const add = (year: string, month: number) =>
    dated.push(`${year}-${String(month).padStart(2, '0')}-01`);
  const quarters = take(/\bq[1-4](?:,? (?:of )?\d{4})?\b/giu);
  for (const text of take(
    new RegExp(`\\b${MONTH_NAME}\\.?,?(?: of)? \\d{4}\\b`, 'giu'),
  ))
    add(text.slice(-4), nameIndex(text) + 1);
  for (const text of take(/\b\d{4}-\d{2}(?:-01)?(?![\d-])/gu))
    add(text.slice(0, 4), Number(text.slice(5, 7)));
  for (const text of take(/\b\d{1,2}\/\d{4}\b/gu))
    add(text.slice(-4), Number(text.split('/')[0]));
  // “may” is also a verb, so without a year it needs its capital.
  const names = [
    ...take(new RegExp(`\\b(?!may\\b)${MONTH_NAME}\\b`, 'giu')),
    ...take(/\bMay\b/gu),
  ].map(nameIndex);
  if (take(/\blast month(?:'s)?\b/giu).length > 0) dated.push(inMonths(-1));
  if (take(/\bthis month(?:'s)?\b/giu).length > 0) dated.push(inMonths(0));
  take(/\b(?:the )?(?:previous month|prior month|month before(?! last))\b/giu);
  // Not a month, so the month is asked for.
  take(/\b(?:yesterday|today|recently|lately|(?:last|this) week)\b/giu);
  const other = take(
    /\b(?:(?:last|this|next|previous|per|a) (?:year|quarter)|year[- ](?:over|on)[- ]year|yoy|quarterly|yearly|annually|quarters?|years?|20\d{2})\b/giu,
  );

  const valid = dated.filter((month) => /-(?:0[1-9]|1[0-2])-/u.test(month));
  const month = [...valid].sort().at(-1);
  const others = month
    ? [
        ...valid,
        // Beside a dated month, a name means its latest occurrence.
        ...names.map((index) => latestBefore(month, index)),
      ].filter((item) => item !== month && item !== previousMonthOf(month))
    : [];
  return {
    month,
    names: month ? [] : names,
    unsupported: quarters.length + other.length + others.length > 0,
    choices: quarters.flatMap((text) => {
      const year = /\d{4}/u.exec(text)?.[0];
      const last = Number(text[1]) * 3;
      return year
        ? [last, last - 1, last - 2].map(
            (item) => `${year}-${String(item).padStart(2, '0')}-01`,
          )
        : [];
    }),
  };
}

const monthIndex = (month: string) => Number(month.slice(5, 7)) - 1;
const monthLabel = (month: string) =>
  `${MONTHS[monthIndex(month)]} ${month.slice(0, 4)}`;

/** The latest month with this name that is not after `month`. */
function latestBefore(month: string, index: number) {
  const year = Number(month.slice(0, 4)) - (index > monthIndex(month) ? 1 : 0);
  return `${year}-${String(index + 1).padStart(2, '0')}-01`;
}

let countries: RegExp | undefined;
/** Matches the English name of any country. */
function countryNames() {
  if (countries) return countries;
  const names = new Intl.DisplayNames('en', {
    type: 'region',
    fallback: 'none',
  });
  const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
  const all = letters
    .flatMap((a) => letters.map((b) => names.of(a + b)))
    .filter((name) => name !== undefined);
  return (countries = new RegExp(
    `\\b(?:${all.map(escape).join('|')})(?!\\p{L})`,
    'giu',
  ));
}
