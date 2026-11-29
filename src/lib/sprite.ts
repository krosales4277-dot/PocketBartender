// Icons come from the shared sprite (src/assets/icons.svg, Sable). Always decorative: the label is visible text or aria-label on the button.
import spriteUrl from "../assets/icons.svg?url";

const NS = "http://www.w3.org/2000/svg";

export type IconSize = "s" | "m" | "l";

export function svgIcon(name: string, size: IconSize = "m", extra = ""): SVGSVGElement {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("class", `icon icon-${size}${extra ? ` ${extra}` : ""}`);
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const use = document.createElementNS(NS, "use");
  use.setAttribute("href", `${spriteUrl}#icon-${name}`);
  svg.append(use);
  return svg;
}
