// The sites that this one links to, by the name a reader knows them by.
const siteNames: Record<string, string> = {
  "www.congress.gov": "Congress.gov",
  "api.congress.gov": "api.congress.gov",
  "bioguide.congress.gov": "bioguide.congress.gov",
  "clerk.house.gov": "clerk.house.gov",
  "www.senate.gov": "Senate.gov",
  "www.federalregister.gov": "FederalRegister.gov",
  "www.govinfo.gov": "GovInfo.gov",
  "www.supremecourt.gov": "SupremeCourt.gov",
  "www.cbo.gov": "CBO.gov",
  "fiscaldata.treasury.gov": "FiscalData.Treasury.gov",
  "github.com": "GitHub.com",
};

/** The name of the site an address is on, so that a link can say where it leads. */
export function siteName(href: string): string {
  const { host } = new URL(href);
  return siteNames[host] ?? host.replace(/^www\./, "");
}
