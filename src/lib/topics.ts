// The labels a reader can look records up by. Why there is one for each policy area, and what
// an alias may be used for, is in docs/wiki/topics.md. Nothing here is about bills, because other
// kinds of record will get the same labels.

export interface Topic {
  /** Its part of the address, which must stay the same once it is published. */
  slug: string;
  label: string;
  /** The Library of Congress's policy area that it stands for, word for word. */
  policyArea: string;
  /**
   * Everyday words that find the topic in a search, in lower case. The start of a word finds it
   * too, so a plural in "s" covers the singular. They say nothing about any record.
   */
  aliases: string[];
}

/** In alphabetical order of their labels. */
export const topics: readonly Topic[] = [
  {
    slug: "animals",
    label: "Animals",
    policyArea: "Animals",
    aliases: ["animal cruelty", "cats", "dogs", "horses", "pets", "wildlife"],
  },
  {
    slug: "arts-culture-and-religion",
    label: "Arts, culture, and religion",
    policyArea: "Arts, Culture, Religion",
    aliases: ["churches", "libraries", "monuments", "museums", "music"],
  },
  {
    slug: "banking-and-finance",
    label: "Banking and finance",
    policyArea: "Finance and Financial Sector",
    aliases: [
      "banks",
      "credit cards",
      "crypto",
      "cryptocurrency",
      "currency",
      "financial",
      "investing",
      "loans",
      "stocks",
      "wall street",
    ],
  },
  {
    slug: "budget-and-the-economy",
    label: "Budget and the economy",
    policyArea: "Economics and Public Finance",
    aliases: [
      "appropriations",
      "debt",
      "deficit",
      "economics",
      "inflation",
      "national debt",
      "spending",
    ],
  },
  {
    slug: "business-and-commerce",
    label: "Business and commerce",
    policyArea: "Commerce",
    aliases: [
      "businesses",
      "companies",
      "consumers",
      "patents",
      "small businesses",
      "trademarks",
    ],
  },
  {
    slug: "civil-rights",
    label: "Civil rights and liberties",
    policyArea: "Civil Rights and Liberties, Minority Issues",
    aliases: [
      "discrimination",
      "free speech",
      "freedom of speech",
      "minorities",
      "minority",
      "privacy",
      "racism",
    ],
  },
  {
    slug: "congress",
    label: "Congress",
    policyArea: "Congress",
    aliases: [
      "congressional",
      "house of representatives",
      "representatives",
      "senate",
      "senators",
    ],
  },
  {
    slug: "courts-and-law",
    label: "Courts and law",
    policyArea: "Law",
    aliases: [
      "constitution",
      "judges",
      "lawsuits",
      "lawyers",
      "legal",
      "supreme court",
    ],
  },
  {
    slug: "crime-and-policing",
    label: "Crime and policing",
    policyArea: "Crime and Law Enforcement",
    aliases: [
      "criminals",
      "drug trafficking",
      "firearms",
      "guns",
      "law enforcement",
      "police",
      "prisons",
    ],
  },
  {
    slug: "disasters-and-emergencies",
    label: "Disasters and emergencies",
    policyArea: "Emergency Management",
    aliases: [
      "earthquakes",
      "emergency",
      "fema",
      "firefighters",
      "floods",
      "hurricanes",
      "wildfires",
    ],
  },
  {
    slug: "energy",
    label: "Energy",
    policyArea: "Energy",
    aliases: [
      "coal",
      "electricity",
      "gas",
      "gasoline",
      "nuclear power",
      "oil",
      "solar power",
      "wind power",
    ],
  },
  {
    slug: "environment",
    label: "Environment",
    policyArea: "Environmental Protection",
    aliases: [
      "air quality",
      "climate",
      "environmental",
      "epa",
      "pollution",
      "recycling",
    ],
  },
  {
    slug: "families",
    label: "Families",
    policyArea: "Families",
    aliases: [
      "adoption",
      "child care",
      "childcare",
      "children",
      "domestic violence",
      "family",
      "foster care",
      "marriage",
      "parents",
    ],
  },
  {
    slug: "farming-and-food",
    label: "Farming and food",
    policyArea: "Agriculture and Food",
    aliases: [
      "agriculture",
      "crops",
      "farmers",
      "farms",
      "food stamps",
      "groceries",
      "grocery",
      "snap",
    ],
  },
  {
    slug: "foreign-affairs",
    label: "Foreign affairs",
    policyArea: "International Affairs",
    aliases: [
      "ambassadors",
      "diplomacy",
      "embassy",
      "foreign aid",
      "foreign policy",
      "human rights",
      "international affairs",
      "sanctions",
      "treaties",
      "treaty",
    ],
  },
  {
    slug: "foreign-trade",
    label: "Foreign trade",
    policyArea: "Foreign Trade and International Finance",
    aliases: ["customs", "exports", "imports", "tariffs"],
  },
  {
    slug: "government-and-politics",
    label: "Government and politics",
    policyArea: "Government Operations and Politics",
    aliases: [
      "campaigns",
      "census",
      "elections",
      "federal agencies",
      "federal employees",
      "post office",
      "postal service",
      "voters",
      "voting",
    ],
  },
  {
    slug: "health-care",
    label: "Health care",
    policyArea: "Health",
    aliases: [
      "abortion",
      "doctors",
      "drugs",
      "hospitals",
      "insurance",
      "medicaid",
      "medical",
      "medicare",
      "medicines",
      "mental health",
      "nurses",
      "prescription drugs",
      "vaccines",
    ],
  },
  {
    slug: "history-and-social-sciences",
    label: "History and social sciences",
    policyArea: "Social Sciences and History",
    aliases: ["archaeology", "historic", "historical"],
  },
  {
    slug: "housing-and-communities",
    label: "Housing and communities",
    policyArea: "Housing and Community Development",
    aliases: [
      "community development",
      "homelessness",
      "homes",
      "landlords",
      "mortgages",
      "rent",
      "tenants",
    ],
  },
  {
    slug: "immigration",
    label: "Immigration",
    policyArea: "Immigration",
    aliases: [
      "asylum",
      "border",
      "citizenship",
      "deportation",
      "immigrants",
      "refugees",
      "visas",
    ],
  },
  {
    slug: "jobs-and-workers",
    label: "Jobs and workers",
    policyArea: "Labor and Employment",
    aliases: [
      "employees",
      "employers",
      "employment",
      "labor",
      "minimum wage",
      "overtime",
      "pensions",
      "unemployment",
      "unions",
      "wages",
    ],
  },
  {
    slug: "military-and-national-security",
    label: "Military and national security",
    policyArea: "Armed Forces and National Security",
    aliases: [
      "air force",
      "armed forces",
      "army",
      "defense",
      "marines",
      "navy",
      "pentagon",
      "soldiers",
      "terrorism",
      "troops",
      "veterans",
      "war",
      "weapons",
    ],
  },
  {
    slug: "native-americans",
    label: "Native Americans",
    policyArea: "Native Americans",
    aliases: ["alaska natives", "indians", "indigenous", "tribal", "tribes"],
  },
  {
    slug: "public-lands-and-natural-resources",
    label: "Public lands and natural resources",
    policyArea: "Public Lands and Natural Resources",
    aliases: ["fishing", "forests", "mining", "national parks", "parks"],
  },
  {
    slug: "schools-and-education",
    label: "Schools and education",
    policyArea: "Education",
    aliases: [
      "classrooms",
      "colleges",
      "school",
      "schools",
      "students",
      "teachers",
      "tuition",
      "universities",
      "university",
    ],
  },
  {
    slug: "science-technology-and-communications",
    label: "Science, technology, and communications",
    policyArea: "Science, Technology, Communications",
    aliases: [
      "ai",
      "artificial intelligence",
      "broadband",
      "computers",
      "cybersecurity",
      "internet",
      "nasa",
      "phones",
      "social media",
      "space",
      "television",
    ],
  },
  {
    slug: "social-security-and-aid-programs",
    label: "Social Security and aid programs",
    policyArea: "Social Welfare",
    aliases: ["disability", "poverty", "retirement", "seniors", "welfare"],
  },
  {
    slug: "sports-and-recreation",
    label: "Sports and recreation",
    policyArea: "Sports and Recreation",
    aliases: ["athletes", "baseball", "football", "gambling", "olympics"],
  },
  {
    slug: "taxes",
    label: "Taxes",
    policyArea: "Taxation",
    aliases: ["income tax", "irs", "tax", "taxation", "taxpayers"],
  },
  {
    slug: "transportation-and-public-works",
    label: "Transportation and public works",
    policyArea: "Transportation and Public Works",
    aliases: [
      "airlines",
      "airports",
      "bridges",
      "cars",
      "highways",
      "infrastructure",
      "railroads",
      "roads",
      "trains",
      "transit",
      "trucks",
    ],
  },
  {
    slug: "water-projects",
    label: "Water projects",
    policyArea: "Water Resources Development",
    aliases: ["dams", "harbors", "levees", "rivers"],
  },
];

