import raw from "../config/search.json";

export interface RoleConfig {
  name: string;
  queries: string[];
  title_keywords: string[];
}

export interface SearchConfig {
  roles: RoleConfig[];
  location: { home: string; accept: string[]; flag: string[]; reject: string[] };
  profile: {
    languages: { language: string; level: string }[];
    career_goals: string[];
    deal_breakers: string[];
  };
  search: {
    max_age_days: number;
    linkedin: {
      enabled: boolean;
      locations: { location: string; remote_only: boolean }[];
      pages_per_query: number;
    };
    adzuna: { enabled: boolean; where: string };
    jsearch: { enabled: boolean; queries_per_day: number };
    workable: { enabled: boolean; locations: string[] };
    weworkremotely: { enabled: boolean; feeds: string[] };
    workingnomads: { enabled: boolean };
    dynamitejobs: { enabled: boolean; categories: string[] };
    keep_unknown_date: boolean;
    max_new_offers_per_run: number;
  };
}

export const config = raw as unknown as SearchConfig;
