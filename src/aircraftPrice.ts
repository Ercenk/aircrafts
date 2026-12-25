interface PriceRule {
  pattern: RegExp;
  priceUsd: number;
}

const PRICE_RULES: PriceRule[] = [
  { pattern: /\bB38M\b|737\s*(?:MAX\s*)?8\b|737-8\s*MAX\b/, priceUsd: 121_600_000 },
  { pattern: /\bB39M\b|737\s*(?:MAX\s*)?9\b|737-9\s*MAX\b/, priceUsd: 128_900_000 },
  { pattern: /\bB739\b|737NG\s*9(?:00|32)|737-9(?:00|32)/, priceUsd: 112_600_000 },
  { pattern: /\bB738\b|737NG\s*8(?:00)?|737-800/, priceUsd: 106_100_000 },
  { pattern: /\bB737\b|737-700/, priceUsd: 89_100_000 },
  { pattern: /\bA21N\b|A321NEO/, priceUsd: 129_500_000 },
  { pattern: /\bA20N\b|A320NEO/, priceUsd: 110_600_000 },
  { pattern: /\bA321\b/, priceUsd: 118_300_000 },
  { pattern: /\bA320\b/, priceUsd: 101_000_000 },
  { pattern: /\bA319\b/, priceUsd: 101_500_000 },
  { pattern: /\bB77W\b|777-300ER/, priceUsd: 375_500_000 },
  { pattern: /\bB772\b|777-200ER/, priceUsd: 346_900_000 },
  { pattern: /\bB789\b|787-9\b/, priceUsd: 292_500_000 },
  { pattern: /\bB788\b|787-8\b/, priceUsd: 248_300_000 },
  { pattern: /\bA35K\b|A350-1000/, priceUsd: 366_500_000 },
  { pattern: /\bA359\b|A350-900/, priceUsd: 317_400_000 },
  { pattern: /\bE75[LS]\b|E175\b/, priceUsd: 53_000_000 },
  { pattern: /\bCRJ9\b|CRJ-900/, priceUsd: 51_000_000 },
  { pattern: /\bC750\b|CITATION\s+X\b/, priceUsd: 23_000_000 },
  { pattern: /\bHDJT\b|HA-420\b|HONDA\s*JET/, priceUsd: 7_000_000 },
  { pattern: /\bPC24\b|PC-24\b/, priceUsd: 11_000_000 },
  { pattern: /\bTBM9\b|TBM\s*(?:850|900|910|930|940|960)\b/, priceUsd: 5_000_000 },
  { pattern: /\bSR22T\b/, priceUsd: 1_200_000 },
  { pattern: /\bSR22\b/, priceUsd: 1_100_000 },
  { pattern: /\bC?172[RGSK]?\b|CESSNA\s+172\b/, priceUsd: 550_000 },
  { pattern: /\bPA28\b|PA-28\b/, priceUsd: 500_000 }
];

export const estimateAircraftPrice = (type: string | null): number | null => {
  if (!type) return null;
  const normalized = type.toUpperCase().replace(/[()_/]+/g, " ").replace(/\s+/g, " ").trim();
  return PRICE_RULES.find((rule) => rule.pattern.test(normalized))?.priceUsd ?? null;
};

export const formatEstimatedAircraftPrice = (priceUsd: number): string => {
  if (priceUsd >= 1_000_000) return `~$${Math.round(priceUsd / 1_000_000)}M new`;
  return `~$${Math.round(priceUsd / 1_000)}K new`;
};
