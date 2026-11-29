// Outbound drink-making articles (D5): links only. The app never fetches, caches, re-hosts or proxies them.
// Render as <a target="_blank" rel="noopener noreferrer"> and say it opens the publisher's site. Re-check every link each release.
export interface Article { title: string; url: string; publisher: string }

export const ARTICLES: readonly Article[] = [
  { title: "44 Cocktails Every Bartender Should Know", url: "https://www.nationalbartenders.com/blog/cocktails-every-bartender-should-know/", publisher: "National Bartenders" },
  { title: "Mocktails for Dry January", url: "https://www.nationalbartenders.com/cocktails/mocktails-for-dry-january/", publisher: "National Bartenders" },
];