/** Every policy area that has a topic. */
export const policyAreas: readonly string[] = topics.map(
  ({ policyArea }) => policyArea,
);

export function findTopic(slug: string | undefined): Topic | undefined {
  return topics.find((topic) => topic.slug === slug);
}

/** Undefined for a bill without a policy area, and for an area that the vocabulary lacks. */
export function topicOfPolicyArea(
  policyArea: string | null,
): Topic | undefined {
  return topics.find((topic) => topic.policyArea === policyArea);
}

/** The most topics that a search shows. */
const MAX_MATCHES = 5;

/** Words that find nothing by themselves, because many labels have them. */
const fillers = ["and", "the"];

/** Lower case, with everything but letters and digits turned into single spaces. */
const plain = (text: string): string =>
  (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).join(" ");

/**
 * Whether the query starts the label at one of its words, so that "national security"
 * finds "Military and national security". A start at "and" or "the" counts only once the
 * query goes past that word.
 */
function startsInLabel(label: string, typed: string): boolean {
  const words = plain(label).split(" ");
  return words.some((word, index) => {
    if (fillers.includes(word) && typed.length <= word.length) return false;
    return words.slice(index).join(" ").startsWith(typed);
  });
}

/**
 * The topics whose label the query starts at any word, or that have an alias the query
 * equals or starts, by label.
 */
export function matchTopics(query: string): Topic[] {
  const typed = plain(query);
  if (typed === "") return [];
  return topics
    .filter(
      (topic) =>
        startsInLabel(topic.label, typed) ||
        topic.aliases.some((alias) => plain(alias).startsWith(typed)),
    )
    .slice(0, MAX_MATCHES);
}
