import type { Page } from "@playwright/test";

/**
 * Loads the stylesheets of a built page in the reverse order, and returns how many there are and
 * each computed style of the selected elements that changes with it.
 */
export function stylesInTheOtherOrder(
  page: Page,
  selector: string,
): Promise<{ sheets: number; changed: string[] }> {
  return page.evaluate(async (selector) => {
    const links = [
      ...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'),
    ];
    const styles = () =>
      [...document.querySelectorAll(selector)].flatMap((element) =>
        [undefined, "::before", "::after"].map((pseudo) => {
          const style = getComputedStyle(element, pseudo);
          return {
            name: `${element.tagName}.${element.getAttribute("class")}${pseudo ?? ""}`,
            values: new Map(
              [...style].map((name) => [name, style.getPropertyValue(name)]),
            ),
          };
        }),
      );
    const before = styles();
    // Moving a link would load it again, so the files are copied in the other order.
    const texts = await Promise.all(
      links.map(async ({ href }) => (await fetch(href)).text()),
    );
    for (const link of links) link.disabled = true;
    document.adoptedStyleSheets = texts.toReversed().map((text) => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(text);
      return sheet;
    });
    const after = styles();
    return {
      sheets: links.length,
      changed: [
        ...new Set(
          before.flatMap(({ name, values }, index) =>
            [...values]
              .filter(
                ([property, value]) =>
                  after[index]?.values.get(property) !== value,
              )
              .map(
                ([property, value]) =>
                  `${name} ${property}: ${value} or ${after[index]?.values.get(property)}`,
              ),
          ),
        ),
      ],
    };
  }, selector);
}
